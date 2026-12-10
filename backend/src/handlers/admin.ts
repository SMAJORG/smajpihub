import { icons, effectiveIcon } from "../services/seasonalIcons";
import { testnetA2UHandler, testnetA2UPreflightHandler, testnetDashboardHandler, testnetRecipientsHandler, testnetReconcileHandler } from "./testnetA2U";
import { testnetAdminLogin, testnetAdminLogout } from "../services/testnetAdminAuth";
import { parseSiteContent } from "../services/siteContent";
import { recordMerchantSettlement } from "../services/merchantSettlement";
import { verifyOutboundPayment, bindPayment, financialTransaction } from "../services/financialIntegrity";
import { Request, Response, Router } from "express";
import { ObjectId } from "mongodb";
import { createNotification } from "../services/notifications";
import { smajVerification, verificationStates, type SmajVerificationState } from "../services/smajVerification";
import { resolveCurrentUser, setSessionUser } from "../services/auth";
import env from "../environments";
import { buildAdminAnalytics, parseAnalyticsRange } from "../services/adminAnalytics";
import { adminAccount, sendAdminUserMessage } from "../services/adminUserMessaging";
import { canTransitionOrder, releaseOrderInventory, timelineEntry } from "../services/orderLifecycle";

const serialize = (document: Record<string, any>) => ({ ...document, _id: document._id.toString(), accessToken: undefined });
const verificationLabel = (level: string) => level === "trusted_seller" ? "Trusted Seller" : level === "seller_verified" ? "Seller Verified" : level === "pi_verified" || level === "verified" ? "SMAJ Verified" : "Basic";
const normalizePiUsername = (username = "") => username.trim().replace(/^@+/, "").toLowerCase();
const isConfiguredAdminUser = (user: Record<string, any>) => {
  const usernames = [user.piUsername, user.username].map((value) => normalizePiUsername(String(value || "")));
  return usernames.some((username) => env.admin_pi_usernames.includes(username));
};
const activityTime = (document: Record<string, any>, ...fields: string[]) => {
  for (const field of fields) {
    if (document[field]) return new Date(document[field]);
  }
  return new Date(0);
};
const serializeActivity = (item: { type: string; label: string; description: string; createdAt: Date; href?: string }) => ({
  ...item,
  createdAt: item.createdAt.toISOString(),
});

const defaultHeroBanners = [
  { sourceKey: "dashboard-welcome", placement: "dashboard", image: "/assets/smaj-mobile-hero-v2.png", title: "Welcome to SMAJ PI HUB", subtitle: "Everything you need. One place.", search: "", textColor: "#ffffff", order: 0 },
  { sourceKey: "dashboard-business", placement: "dashboard", image: "/assets/smaj-mobile-hero-business.jpg", title: "Build your business", subtitle: "Discover connected tools, sellers, and services.", search: "", textColor: "#ffffff", order: 1 },
  { sourceKey: "dashboard-work", placement: "dashboard", image: "/assets/smaj-mobile-hero-work.jpg", title: "Work and grow", subtitle: "Access opportunities across the SMAJ ecosystem.", search: "", textColor: "#ffffff", order: 2 },
  { sourceKey: "store-big-pi-deals", placement: "store", image: "https://images.unsplash.com/photo-1512436991641-6745cdb1723f?auto=format&fit=crop&w=1600&q=85", title: "Big Pi Deals", subtitle: "Shop trusted products across the SMAJ ecosystem with Pi-powered checkout.", search: "Deals", textColor: "#ffffff", order: 0 },
  { sourceKey: "store-electronics-week", placement: "store", image: "https://images.unsplash.com/photo-1519389950473-47ba0277781c?auto=format&fit=crop&w=1600&q=85", title: "Electronics Week", subtitle: "Phones, gaming, headphones, and laptops from verified SMAJ sellers.", search: "Electronics", textColor: "#ffffff", order: 1 },
  { sourceKey: "store-fashion-deals", placement: "store", image: "https://images.unsplash.com/photo-1445205170230-053b83016050?auto=format&fit=crop&w=1600&q=85", title: "Fashion Deals", subtitle: "Discover premium looks, everyday essentials, and Pi-exclusive savings.", search: "Fashion", textColor: "#ffffff", order: 2 },
  { sourceKey: "store-home-essentials", placement: "store", image: "https://images.unsplash.com/photo-1505693416388-ac5ce068fe85?auto=format&fit=crop&w=1600&q=85", title: "Home Essentials", subtitle: "Refresh your space with furniture, decor, kitchen picks, and appliances.", search: "Home", textColor: "#ffffff", order: 3 },
] as const;

const safeCount = async (collection: { countDocuments?: (query?: Record<string, any>) => Promise<number> } | undefined, query: Record<string, any> = {}): Promise<number> => {
  if (!collection || typeof collection.countDocuments !== "function") return 0;
  try {
    return await collection.countDocuments(query);
  } catch {
    return 0;
  }
};

const safeSessionSummary = (document: Record<string, any>) => {
  let payload: Record<string, any> = {};
  try {
    payload = typeof document.session === "string" ? JSON.parse(document.session) : document.session || {};
  } catch {
    payload = {};
  }

  const fieldBytes = Object.fromEntries(Object.entries(payload).map(([key, value]) => [key, Buffer.byteLength(JSON.stringify(value))]));
  return {
    documentBytes: Buffer.byteLength(JSON.stringify(document)),
    sessionKeys: Object.keys(payload),
    userKeys: payload.user && typeof payload.user === "object" ? Object.keys(payload.user) : [],
    cookie: payload.cookie ? {
      originalMaxAge: payload.cookie.originalMaxAge ?? null,
      expires: payload.cookie.expires ?? null,
      secure: payload.cookie.secure ?? null,
      sameSite: payload.cookie.sameSite ?? null,
      httpOnly: payload.cookie.httpOnly ?? null,
    } : null,
    fieldBytes,
  };
};

const requireAdmin = async (req: Request, res: Response) => {
  const currentUser = await resolveCurrentUser(req);
  if (!currentUser) {
    res.status(401).json({ error: "unauthorized", message: "User needs to sign in first" });
    return null;
  }
  const configuredAdmin = isConfiguredAdminUser(currentUser);
  if (currentUser.role !== "admin" && !configuredAdmin) {
    res.status(403).json({ error: "Admin access required" });
    return null;
  }
  if (configuredAdmin && currentUser.role !== "admin") {
    const roles = [...new Set([
      ...(Array.isArray(currentUser.roles) ? currentUser.roles.filter((role: unknown): role is string => typeof role === "string") : []),
      ...(typeof currentUser.role === "string" ? [currentUser.role] : []),
      "admin",
    ])];
    await req.app.locals.userCollection.updateOne(
      { uid: currentUser.uid },
      { $set: { role: "admin", roles, updatedAt: new Date() } },
    );
    if (req.session.user?.userId) setSessionUser(req, { ...currentUser, role: "admin", roles });
  }
  return currentUser;
};

export default function mountAdminEndpoints(router: Router) {
  for (const method of ["get", "post", "patch", "put", "delete"] as const) {
    const register = router[method].bind(router) as any;
    (router as any)[method] = (path: string, handler: any) => register(path, (req: Request, res: Response, next: any) => Promise.resolve().then(() => handler(req,res,next)).catch((error: any) => {
      if (!res.headersSent) res.status(error.status || 503).json({ message: error.status ? error.message : "Operation unavailable; retry the existing operation" });
    }));
  }
  router.use((_, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  // Testnet handlers validate their Hub bearer and admin role themselves.
  router.post("/testnet/auth/login", testnetAdminLogin);
  router.post("/testnet/auth/logout", testnetAdminLogout);
  router.post("/testnet/a2u", testnetA2UHandler);
  router.post("/testnet/a2u/reconcile", testnetReconcileHandler);
  router.get("/testnet/a2u/preflight", testnetA2UPreflightHandler);
  router.get("/testnet/a2u/dashboard", testnetDashboardHandler);
  router.get("/testnet/a2u/recipients", testnetRecipientsHandler);

  router.use(async (req, res, next) => { if (await requireAdmin(req, res)) next(); });


  router.get("/seasonal-icons", async (req,res) => {
    const config = await req.app.locals.siteContentCollection.findOne({_id:"seasonal-icons"});
    return res.json({config:config || {icon:"christmas"}, active:effectiveIcon(config)});
  });
  router.put("/seasonal-icons", async (req,res) => {
    const {icon,startAt,endAt} = req.body || {};
    if (!icons.includes(icon) || (startAt && !Number.isFinite(Date.parse(startAt))) || (endAt && (!Number.isFinite(Date.parse(endAt)) || Date.parse(endAt) <= Math.max(Date.now(),startAt ? Date.parse(startAt) : 0)))) return res.status(400).json({message:"Invalid icon or schedule"});
    const collection = req.app.locals.siteContentCollection;
    const previous = effectiveIcon(await collection.findOne({_id:"seasonal-icons"}));
    const config = {icon,startAt:startAt ? new Date(startAt).toISOString() : null,endAt:endAt ? new Date(endAt).toISOString() : null,previous,updatedAt:new Date(),updatedBy:String((await resolveCurrentUser(req))?._id || "")};
    await collection.updateOne({_id:"seasonal-icons"},{$set:config},{upsert:true});
    return res.json({config,active:effectiveIcon(config)});
  });
  router.get("/site-content", async (req,res) => {
    if (!req.app.locals.siteContentCollection) return res.status(503).json({message:"Home content storage is starting."});
    const document=await req.app.locals.siteContentCollection.findOne({_id:"home"});
    return res.json({content:document?.content || {services:[],sections:[]},revision:document?.updatedAt || null});
  });
  router.put("/site-content", async (req,res) => {
    if (!req.app.locals.siteContentCollection) return res.status(503).json({message:"Home content storage is starting."});
    let content;try {content=parseSiteContent(req.body?.content);} catch(error:any){return res.status(400).json({message:error.message});}
    const previous=await req.app.locals.siteContentCollection.findOne({_id:"home"});
    if (String(previous?.updatedAt?.toISOString?.() || previous?.updatedAt || "") !== String(req.body?.revision || "")) return res.status(409).json({message:"Another administrator updated this content. Reload before saving."});
    const updatedAt=new Date(Math.max(Date.now(), new Date(previous?.updatedAt || 0).getTime() + 1));
    if (previous) {
      const result=await req.app.locals.siteContentCollection.updateOne({_id:"home",updatedAt:previous.updatedAt},{$set:{content,updatedAt,updatedBy:String((await resolveCurrentUser(req))?._id || "")}});
      if (!result.matchedCount) return res.status(409).json({message:"Content changed. Reload before saving."});
    } else {
      try {await req.app.locals.siteContentCollection.insertOne({_id:"home",content,updatedAt});} catch {return res.status(409).json({message:"Content changed. Reload before saving."});}
    }
    return res.json({content,revision:updatedAt});
  });

  const heroUpdates = (body: Record<string, any>, partial = false) => {
    const updates: Record<string, any> = {};
    if (!partial || body.placement !== undefined) {
      if (!["dashboard", "store"].includes(body.placement)) throw new Error("Choose dashboard or store.");
      updates.placement = body.placement;
    }
    if (!partial || body.image !== undefined) {
      const image = String(body.image || "").trim();
      if (!image) throw new Error("Banner image is required.");
      updates.image = image.slice(0, 2048);
    }
    if (body.targetUrl !== undefined) {
      const targetUrl = String(body.targetUrl || "").trim();
      if (targetUrl.length > 2048 || targetUrl.includes(String.fromCharCode(92)) || /[\u0000-\u001f]/.test(targetUrl)) throw new Error("Use a valid destination URL up to 2048 characters.");
      if (targetUrl && !/^\/(?!\/)/.test(targetUrl)) {
        try { const parsed = new URL(targetUrl); if(parsed.protocol !== "https:" || !parsed.hostname || parsed.username || parsed.password) throw new Error(); }
        catch { throw new Error("Use an app path beginning with / or a valid HTTPS URL."); }
      }
      updates.targetUrl = targetUrl.slice(0,2048);
    }
    if (body.buttonText !== undefined) updates.buttonText = String(body.buttonText || "").trim().slice(0,80);
    if (body.label !== undefined) updates.label = String(body.label || "").trim().slice(0, 120);
    if (body.title !== undefined) updates.title = String(body.title || "").trim().slice(0, 120);
    if (body.subtitle !== undefined) updates.subtitle = String(body.subtitle || "").trim().slice(0, 300);
    if (body.search !== undefined) updates.search = String(body.search || "").trim().slice(0, 120);
    if (body.textColor !== undefined) {
      const textColor = String(body.textColor || "").trim();
      if (!/^#[0-9a-fA-F]{6}$/.test(textColor)) throw new Error("Choose a valid text color.");
      updates.textColor = textColor.toLowerCase();
    }
    if (body.active !== undefined) updates.active = Boolean(body.active);
    if (body.order !== undefined) updates.order = Math.max(0, Math.min(999, Number(body.order) || 0));
    return updates;
  };

  router.get("/hero-banners", async (req, res) => {
    const collection = req.app.locals.heroBannerCollection;
    if (!collection) return res.status(503).json({ error: "service_unavailable", message: "Hero banner storage is still starting." });
    const banners = await collection.find({ deleted: { $ne: true } }).sort({ order: 1 }).toArray();
    return res.status(200).json({ banners: banners.map(serialize) });
  });

  router.post("/hero-banners/import-defaults", async (req, res) => {
    const collection = req.app.locals.heroBannerCollection;
    if (!collection) return res.status(503).json({ error: "service_unavailable", message: "Hero banner storage is still starting." });
    const now = new Date();
    const results = await Promise.all(defaultHeroBanners.map((banner) => collection.updateOne(
      { sourceKey: banner.sourceKey },
      { $setOnInsert: { ...banner, active: true, createdAt: now, updatedAt: now } },
      { upsert: true },
    )));
    const imported = results.filter((result: Record<string, any>) => result.upsertedId).length;
    const banners = await collection.find({ deleted: { $ne: true } }).sort({ order: 1 }).toArray();
    return res.status(200).json({ message: imported ? `Imported ${imported} existing banner${imported === 1 ? "" : "s"}.` : "Existing banners are already imported.", imported, banners: banners.map(serialize) });
  });

  router.post("/hero-banners", async (req, res) => {
    try {
      const now = new Date();
      const banner = { ...heroUpdates(req.body || {}), active: req.body?.active !== false, order: Number(req.body?.order) || 0, createdAt: now, updatedAt: now };
      const result = await req.app.locals.heroBannerCollection.insertOne(banner);
      return res.status(201).json({ message: "Hero banner created.", banner: serialize({ ...banner, _id: result.insertedId }) });
    } catch (error: any) {
      return res.status(400).json({ error: "bad_request", message: error.message });
    }
  });

  router.patch("/hero-banners/:id", async (req, res) => {
    if (!ObjectId.isValid(req.params.id)) return res.status(400).json({ error: "bad_request", message: "Invalid banner id." });
    try {
      await req.app.locals.heroBannerCollection.updateOne({ _id: new ObjectId(req.params.id), deleted: { $ne: true } }, { $set: { ...heroUpdates(req.body || {}, true), updatedAt: new Date() } });
      const banner = await req.app.locals.heroBannerCollection.findOne({ _id: new ObjectId(req.params.id), deleted: { $ne: true } });
      if (!banner) return res.status(404).json({ error: "not_found", message: "Banner not found." });
      return res.status(200).json({ message: "Hero banner updated.", banner: serialize(banner) });
    } catch (error: any) {
      return res.status(400).json({ error: "bad_request", message: error.message });
    }
  });

  router.delete("/hero-banners/:id", async (req, res) => {
    if (!ObjectId.isValid(req.params.id)) return res.status(400).json({ error: "bad_request", message: "Invalid banner id." });
    const result = await req.app.locals.heroBannerCollection.updateOne({ _id: new ObjectId(req.params.id), deleted: { $ne: true } }, { $set: { deleted: true, active: false, updatedAt: new Date() } });
    if (!result.matchedCount) return res.status(404).json({ error: "not_found", message: "Banner not found." });
    return res.status(200).json({ message: "Hero banner deleted." });
  });

  const analyticsCache = new Map<string, { expires: number; promise: ReturnType<typeof buildAdminAnalytics> }>();
  const analyticsSnapshot = (req: Request) => {
    const range = parseAnalyticsRange(req.query);
    const key = req.query.period ? JSON.stringify({ period: req.query.period, timezone: range.timezone, service: range.service, live: range.live }) : JSON.stringify(range);
    let entry = analyticsCache.get(key);
    if (!entry || entry.expires < Date.now()) {
      if (analyticsCache.size >= 20) analyticsCache.clear();
      const promise = buildAdminAnalytics(req.app.locals, range).catch(error => { analyticsCache.delete(key); throw error; });
      entry = { expires: Date.now() + 10_000, promise }; analyticsCache.set(key, entry);
    }
    return entry.promise;
  };
  router.get("/analytics", async (req, res) => {
    try { const { records, ...snapshot } = await analyticsSnapshot(req); return res.json(snapshot); }
    catch (error: any) { return res.status(400).json({ message: error.message || "Analytics unavailable." }); }
  });
  router.get("/analytics/records", async (req, res) => {
    try {
      const snapshot = await analyticsSnapshot(req);
      const metric = String(req.query.metric || "");
      if (!["growth", "active", "payments", "orders", "usage", "status"].includes(metric)) return res.status(400).json({ message: "Choose a valid metric." });
      const range = parseAnalyticsRange(req.query);
      const available = metric === "usage" ? snapshot.services.some(service => service.available && (!req.query.service || service.id === req.query.service)) : snapshot.charts[metric as keyof typeof snapshot.charts]?.available;
      if (!available) return res.status(503).json({ message: "The requested metric is unavailable; required implementation is listed in the analytics definitions." });
      const rows = snapshot.records.filter(row => row.metric === metric && (metric === "active" || (Date.parse(row.time) >= range.from && Date.parse(row.time) < range.to)) && (!req.query.service || row.service === req.query.service) && (!req.query.status || row.status === req.query.status)).sort((a, b) => b.time.localeCompare(a.time));
      const page = Math.max(1, Math.floor(Number(req.query.page) || 1));
      return res.json({ records: rows.slice((page - 1) * 50, page * 50), total: rows.length, page });
    } catch (error: any) { return res.status(400).json({ message: error.message || "Records unavailable." }); }
  });

  router.get("/stats", async (req, res) => {
    try {
      const { userCollection, productCollection, marketplaceOrderCollection, reportCollection, supportCollection, onboardingCollection, ambassadorCollection, notificationCollection, jobCollection, jobCompanyCollection, jobProfileCollection } = req.app.locals;
      const sellerQuery = { $or: [{ role: "seller" }, { sellerActive: true }] };
      const activeProductQuery = { active: true, hidden: { $ne: true }, approved: true, reviewStatus: "approved" };
      const pendingProductQuery = { hidden: { $ne: true }, $or: [{ reviewStatus: "pending" }, { approved: false, reviewStatus: { $ne: "rejected" } }] };
      const rejectedProductQuery = { $or: [{ reviewStatus: "rejected" }, { approved: false, rejectionReason: { $exists: true, $ne: "" } }] };
      const failedCancelledPaymentQuery = { $or: [{ paymentStatus: { $in: ["failed", "cancelled"] } }, { status: "cancelled" }] };
      const unreadReportQuery = { resolved: { $ne: true } };
      const [
        totalUsers,
        activeUsers,
        piVerifiedUsers,
        sellers,
        sellerVerifiedUsers,
        trustedSellers,
        totalProducts,
        activeProducts,
        pendingProducts,
        rejectedProducts,
        totalOrders,
        pendingOrders,
        paidOrders,
        completedOrders,
        failedCancelledPayments,
        marketplaceReports,
        unreadMarketplaceReports,
        supportRequests,
        unreadSupportRequests,
        onboardingApplications,
        pendingOnboarding,
        ambassadorApplications,
        pendingAmbassadors,
        notifications,
        unreadNotifications,
        pendingJobs,
        pendingJobCompanies,
        pendingJobProfiles,
      ] = await Promise.all([
        safeCount(userCollection),
        safeCount(userCollection, { blocked: { $ne: true }, lastSeenAt: { $gte: new Date(Date.now() - 15 * 60_000) } }),
        safeCount(userCollection, { verificationStatus: "approved", verificationLevel: { $in: ["pi_verified", "seller_verified", "trusted_seller", "verified"] } }),
        safeCount(userCollection, sellerQuery),
        safeCount(userCollection, { verificationStatus: "approved", verificationLevel: { $in: ["seller_verified", "trusted_seller"] } }),
        safeCount(userCollection, { verificationStatus: "approved", verificationLevel: "trusted_seller" }),
        safeCount(productCollection),
        safeCount(productCollection, activeProductQuery),
        safeCount(productCollection, pendingProductQuery),
        safeCount(productCollection, rejectedProductQuery),
        safeCount(marketplaceOrderCollection),
        safeCount(marketplaceOrderCollection, { status: "pending" }),
        safeCount(marketplaceOrderCollection, { status: { $in: ["paid", "completed", "delivered"] } }),
        safeCount(marketplaceOrderCollection, { status: "completed" }),
        safeCount(marketplaceOrderCollection, failedCancelledPaymentQuery),
        safeCount(reportCollection),
        safeCount(reportCollection, unreadReportQuery),
        safeCount(supportCollection),
        safeCount(supportCollection, unreadReportQuery),
        safeCount(onboardingCollection),
        safeCount(onboardingCollection, { status: "pending" }),
        safeCount(ambassadorCollection),
        safeCount(ambassadorCollection, { status: "pending" }),
        safeCount(notificationCollection),
        safeCount(notificationCollection, { read: false }),
        safeCount(jobCollection, { moderationStatus: "pending" }),
        safeCount(jobCompanyCollection, { verificationStatus: "pending" }),
        safeCount(jobProfileCollection, { verificationStatus: "pending" }),
      ]);
      const reports = marketplaceReports + supportRequests;
      const pendingJobsModeration = pendingJobs + pendingJobCompanies + pendingJobProfiles;
    const unreadReports = unreadMarketplaceReports + unreadSupportRequests;
    return res.status(200).json({
      stats: {
        totalUsers,
        activeUsers,
        piVerifiedUsers,
        sellers,
        sellerVerifiedUsers,
        trustedSellers,
        totalProducts,
        activeProducts,
        pendingProducts,
        rejectedProducts,
        totalOrders,
        pendingOrders,
        paidOrders,
        completedOrders,
        failedCancelledPayments,
        reports,
        unreadReports,
        marketplaceReports,
        unreadMarketplaceReports,
        supportRequests,
        unreadSupportRequests,
        onboardingApplications,
        pendingOnboarding,
        ambassadorApplications,
        pendingAmbassadors,
        notifications,
        unreadNotifications,
        reportedProducts: unreadMarketplaceReports,
        pendingJobs,
        pendingJobCompanies,
        pendingJobProfiles,
        pendingJobsModeration,
      },
      updatedAt: new Date().toISOString(),
    });
    } catch (error) {
      console.error("Failed to load admin stats:", error);
      return res.status(500).json({ error: "Failed to load admin stats" });
    }
  });

  router.get("/session-diagnostics", async (req, res) => {
    const sessionCollection = req.app.locals.sessionCollection;
    if (!sessionCollection) return res.status(503).json({ error: "service_unavailable", message: "Session collection is not available" });

    const now = new Date();
    const [activeSessions, expiredSessions, indexes, sampleSessions] = await Promise.all([
      sessionCollection.countDocuments({ expires: { $gt: now } }),
      sessionCollection.countDocuments({ expires: { $lte: now } }),
      sessionCollection.indexes(),
      sessionCollection.find({}, { projection: { _id: 0, session: 1, expires: 1 } }).limit(25).toArray(),
    ]);
    const sizes = sampleSessions.map((item: Record<string, unknown>) => Buffer.byteLength(JSON.stringify(item)));
    const averageDocumentBytes = sizes.length ? Math.round(sizes.reduce((sum: number, size: number) => sum + size, 0) / sizes.length) : 0;
    const expiryIndex = indexes.find((index: Record<string, any>) => index.key?.expires === 1);
    const sessionSamples = sampleSessions.slice(0, 5).map(safeSessionSummary);

    return res.status(200).json({
      collectionName: "user_sessions",
      activeSessions,
      expiredSessions,
      averageDocumentBytes,
      expiryIndex: expiryIndex ? {
        name: expiryIndex.name,
        key: expiryIndex.key,
        expireAfterSeconds: expiryIndex.expireAfterSeconds,
      } : null,
      sessionSamples,
      expectedSessionKeys: ["cookie", "user"],
      expectedUserKeys: ["userId", "piUsername", "role"],
      ttlSeconds: 60 * 60 * 24 * 7,
    });
  });

  router.get("/activity", async (req, res) => {
    const [users, applications, ambassadors, products, orders, reports, supportRequests] = await Promise.all([
      req.app.locals.userCollection.find({}).sort({ createdAt: -1 }).limit(8).toArray(),
      req.app.locals.onboardingCollection.find({}).sort({ createdAt: -1 }).limit(8).toArray(),
      req.app.locals.ambassadorCollection.find({}).sort({ createdAt: -1 }).limit(8).toArray(),
      req.app.locals.productCollection.find({}).sort({ updatedAt: -1, reviewedAt: -1, createdAt: -1 }).limit(12).toArray(),
      req.app.locals.marketplaceOrderCollection.find({}).sort({ updatedAt: -1, createdAt: -1 }).limit(12).toArray(),
      req.app.locals.reportCollection.find({}).sort({ createdAt: -1 }).limit(8).toArray(),
      req.app.locals.supportCollection.find({}).sort({ createdAt: -1 }).limit(8).toArray(),
    ]);
    const activity = [
      ...users.map((user: Record<string, any>) => ({
        type: "user_joined",
        label: "New user joined",
        description: user.displayName || user.piUsername || user.username || "Pi user",
        createdAt: activityTime(user, "createdAt"),
        href: "/admin/users",
      })),
      ...applications.map((application: Record<string, any>) => ({
        type: "seller_applied",
        label: "Seller applied",
        description: `${application.fullName || "Applicant"} - ${application.status || "pending"}`,
        createdAt: activityTime(application, "createdAt"),
        href: "/admin/onboarding",
      })),
      ...ambassadors.map((application: Record<string, any>) => ({
        type: "ambassador_applied",
        label: "Ambassador applied",
        description: `${application.displayName || "Applicant"} - ${application.status || "pending"}`,
        createdAt: activityTime(application, "updatedAt", "createdAt"),
        href: "/admin/ambassadors",
      })),
      ...products.map((product: Record<string, any>) => {
        const status = product.reviewStatus === "approved" ? "Product approved" : product.reviewStatus === "rejected" ? "Product rejected" : "Product submitted";
        return {
          type: product.reviewStatus === "approved" ? "product_approved" : product.reviewStatus === "rejected" ? "product_rejected" : "product_submitted",
          label: status,
          description: `${product.title || "Product"}${product.sellerName ? ` by ${product.sellerName}` : ""}`,
          createdAt: activityTime(product, "reviewedAt", "updatedAt", "createdAt"),
          href: "/admin/products",
        };
      }),
      ...orders.map((order: Record<string, any>) => {
        const failed = ["failed", "cancelled"].includes(order.paymentStatus) || order.status === "cancelled";
        const completed = ["paid", "completed", "delivered"].includes(order.status) || order.paymentStatus === "paid";
        return {
          type: failed ? "payment_failed" : completed ? "payment_completed" : "order_created",
          label: failed ? "Payment failed/cancelled" : completed ? "Payment completed" : "Order created",
          description: order.productTitle || order.paymentId || order._id.toString(),
          createdAt: activityTime(order, "updatedAt", "paidAt", "createdAt"),
          href: "/admin/orders",
        };
      }),
      ...reports.map((report: Record<string, any>) => ({
        type: "report_submitted",
        label: "Report submitted",
        description: report.reason || report.targetName || report.targetType || "Marketplace report",
        createdAt: activityTime(report, "createdAt"),
        href: "/admin/reports",
      })),
      ...supportRequests.map((request: Record<string, any>) => ({
        type: "report_submitted",
        label: "Support report submitted",
        description: request.topic || request.message || request.email || "Support request",
        createdAt: activityTime(request, "createdAt"),
        href: "/admin/reports",
      })),
    ].filter((item) => item.createdAt.getTime() > 0)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, 20)
      .map(serializeActivity);
    return res.status(200).json({ activity, updatedAt: new Date().toISOString() });
  });

  router.get("/users", async (req, res) => {
    const users = await req.app.locals.userCollection.find({}).sort({ createdAt: -1 }).toArray();
    const currentUser = await resolveCurrentUser(req);
    return res.status(200).json({ users: users.map(adminAccount), currentUserUid: currentUser?.uid });
  });

  router.post("/users/messages", async (req, res) => {
    const sender = await resolveCurrentUser(req);
    if (!sender?.uid) return res.status(401).json({ message: "Sign in with an account that supports messaging." });
    const { userIds, message, requestId } = req.body || {};
    if (!Array.isArray(userIds) || !userIds.length || userIds.length > 50 || userIds.some((id: unknown) => typeof id !== "string" || !ObjectId.isValid(id)) || typeof message !== "string" || !message.trim() || message.trim().length > 1000 || typeof requestId !== "string" || !/^[a-zA-Z0-9-]{16,80}$/.test(requestId)) {
      return res.status(400).json({ message: "Choose up to 50 valid accounts and enter a message of 1 to 1,000 characters." });
    }
    const results: Array<Record<string, any>> = [];
    const seen = new Set<string>();
    for (const id of [...new Set<string>(userIds)]) {
      try {
        const recipient = await req.app.locals.userCollection.findOne({ _id: new ObjectId(id) });
        if (!recipient?.uid || recipient.uid === sender.uid) { results.push({ userId: id, sent: false, error: "Account has no messaging identity or is your own account." }); continue; }
        if (seen.has(recipient.uid)) { results.push({ userId: id, sent: false, error: "Duplicate messaging identity." }); continue; }
        seen.add(recipient.uid);
        const result = await sendAdminUserMessage(req.app.locals, sender, recipient, message, requestId, input => createNotification(req.app, input));
        results.push({ userId: id, sent: true, ...result });
      } catch { results.push({ userId: id, sent: false, error: "Message could not be delivered. Retry this account." }); }
    }
    return res.status(200).json({ results });
  });

  router.patch("/users/:id", async (req, res) => {
    if (!ObjectId.isValid(req.params.id)) return res.status(400).json({ error: "bad_request", message: "Invalid user id" });
    const updates: Record<string, unknown> = {};
    for (const [field, max] of Object.entries({ displayName: 100, country: 100, contactPhone: 40, email: 254, bio: 1000 })) {
      if (req.body?.[field] === undefined) continue;
      if (typeof req.body[field] !== "string" || req.body[field].trim().length > max || (field === "displayName" && !req.body[field].trim()) || (field === "email" && req.body[field].trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(req.body[field].trim()))) return res.status(400).json({ message: "Enter a valid " + field + " (maximum " + max + " characters)." });
      updates[field] = req.body[field].trim();
    }
    if (typeof req.body?.sellerActive === "boolean") updates.sellerActive = req.body.sellerActive;
    if (typeof req.body?.blocked === "boolean") updates.blocked = req.body.blocked;
    if (["buyer", "seller", "admin"].includes(req.body?.role)) {
      updates.role = req.body.role;
      updates.roles = [req.body.role];
    }
    if (["basic", "pi_verified", "seller_verified", "trusted_seller", "verified"].includes(req.body?.verificationLevel)) {
      updates.verificationLevel = req.body.verificationLevel === "verified" ? "pi_verified" : req.body.verificationLevel;
    }
    if (["none", "pending", "approved", "rejected"].includes(req.body?.verificationStatus)) {
      updates.verificationStatus = req.body.verificationStatus;
      updates.verificationRequested = req.body.verificationStatus === "pending";
      if (req.body.verificationStatus !== "approved" && req.body.verificationStatus !== "pending") updates.verificationLevel = "basic";
    }
    if (!Object.keys(updates).length && req.body?.smajVerificationStatus === undefined) return res.status(400).json({ error: "bad_request", message: "No valid user update supplied" });
    const before = await req.app.locals.userCollection.findOne({ _id: new ObjectId(req.params.id) });
    if (!before) return res.status(404).json({ message: "Account not found." });
    const identityReview = req.body?.smajVerificationStatus !== undefined || updates.verificationStatus !== undefined;
    if (req.body?.smajVerificationStatus !== undefined && !verificationStates.includes(req.body.smajVerificationStatus)) return res.status(400).json({ message: "Invalid SMAJ verification status." });
    if (identityReview) {
      if (req.body.expectedVerificationRevision !== undefined && req.body.expectedVerificationRevision !== (before.smajVerification?.revision || 0)) return res.status(409).json({ message: "Verification changed. Refresh before reviewing again." });
      const actor = await resolveCurrentUser(req);
      const status = (req.body.smajVerificationStatus ?? updates.verificationStatus) as SmajVerificationState;
      if (req.body.verificationExpiresAt !== undefined && req.body.verificationExpiresAt !== null && typeof req.body.verificationExpiresAt !== "string") return res.status(400).json({ message: "Choose a valid expiration date." });
      const expiresAt = req.body.verificationExpiresAt === undefined ? before.smajVerification?.expiresAt || null
        : req.body.verificationExpiresAt === null || req.body.verificationExpiresAt === "" ? null : new Date(req.body.verificationExpiresAt);
      if (expiresAt && (!Number.isFinite(new Date(expiresAt).getTime()) || (status === "approved" && new Date(expiresAt).getTime() <= Date.now()))) return res.status(400).json({ message: "Choose a valid future expiration date." });
      if (typeof req.body.verificationReason !== "undefined" && (typeof req.body.verificationReason !== "string" || req.body.verificationReason.length > 500)) return res.status(400).json({ message: "Verification reason must be at most 500 characters." });
      updates.smajVerification = { status, reviewedBy: actor!._id.toString(), reviewedAt: new Date(), expiresAt, reason: String(req.body.verificationReason || "Administrator account review").trim(), revision: (before.smajVerification?.revision || 0) + 1 };
      updates.verificationStatus = ["approved", "pending", "rejected"].includes(status) ? status : "none";
      if (status === "approved" && (updates.verificationLevel || before.verificationLevel || "basic") === "basic") updates.verificationLevel = "pi_verified";
      updates.verificationRequested = status === "pending";
    }
    updates.updatedAt = new Date();
    const saved = await req.app.locals.userCollection.updateOne({ _id: new ObjectId(req.params.id), ...(identityReview ? { "smajVerification.revision": before.smajVerification?.revision ?? { $exists: false } } : {}) }, {
      $set: updates,
      ...(identityReview ? { $push: { smajVerificationHistory: updates.smajVerification } } : {}),
    });
    if (!saved.matchedCount) return res.status(409).json({ message: "Account verification changed. Refresh before reviewing again." });
    const after = await req.app.locals.userCollection.findOne({ _id: new ObjectId(req.params.id) });
    if (!after) return res.status(404).json({ message: "Account no longer exists." });
    if (after?.uid && (updates.verificationLevel || updates.verificationStatus)) {
      await req.app.locals.productCollection.updateMany(
        { sellerId: after.uid },
        { $set: { verificationLevel: after.verificationStatus === "approved" ? after.verificationLevel || "basic" : "basic", verificationStatus: after.verificationStatus || "none" } },
      );
      const status = String(after.verificationStatus || "none");
      const level = String(after.verificationLevel || "basic");
      const title = status === "approved" ? "Verification approved" : status === "rejected" ? "Verification rejected" : status === "pending" ? "Verification pending" : "Verification updated";
      const message = status === "approved"
        ? `Your account is now ${verificationLabel(level)}.`
        : status === "rejected"
          ? "Your verification request was not approved. You can update your profile and request again."
          : status === "pending"
            ? "Your verification request is still under team review."
            : "Your verification badge was removed or reset by admin.";
      if (before?.verificationLevel !== after.verificationLevel || before?.verificationStatus !== after.verificationStatus) {
        await createNotification(req.app, { userId: after.uid, type: "verification_update", title, message, relatedId: "settings" });
      }
    }
    return res.status(200).json({ message: "User updated", user: { ...adminAccount(after), smajVerification: smajVerification(after) } });
  });

  router.get("/verification-requests", async (req, res) => {
    const users = await req.app.locals.userCollection.find({ verificationRequested: true }).sort({ verificationRequestedAt: -1 }).toArray();
    return res.status(200).json({ users: users.map(serialize) });
  });

  router.get("/products", async (req, res) => {
    const products = await req.app.locals.productCollection.find({}).sort({ createdAt: -1 }).toArray();
    return res.status(200).json({ products: products.map(serialize) });
  });

  router.patch("/products/:id", async (req, res) => {
    if (!ObjectId.isValid(req.params.id)) return res.status(400).json({ error: "bad_request", message: "Invalid product id" });
    const updates: Record<string, unknown> = {};
    if (typeof req.body?.approved === "boolean") {
      updates.approved = req.body.approved;
      updates.reviewStatus = req.body.approved ? "approved" : "rejected";
      updates.rejectionReason = req.body.approved ? "" : String(req.body?.rejectionReason || "Product did not meet marketplace review requirements.").trim().slice(0, 500);
      updates.reviewedAt = new Date();
      updates.reviewedBy = req.session.user?.userId;
    }
    if (typeof req.body?.hidden === "boolean") updates.hidden = req.body.hidden;
    if (!Object.keys(updates).length) return res.status(400).json({ error: "bad_request", message: "No valid product update supplied" });
    const product = await req.app.locals.productCollection.findOne({ _id: new ObjectId(req.params.id) });
    await req.app.locals.productCollection.updateOne({ _id: new ObjectId(req.params.id) }, { $set: updates });
    if (product && typeof req.body?.approved === "boolean") await createNotification(req.app, {
      userId: product.sellerId,
      type: req.body.approved ? "product_approved" : "product_rejected",
      title: req.body.approved ? "Product approved" : "Product needs changes",
      message: req.body.approved ? `${product.title} is approved for the Store` : `${product.title} was rejected: ${updates.rejectionReason}`,
      relatedId: req.params.id,
      image: product.image,
    });
    if (product && typeof req.body?.hidden === "boolean") await createNotification(req.app, { userId: product.sellerId, type: "product_hidden", title: req.body.hidden ? "Product hidden" : "Product visible", message: `${product.title} visibility was updated`, relatedId: req.params.id, image: product.image });
    return res.status(200).json({ message: "Product updated" });
  });

  router.get("/onboarding", async (req, res) => {
    const applications = await req.app.locals.onboardingCollection.find({}).sort({ createdAt: -1 }).toArray();
    return res.status(200).json({ applications: applications.map(serialize) });
  });

  router.patch("/onboarding/:id", async (req, res) => {
    if (!ObjectId.isValid(req.params.id)) return res.status(400).json({ error: "bad_request", message: "Invalid application id" });
    const status = req.body?.status;
    if (!["pending", "approved", "rejected", "contacted"].includes(status)) {
      return res.status(400).json({ error: "bad_request", message: "Invalid application status" });
    }
    await req.app.locals.onboardingCollection.updateOne(
      { _id: new ObjectId(req.params.id) },
      { $set: { status, reviewedAt: new Date(), reviewedBy: req.session.user?.userId, updatedAt: new Date() } },
    );
    return res.status(200).json({ message: "Application updated" });
  });

  router.get("/ambassadors", async (req, res) => {
    const applications = await req.app.locals.ambassadorCollection.find({}).sort({ createdAt: -1, updatedAt: -1 }).toArray();
    return res.status(200).json({ applications: applications.map(serialize) });
  });

  router.patch("/ambassadors/:id", async (req, res) => {
    if (!ObjectId.isValid(req.params.id)) return res.status(400).json({ error: "bad_request", message: "Invalid ambassador application id" });
    const status = req.body?.status;
    if (!["pending", "approved", "rejected"].includes(status)) {
      return res.status(400).json({ error: "bad_request", message: "Invalid ambassador application status" });
    }
    const application = await req.app.locals.ambassadorCollection.findOne({ _id: new ObjectId(req.params.id) });
    if (!application) return res.status(404).json({ error: "not_found", message: "Ambassador application not found" });
    const now = new Date();
    const updates: Record<string, any> = {
      status,
      reviewedAt: now,
      reviewedBy: req.session.user?.userId,
      updatedAt: now,
      approvedAt: status === "approved" ? now : null,
    };
    await req.app.locals.ambassadorCollection.updateOne({ _id: application._id }, { $set: updates });
    await createNotification(req.app, {
      userId: application.userId,
      type: "ambassador_application_status",
      title: status === "approved" ? "Ambassador application approved" : status === "rejected" ? "Ambassador application update" : "Ambassador application pending",
      message: status === "approved" ? "Your SMAJ Ambassador application was approved. You are now visible in the ambassador directory." : status === "rejected" ? "Your SMAJ Ambassador application was not approved. You can update and resubmit it from Services." : "Your SMAJ Ambassador application is under review.",
      relatedId: req.params.id,
    });
    const updated = await req.app.locals.ambassadorCollection.findOne({ _id: application._id });
    return res.status(200).json({ message: `Ambassador application ${status}.`, application: serialize(updated) });
  });

  router.delete("/products/:id", async (req, res) => {
    if (!ObjectId.isValid(req.params.id)) return res.status(400).json({ error: "bad_request", message: "Invalid product id" });
    await req.app.locals.productCollection.deleteOne({ _id: new ObjectId(req.params.id) });
    return res.status(200).json({ message: "Product deleted" });
  });

  router.get("/orders", async (req, res) => {
    const orders = await req.app.locals.marketplaceOrderCollection.find({}).sort({ createdAt: -1 }).toArray();
    return res.status(200).json({ orders: orders.map(serialize) });
  });

  router.patch("/orders/:id", async (req, res) => {
    if (!ObjectId.isValid(req.params.id) || !["processing", "shipped", "delivered", "completed", "cancelled"].includes(req.body?.status)) {
      return res.status(400).json({ error: "bad_request", message: "Invalid order update" });
    }
    const order = await req.app.locals.marketplaceOrderCollection.findOne({ _id: new ObjectId(req.params.id) });
    if (!order) return res.status(404).json({ error: "not_found", message: "Order not found" });
    if (req.body.status === "cancelled" && order.paymentId && order.paymentStatus !== "cancelled") return res.status(409).json({ message: "Reconcile payment before cancellation" });
    if (!canTransitionOrder(order.status, req.body.status)) {
      return res.status(409).json({ error: "invalid_transition", message: `Order cannot move from ${order.status} to ${req.body.status}` });
    }
    const now = new Date();
    const result = await financialTransaction(req.app, async session => {
    const result = await req.app.locals.marketplaceOrderCollection.updateOne(
      { _id: order._id, status: order.status },
      { $set: {
        status: req.body.status,
        updatedAt: now,
        timeline: [...(Array.isArray(order.timeline) ? order.timeline : []), timelineEntry(req.body.status, `Admin marked order ${req.body.status}`)],
      } }, session ? { session } : {}
    );
    if (result.modifiedCount && req.body.status === "cancelled") await releaseOrderInventory(req.app, order, "admin_cancelled", session);
    return result;
    });
    if (!result.modifiedCount) return res.status(409).json({ error: "order_changed", message: "Order changed while it was being updated" });

    return res.status(200).json({ message: "Order updated" });
  });

  router.get("/financial-reconciliation", async (req, res) => {
    const exceptions = await req.app.locals.marketplaceOrderCollection.find({ $or: [{ reconciliationRequired: true }, { paymentRecoveryState: { $in: ["blocked", "reconciled", "retry"] } }] }).limit(100).toArray();
    const held = await req.app.locals.settlementCollection.find({ status: "held" }).limit(100).toArray();
    res.json({ exceptions: exceptions.map(serialize), heldSettlements: held, generatedAt: new Date() });
  });
  router.get("/settlements", async (req, res) => {
    const records = await req.app.locals.settlementCollection.find({}).sort({ createdAt: -1 }).limit(100).toArray();
    res.json({ settlements: records });
  });
  router.post("/orders/:id/settlement", async (req, res) => {
    try { res.json(await recordMerchantSettlement(req.app, req.params.id, req.body?.paymentId)); }
    catch (error: any) { res.status(error.status || 503).json({ message: error.status ? error.message : "Settlement verification unavailable" }); }
  });
  router.patch("/orders/:id/refund", async (req, res) => {
    if (!ObjectId.isValid(req.params.id) || !["approve", "reject", "complete"].includes(req.body?.action)) {
      return res.status(400).json({ error: "bad_request", message: "Invalid refund action" });
    }
    const order = await req.app.locals.marketplaceOrderCollection.findOne({ _id: new ObjectId(req.params.id) });
    if (!order) return res.status(404).json({ error: "not_found", message: "Order not found" });
    const action = req.body.action;
    if (action !== "complete" && order.refundStatus !== "requested") {
      return res.status(409).json({ error: "invalid_refund_state", message: "Refund is not awaiting review" });
    }
    if (action === "complete" && !["approved", "manual_required"].includes(order.refundStatus)) {
      return res.status(409).json({ error: "invalid_refund_state", message: "Refund must be approved first" });
    }
    const reference = String(req.body?.reference || "").trim();
    if (action === "complete" && reference.length < 6) {
      return res.status(400).json({ error: "bad_request", message: "A manual Pi refund transaction reference is required" });
    }
    if (order.settlementStatus === "settled") return res.status(409).json({ message: "Merchant already settled; reconcile before issuing an app refund" });
    let verifiedReturn: any;
    if (action === "complete") {
      try { verifiedReturn = await verifyOutboundPayment(reference, { uid: order.buyerId, locals: req.app.locals, amount: Number(order.pricePi), metadataKey: "refundOrderId", intentId: req.params.id }); }
      catch (error: any) { return res.status(error.status || 503).json({ message: "Refund transfer is not verified" }); }
    }
    const note = String(req.body?.note || "").trim().slice(0, 500);
    const refundStatus = action === "approve" ? "manual_required" : action === "reject" ? "rejected" : "completed";
    const now = new Date();
    const refundUpdate = await financialTransaction(req.app, async session => {
    if (verifiedReturn) await bindPayment(req.app, verifiedReturn, "refund:" + req.params.id, session);
    return req.app.locals.marketplaceOrderCollection.updateOne({
      _id: order._id,
      settlementStatus: { $ne: "settled" },
      refundStatus: action === "complete" ? { $in: ["approved", "manual_required"] } : "requested",
    }, { $set: {
      refundStatus,
      refundReviewNote: note,
      refundReviewedBy: req.session.user?.userId,
      refundReviewedAt: now,
      refundReference: action === "complete" ? reference : order.refundReference || null,
      refundedAt: action === "complete" ? now : null,
      refundTxid: verifiedReturn?.transaction?.txid || null,
      updatedAt: now,
    } }, session ? { session } : {});
    });
    if (!refundUpdate.modifiedCount) return res.status(409).json({ error: "refund_changed", message: "Refund changed while it was being updated" });
    await createNotification(req.app, {
      userId: order.buyerId,
      type: "refund_update",
      title: action === "complete" ? "Refund recorded" : action === "reject" ? "Refund request declined" : "Refund approved",
      message: action === "approve" ? "Your refund was approved. A separate Pi return transaction must now be completed and recorded." : action === "complete" ? "The Pi return transaction was recorded for your order." : "Your refund request was reviewed and declined.",
      relatedId: req.params.id,
      image: order.productImage,
    });
    return res.status(200).json({ message: "Refund updated", refundStatus });
  });

  router.get("/disputes", async (req, res) => {
    const disputes = await req.app.locals.orderDisputeCollection.find({}).sort({ updatedAt: -1 }).toArray();
    return res.status(200).json({ disputes: disputes.map(serialize) });
  });

  router.patch("/disputes/:id", async (req, res) => {
    if (!ObjectId.isValid(req.params.id) || !["under_review", "resolved", "rejected"].includes(req.body?.status)) {
      return res.status(400).json({ error: "bad_request", message: "Invalid dispute update" });
    }
    const dispute = await req.app.locals.orderDisputeCollection.findOne({ _id: new ObjectId(req.params.id) });
    if (!dispute) return res.status(404).json({ error: "not_found", message: "Dispute not found" });
    const allowed = dispute.status === "open"
      ? ["under_review", "resolved", "rejected"]
      : dispute.status === "under_review" ? ["resolved", "rejected"] : [];
    if (!allowed.includes(req.body.status)) return res.status(409).json({ error: "invalid_transition", message: "Dispute status cannot move backwards" });
    const resolution = String(req.body?.resolution || "").trim().slice(0, 1000);
    if (["resolved", "rejected"].includes(req.body.status) && resolution.length < 5) {
      return res.status(400).json({ error: "bad_request", message: "A resolution note is required" });
    }
    const now = new Date();
    const disputeUpdate = await req.app.locals.orderDisputeCollection.updateOne(
      { _id: dispute._id, status: dispute.status },
      { $set: { status: req.body.status, active: !["resolved", "rejected"].includes(req.body.status), resolution, reviewedBy: req.session.user?.userId, resolvedAt: ["resolved", "rejected"].includes(req.body.status) ? now : null, updatedAt: now } },
    );
    if (!disputeUpdate.modifiedCount) return res.status(409).json({ error: "dispute_changed", message: "Dispute changed while it was being updated" });
    await Promise.all([
      req.app.locals.marketplaceOrderCollection.updateOne({ _id: new ObjectId(dispute.orderId) }, { $set: { disputeStatus: req.body.status, updatedAt: now } }),
      ...[dispute.buyerId, dispute.sellerId].filter(Boolean).map((userId: string) => createNotification(req.app, { userId, type: "dispute_update", title: "Order dispute updated", message: `The order dispute is now ${String(req.body.status).replace("_", " ")}.`, relatedId: dispute.orderId })),
    ]);
    return res.status(200).json({ message: "Dispute updated" });
  });

  router.get("/reports", async (req, res) => {
    const [productReports, supportRequests] = await Promise.all([
      req.app.locals.reportCollection.find({}).sort({ createdAt: -1 }).toArray(),
      req.app.locals.supportCollection.find({}).sort({ createdAt: -1 }).toArray(),
    ]);
    const communityReports = productReports.filter((report: Record<string, any>) => report.targetType === "community_post");
    const communityPostIds = [...new Set<string>(communityReports.map((report: Record<string, any>) => String(report.targetId)))]
      .filter((id) => ObjectId.isValid(id))
      .map((id) => new ObjectId(id));
    const communityPosts = communityPostIds.length
      ? await req.app.locals.communityPostCollection.find({ _id: { $in: communityPostIds } }).toArray()
      : [];
    const communityPostStatus = new Map(communityPosts.map((post: Record<string, any>) => [String(post._id), post.status]));
    const communityCommentIds = [...new Set<string>(productReports
      .filter((report: Record<string, any>) => report.targetType === "community_comment")
      .map((report: Record<string, any>) => String(report.targetId)))]
      .filter((id) => ObjectId.isValid(id))
      .map((id) => new ObjectId(id));
    const communityComments = communityCommentIds.length
      ? await req.app.locals.communityCommentCollection.find({ _id: { $in: communityCommentIds } }).toArray()
      : [];
    const communityCommentStatus = new Map(communityComments.map((comment: Record<string, any>) => [String(comment._id), comment.status]));
    const reports = [
      ...productReports.map((report: Record<string, any>) => ({
        ...serialize(report),
        source: ["community_post", "community_comment"].includes(report.targetType) ? "community" : "marketplace",
        ...(report.targetType === "community_post" ? { contentKind: "post", contentStatus: communityPostStatus.get(String(report.targetId)) || "deleted" } : {}),
        ...(report.targetType === "community_comment" ? { contentKind: "comment", contentStatus: communityCommentStatus.get(String(report.targetId)) || "deleted" } : {}),
      })),
      ...supportRequests.map((request: Record<string, any>) => ({
        ...serialize(request),
        targetType: request.source || "support",
        targetId: request.userId || request.email || "public",
        reason: request.topic,
        details: request.message,
        reportedBy: request.userId,
        reporterName: request.name,
        source: "support",
      })),
    ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return res.status(200).json({ reports });
  });

  router.patch("/reports/:id/resolve", async (req, res) => {
    if (!ObjectId.isValid(req.params.id)) return res.status(400).json({ error: "bad_request", message: "Invalid report id" });
    const report = await req.app.locals.reportCollection.findOne({ _id: new ObjectId(req.params.id) });
    await req.app.locals.reportCollection.updateOne(
      { _id: new ObjectId(req.params.id) },
      { $set: { resolved: true, resolvedAt: new Date(), resolvedBy: req.session.user?.userId } },
    );
    if (report?.reportedBy) await createNotification(req.app, { userId: report.reportedBy, type: "report_update", title: "Report resolved", message: `Your report about ${report.targetName || report.targetType} was reviewed`, relatedId: req.params.id });
    return res.status(200).json({ message: "Report resolved" });
  });

  router.patch("/community/posts/:id/moderate", async (req, res) => {
    if (!ObjectId.isValid(req.params.id) || !["published", "removed"].includes(req.body?.status)) {
      return res.status(400).json({ error: "bad_request", message: "Choose published or removed for community moderation." });
    }
    const post = await req.app.locals.communityPostCollection.findOne({ _id: new ObjectId(req.params.id) });
    if (!post) return res.status(404).json({ error: "not_found", message: "Community post not found." });
    await req.app.locals.communityPostCollection.updateOne({ _id: post._id }, {
      $set: { status: req.body.status, moderatedAt: new Date(), moderatedBy: req.session.user?.userId },
      $unset: req.body.status === "published" ? { hiddenAt: "", hiddenReason: "" } : {},
    });
    return res.status(200).json({ message: req.body.status === "published" ? "Community post restored." : "Community post removed." });
  });

  router.patch("/community/comments/:id/moderate", async (req, res) => {
    if (!ObjectId.isValid(req.params.id) || !["visible", "hidden"].includes(req.body?.status)) {
      return res.status(400).json({ error: "bad_request", message: "Choose visible or hidden for comment moderation." });
    }
    const comment = await req.app.locals.communityCommentCollection.findOne({ _id: new ObjectId(req.params.id) });
    if (!comment) return res.status(404).json({ error: "not_found", message: "Community comment not found." });
    const now = new Date();
    const isHiding = req.body.status === "hidden";
    if (comment.status === req.body.status) {
      return res.status(200).json({ message: isHiding ? "Community comment is already hidden." : "Community comment is already visible." });
    }
    if (!isHiding && comment.parentId) {
      const parent = await req.app.locals.communityCommentCollection.findOne({ _id: new ObjectId(comment.parentId) });
      if (!parent || parent.status !== "visible") {
        return res.status(409).json({ error: "parent_comment_hidden", message: "Restore the parent comment before restoring this reply." });
      }
    }
    const commentUpdate = await req.app.locals.communityCommentCollection.updateOne(
      { _id: comment._id, status: isHiding ? "visible" : "hidden" },
      {
        $set: { status: req.body.status, moderatedAt: now, moderatedBy: req.session.user?.userId, ...(isHiding ? { hiddenReason: "admin_moderation" } : {}) },
        $unset: isHiding ? {} : { hiddenReason: "" },
      },
    );
    if (!commentUpdate.modifiedCount) return res.status(409).json({ error: "comment_changed", message: "Comment changed while it was being moderated." });
    const repliesUpdate = await req.app.locals.communityCommentCollection.updateMany(
      { parentId: String(comment._id), status: isHiding ? "visible" : "hidden", ...(isHiding ? {} : { hiddenReason: "parent_moderated" }) },
      {
        $set: { status: req.body.status, moderatedAt: now, moderatedBy: req.session.user?.userId, ...(isHiding ? { hiddenReason: "parent_moderated" } : {}) },
        $unset: isHiding ? {} : { hiddenReason: "" },
      },
    );
    const changed = Number(commentUpdate.modifiedCount || 0) + Number(repliesUpdate.modifiedCount || 0);
    if (changed && ObjectId.isValid(String(comment.postId))) {
      await req.app.locals.communityPostCollection.updateOne(
        { _id: new ObjectId(String(comment.postId)) },
        { $inc: { commentCount: isHiding ? -changed : changed } },
      );
    }
    return res.status(200).json({ message: isHiding ? "Community comment hidden." : "Community comment restored." });
  });

  router.patch("/support/:id/resolve", async (req, res) => {
    if (!ObjectId.isValid(req.params.id)) return res.status(400).json({ error: "bad_request", message: "Invalid support request id" });
    await req.app.locals.supportCollection.updateOne(
      { _id: new ObjectId(req.params.id) },
      { $set: { resolved: true, status: "resolved", resolvedAt: new Date(), resolvedBy: req.session.user?.userId, updatedAt: new Date() } },
    );
    return res.status(200).json({ message: "Support request resolved" });
  });
}
