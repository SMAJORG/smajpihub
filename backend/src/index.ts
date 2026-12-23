import { effectiveIcon } from "./services/seasonalIcons";
import { saveTestnetWalletConsent } from "./handlers/testnetWalletConsent";
import { startWelcomeDelivery } from "./services/welcomeMessages";
import { allowsTestnetSandboxOrigin, guardTestnetSandboxIdentity } from "./services/testnetCors";
import { SESSION_TTL_SECONDS } from "./services/sessionPolicy";
import { isHubAccessToken } from "./services/persistentSessions";
import mountSsoEndpoints from "./handlers/sso";
import mountAiEndpoints from "./handlers/ai";
import mountAiDelegationEndpoints from "./handlers/aiDelegation";
import { recoverJobsBilling } from "./services/jobsBillingRecovery";
import { expireUnfundedReservations } from "./services/inventoryRecovery";
import mountInstitutionEndpoints from "./handlers/institutions";
import fs from "fs";
import { commerceDatabase, commerceMode, commerceCollectionName, freshMainnetAccounts } from "./services/commerceEnvironment";
import mountTestnetHistory from "./handlers/testnetHistory";
import path from "path";
import crypto from "crypto";
import cors from "cors";
import express from "express";
import cookieParser from "cookie-parser";
import session from "express-session";
import logger from "morgan";
import MongoStore from "connect-mongo";
import { MongoClient } from "mongodb";
import env from "./environments";
import { startStorePaymentRecovery } from "./services/storePaymentRecovery";
import mountPaymentsEndpoints from "./handlers/payments";
import mountLiveTransactions from "./handlers/transactions";
import mountUserEndpoints, { handleSignIn } from "./handlers/users";
import mountReferralEndpoints from "./handlers/referrals";
import mountCommunityEndpoints from "./handlers/community";
import mountGroupEndpoints from "./handlers/groups";
import { publishDueCommunityPosts } from "./services/communityScheduler";

// We must import typedefs for ts-node-dev to pick them up when they change (even though tsc would supposedly
// have no problem here)
// https://stackoverflow.com/questions/65108033/property-user-does-not-exist-on-type-session-partialsessiondata#comment125163548_65381085
import "./types/session";
import mountNotificationEndpoints from "./handlers/notifications";
import mountMarketplaceEndpoints from "./handlers/marketplace";
import mountAdminEndpoints from "./handlers/admin";
import mountMessageEndpoints from "./handlers/messages";
import mountOnboardingEndpoints from "./handlers/onboarding";
import mountSupportEndpoints from "./handlers/support";
import mountUploadEndpoints from "./handlers/uploads";
import mountStreamEndpoints from "./handlers/stream";
import mountSportsEndpoints from "./handlers/sports";
import mountJobsEndpoints from "./handlers/jobs";
import mountTransportEndpoints from "./handlers/transport";
import mountTranslationEndpoints from "./handlers/translations";
import mountHeroBannerEndpoints from "./handlers/heroBanners";
import mountAmbassadorEndpoints from "./handlers/ambassadors";
import mountEducationEndpoints from "./handlers/education";
import mountCourseEndpoints from "./handlers/courses";
import mountCareRouteEndpoints from "./handlers/careroute";
import { createMemoryCollections } from "./services/memoryDatabase";
import { validateAndTouchDeviceSession } from "./services/deviceSessions";

const dbName = env.mongo_db_name;
const buildLegacyMongoUri = () => {
  if (env.mongo_user && env.mongo_password) {
    const username = encodeURIComponent(env.mongo_user);
    const password = encodeURIComponent(env.mongo_password);
    return `mongodb://${username}:${password}@${env.mongo_host}/${dbName}?authSource=admin`;
  }

  return `mongodb://${env.mongo_host}/${dbName}`;
};
const mongoUri = env.mongodb_uri || buildLegacyMongoUri();
const baseMongoClientOptions = {
  serverSelectionTimeoutMS: 15000,
  maxPoolSize: 20,
  minPoolSize: 0,
  maxIdleTimeMS: 60000,
};
const mongoClientOptions = baseMongoClientOptions;
let mongoClientPromise: Promise<MongoClient> | null = null;
const getMongoClient = () => {
  if (!mongoClientPromise)
    mongoClientPromise = MongoClient.connect(mongoUri, mongoClientOptions);
  return mongoClientPromise;
};
const maskMongoUri = (uri: string) =>
  uri.replace(/\/\/([^:/?#]+):([^@/?#]+)@/, "//$1:****@");

//
// I. Initialize and set up the express app and various middlewares and packages:
//

const app: express.Application = express();
const serviceStartedAt = new Date();
app.locals.piNetwork = env.pi_network;
app.locals.commerceMode = commerceMode();
const isProduction = env.is_production;
const crossSiteSession = isProduction && !env.is_solohost;
const sessionTtlSeconds = SESSION_TTL_SECONDS;
const configuredHttps = () => env.frontend_url.split(",").every(origin => origin.trim().startsWith("https://"));
const sessionCookieOptions = {
  httpOnly: true,
  sameSite: crossSiteSession ? ("none" as const) : ("lax" as const),
  secure: isProduction && (!env.is_solohost || configuredHttps()),
  maxAge: 1000 * sessionTtlSeconds,
};

if (isProduction) {
  app.set("trust proxy", 1);
}

console.info("[session-config]", {
  nodeEnv: env.node_env,
  renderDetected: env.is_render,
  soloHost: env.is_solohost,
  production: isProduction,
  secure: sessionCookieOptions.secure,
  sameSite: sessionCookieOptions.sameSite,
  maxAge: sessionCookieOptions.maxAge,
  httpOnly: sessionCookieOptions.httpOnly,
  trustProxy: app.get("trust proxy"),
  sessionCollection: "user_sessions",
  ttlSeconds: sessionTtlSeconds,
});

// Log requests to the console in a compact format:
app.use(logger("dev"));

// Full log of all requests to /log/access.log:
app.use(
  logger("common", {
    stream: fs.createWriteStream(
      path.join(__dirname, "..", "log", "access.log"),
      { flags: "a" },
    ),
  }),
);

// Allow 50 MB video uploads (base64 ~67 MB) on /uploads/video while keeping 8 MB limit elsewhere:
app.use("/uploads/video", express.json({ limit: "75mb" }));
// Enable response bodies to be sent as JSON:
app.use(express.json({ limit: "8mb" }));

// Handle CORS:
const configuredFrontendOrigins = (env.frontend_url || "")
  .split(",")
  .map((origin) => origin.trim().replace(/\/+$/, ""))
  .filter(Boolean);

const corsAllowlist = env.is_solohost
  ? configuredFrontendOrigins
  : [
      "https://smaj.org",
      "https://www.smaj.org",
      "https://smajpihub.com",
      "https://www.smajpihub.com",
      ...(!isProduction ? ["https://sandbox.minepi.com", "http://localhost:3000", "http://localhost:3314", "http://localhost:5173"] : []),
      "https://smajpihub.onrender.com",

      ...configuredFrontendOrigins,
    ];

const allowedOrigins = new Set(corsAllowlist);

console.info("[cors-config]", {
  credentials: true,
  allowedOrigins: [...allowedOrigins],
});

const standardCors = cors({
    origin: (origin, callback) => {
      // Allow non-browser or same-origin server requests.
      if (!origin) {
        callback(null, true);
        return;
      }

      // Primary configured frontend origin(s).
      const normalizedOrigin = origin.replace(/\/+$/, "");

      if (allowedOrigins.has(normalizedOrigin)) {
        callback(null, true);
        return;
      }

      // Allow Codespaces preview hosts for development previews.
      if (!isProduction && origin.endsWith(".app.github.dev")) {
        callback(null, true);
        return;
      }

      callback(new Error(`CORS blocked origin: ${origin}`));
    },
    credentials: true,
  });
const testnetSandboxCors = cors({ origin: "https://sandbox.minepi.com", credentials: true });
const isTestnetSandboxRequest = (req: express.Request) => allowsTestnetSandboxOrigin(req.path, req.get("origin"), Boolean(process.env.PI_TESTNET_API_KEY));
app.use((req, res, next) => isTestnetSandboxRequest(req) ? testnetSandboxCors(req, res, next) : standardCors(req, res, next));

// Reject browser mutations from untrusted or missing cross-site origins.
app.use((req, res, next) => {
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    const origin = req.get("origin");
    if ((origin && !isTestnetSandboxRequest(req) && !allowedOrigins.has(origin.replace(/\/+$/, "")) && !(!isProduction && origin.endsWith(".app.github.dev")))
        || (!origin && req.get("sec-fetch-site") === "cross-site")) return res.status(403).json({ error: "untrusted_origin" });
  }
  next();
});
// Handle cookies
app.use(cookieParser());

// Use sessions:
app.use(
  session({
    secret: env.session_secret,
    resave: false,
    rolling: true,
    saveUninitialized: false,
    cookie: sessionCookieOptions,
    ...(env.use_memory_db
      ? {}
      : {
          store: MongoStore.create({
            clientPromise: getMongoClient(),
            dbName: dbName,
            collectionName: commerceCollectionName("user_sessions", commerceMode()),
            ttl: sessionTtlSeconds,
            autoRemove: "native",
          }),
        }),
  }) as unknown as express.RequestHandler,
);

app.use(guardTestnetSandboxIdentity);
app.use((req, res, next) => {
  if (commerceMode() === "mainnet" && (/^\/admin\/testnet(?:\/|$)/.test(req.path) || req.path === "/user/testnet/wallet-consent")) {
    res.status(410).json({ error: "testnet_development_only", message: "Use the separate Testnet development app. Historical transactions remain read-only." });
    return;
  }
  next();
});

app.use(async (req, res, next) => {
  const bearer = (req.get("authorization") || "").replace(/^Bearer\s+/i, "") || req.get("x-smaj-access-token") || "";
  if (["/admin/testnet/auth/login", "/admin/testnet/auth/logout"].includes(req.path) || (req.path.startsWith("/admin/testnet/") && bearer.startsWith("testnet_admin."))) return next();
  if (isHubAccessToken(bearer) || ["/user/signin", "/signin", "/user/dev-signin", "/user/refresh", "/user/signout"].includes(req.path)) return next();
  const uid = req.session.user?.uid;
  if (!uid || !req.session.deviceSessionId || !app.locals.deviceSessionCollection) return next();
  try {
    if (await validateAndTouchDeviceSession(req, uid)) return next();
    req.session.destroy(() => undefined);
    res.clearCookie("connect.sid", sessionCookieOptions);
    return res.status(401).json({ error: "session_revoked", message: "This device was signed out. Please sign in again." });
  } catch (error) {
    console.error("Device session validation failed:", error);
    return res.status(503).json({ error: "authentication_unavailable" });
  }
});
if (env.session_debug) {
  app.use((req, _, next) => {
    const cookieHeader = req.get("cookie") || "";
    const sessionFingerprint = req.sessionID
      ? crypto
          .createHash("sha256")
          .update(req.sessionID)
          .digest("hex")
          .slice(0, 12)
      : "none";
    console.info("[session-debug]", {
      method: req.method,
      path: req.path,
      sessionFingerprint,
      hasSessionCookie: cookieHeader.includes("connect.sid="),
      hasSessionUser: Boolean(req.session.user?.userId),
      hasBearerAuth: Boolean(
        req.get("authorization") || req.get("x-smaj-access-token"),
      ),
    });
    next();
  });
}

//
// II. Mount app endpoints:
//

// Payments endpoint under /payments:
const paymentsRouter = express.Router();
mountPaymentsEndpoints(paymentsRouter);
app.use("/payments", paymentsRouter);
const testnetHistoryRouter = express.Router();
mountTestnetHistory(testnetHistoryRouter);
app.use("/history/testnet", testnetHistoryRouter);
const transactionsRouter = express.Router();
mountLiveTransactions(transactionsRouter);
app.use("/api/transactions", transactionsRouter);
app.use("/transactions", transactionsRouter); // /api-stripping reverse proxies

// User endpoints (e.g signin, signout) under /user:
const userRouter = express.Router();
userRouter.post("/testnet/wallet-consent", saveTestnetWalletConsent);
mountUserEndpoints(userRouter);
app.use("/user", userRouter);
app.use("/api/users", userRouter);
app.use("/users", userRouter);

const referralRouter = express.Router();
mountReferralEndpoints(referralRouter);
app.use("/referrals", referralRouter);

const communityRouter = express.Router();
mountCommunityEndpoints(communityRouter);
app.use("/community", communityRouter);

const groupsRouter = express.Router();
mountGroupEndpoints(groupsRouter);
app.use("/api/groups", groupsRouter);
app.use("/groups", groupsRouter);

const marketplaceRouter = express.Router();
mountMarketplaceEndpoints(marketplaceRouter);
app.use("/marketplace", marketplaceRouter);

const heroBannerRouter = express.Router();
mountHeroBannerEndpoints(heroBannerRouter);
app.use("/hero-banners", heroBannerRouter);
app.get("/site-content", async (req, res) => {
  try {
    if (!req.app.locals.siteContentCollection) return res.status(503).json({message:"Home content storage is starting."});
    const document = await req.app.locals.siteContentCollection.findOne({_id:"home"});
    res.setHeader("Cache-Control", "no-store");
    return res.json({content:document?.content || {services:[],sections:[]},revision:document?.updatedAt || null});
  } catch { return res.status(503).json({message:"Home content is temporarily unavailable."}); }
});

app.get("/seasonal-icon", async (req,res) => {
  res.setHeader("Cache-Control","no-store");
  try {
    const config = await req.app.locals.siteContentCollection.findOne({_id:"seasonal-icons"});
    return res.json({icon:effectiveIcon(config)});
  } catch { return res.status(503).json({message:"Icon configuration unavailable"}); }
});
const adminRouter = express.Router();
mountAdminEndpoints(adminRouter);
app.use("/admin", adminRouter);

// Canonical auth endpoint matching FLOWS.md Authentication section.
app.post("/signin", handleSignIn);

// Notification endpoints under /notifications:
const notificationRouter = express.Router();
mountNotificationEndpoints(notificationRouter);
app.use("/notifications", notificationRouter);

const messageRouter = express.Router();
mountMessageEndpoints(messageRouter);
app.use("/messages", messageRouter);

const onboardingRouter = express.Router();
mountOnboardingEndpoints(onboardingRouter);
app.use("/onboarding", onboardingRouter);

const supportRouter = express.Router();
mountSupportEndpoints(supportRouter);
app.use("/support", supportRouter);

const uploadRouter = express.Router();
mountUploadEndpoints(uploadRouter);
app.use("/uploads", uploadRouter);

const streamRouter = express.Router();
mountStreamEndpoints(streamRouter);
app.use("/stream", streamRouter);
app.use("/api/stream", streamRouter);

const sportsRouter = express.Router();
mountSportsEndpoints(sportsRouter);
app.use("/sports", sportsRouter);

const aiDelegationRouter = express.Router();
mountAiDelegationEndpoints(aiDelegationRouter);
app.use("/ai-delegation", aiDelegationRouter);

const ssoRouter = express.Router();
mountSsoEndpoints(ssoRouter);
app.use("/sso", ssoRouter);

const aiRouter = express.Router();
mountAiEndpoints(aiRouter);
app.use("/ai", aiRouter);

const jobsRouter = express.Router();
mountJobsEndpoints(jobsRouter);
app.use("/jobs", jobsRouter);

const transportRouter = express.Router();
mountTransportEndpoints(transportRouter);
app.use("/transport", transportRouter);

const translationRouter = express.Router();
mountTranslationEndpoints(translationRouter);
app.use("/translations", translationRouter);

const ambassadorRouter = express.Router();
mountAmbassadorEndpoints(ambassadorRouter);
app.use("/ambassadors", ambassadorRouter);

const educationRouter = express.Router();
mountInstitutionEndpoints(educationRouter);
mountEducationEndpoints(educationRouter);
app.use("/education", educationRouter);

const coursesRouter = express.Router();
mountCourseEndpoints(coursesRouter);
app.use(coursesRouter);

const carerouteRouter = express.Router();
mountCareRouteEndpoints(carerouteRouter);
app.use(carerouteRouter);

app.get("/health", async (_, res) => {
  const ready = Boolean(
    app.locals.userCollection &&
    app.locals.productCollection &&
    app.locals.marketplaceOrderCollection &&
    app.locals.notificationCollection &&
    app.locals.heroBannerCollection &&
    app.locals.transportBookingCollection &&
    app.locals.transportDriverCollection &&
    app.locals.universityCollection &&
    app.locals.universityProgramCollection &&
    app.locals.universityClaimCollection &&
    app.locals.universityApplicationCollection &&
    app.locals.universityPaymentCollection,
  );

  res.status(ready ? 200 : 503).json({
    revision: process.env.RENDER_GIT_COMMIT || process.env.GITHUB_SHA || null,
    status: ready ? "ok" : "starting",
    service: "smaj-pi-hub-backend",
    database: env.use_memory_db ? "memory" : "mongodb",
    commerceMode: commerceMode(),
    accountMode: freshMainnetAccounts() ? "fresh" : "shared",
    paymentNetwork: env.pi_network,
    paymentsEnabled: env.pi_payments_enabled,
    uptimeSeconds: Math.round(process.uptime()),
    startedAt: serviceStartedAt.toISOString(),
    features: {
      heroBanners: Boolean(app.locals.heroBannerCollection),
      education: Boolean(app.locals.universityCollection),
      storePaymentRecovery: Boolean(app.locals.storePaymentRecoveryStarted),
    },
  });
});

// Hello World page to check everything works:
app.get("/", async (_, res) => {
  res.status(200).send({ message: "Hello, World!" });
});

// III. Boot up the app:

const start = async () => {
  try {
    if (env.use_memory_db) {
      Object.assign(app.locals, createMemoryCollections());
      app.locals.memoryDatabase = true;
      console.warn(
        "Using in-memory development database. Data resets when the backend stops.",
      );
    } else {
      const client = await getMongoClient();
      const originalDb = client.db(dbName);
      const db = commerceDatabase(originalDb, commerceMode());
      if (!freshMainnetAccounts()) app.locals.testnetHistoryDb = originalDb;
      const topology = await db.admin().command({ hello: 1 });
      if (env.is_production && !topology.setName && topology.msg !== "isdbgrid") throw new Error("Production requires transaction-capable MongoDB; configure a replica set before rollout");
      app.locals.mongoClient = client;
      app.locals.settlementCollection = db.collection("merchant_settlements");
      app.locals.cvAssetCollection = db.collection("cv_assets");
      app.locals.paymentCollection = db.collection("pi_payments");
      app.locals.liveTransactionCollection = db.collection("pi_live_testnet_transactions");
      await app.locals.liveTransactionCollection.createIndex({ transactionId: 1 }, { unique: true });
      await app.locals.liveTransactionCollection.createIndex({ paymentId: 1 }, { unique: true });
      await app.locals.liveTransactionCollection.createIndex({ network: 1, verified: 1, time: -1 });
      app.locals.marketplaceOrderCollection = db.collection("orders");
      app.locals.orderDisputeCollection = db.collection("order_disputes");
      app.locals.productCollection = db.collection("products");
      app.locals.userCollection = db.collection("users");
      app.locals.referralVisitCollection = db.collection("referral_visits");
      app.locals.piIdentityLinkCollection = db.collection("pi_account_identity_links");
      app.locals.piIdentityChallengeCollection = db.collection("pi_identity_challenges");
      await app.locals.piIdentityChallengeCollection.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
      await app.locals.piIdentityLinkCollection.createIndex({ canonicalUid: 1 });
      app.locals.ssoCodeCollection = db.collection("sso_codes");
      await app.locals.ssoCodeCollection.createIndex({expiresAt:1},{expireAfterSeconds:0});
      app.locals.reportCollection = db.collection("reports");
      app.locals.communityPostCollection = db.collection("community_posts");
      app.locals.communityLikeCollection = db.collection("community_likes");
      app.locals.communityCommentCollection = db.collection("community_comments");
      app.locals.communityFollowCollection = db.collection("community_follows");
      app.locals.communityPreferenceCollection = db.collection("community_preferences");
      app.locals.communityGuestRateLimitCollection = db.collection("community_guest_rate_limits");
      app.locals.communityPollVoteCollection = db.collection("community_poll_votes");
      app.locals.communityGroupCollection = db.collection("community_groups");
      app.locals.groupMemberCollection = db.collection("group_members");
      app.locals.groupInvitationCollection = db.collection("group_invitations");
      app.locals.groupAuditLogCollection = db.collection("group_audit_logs");
      app.locals.favoriteCollection = db.collection("favorites");
      app.locals.reviewCollection = db.collection("reviews");
      app.locals.conversationCollection = db.collection("conversations");
      app.locals.messageCollection = db.collection("messages");
      app.locals.notificationCollection = db.collection("notifications");
      app.locals.pushSubscriptionCollection =
        db.collection("push_subscriptions");
      app.locals.nativePushTokenCollection = db.collection("native_push_tokens");
      app.locals.deviceSessionCollection = db.collection("device_sessions");
      app.locals.onboardingCollection = db.collection(
        "onboarding_applications",
      );
      app.locals.supportCollection = db.collection("support_requests");
      app.locals.heroBannerCollection = db.collection("hero_banners");
      app.locals.siteContentCollection = db.collection("site_content");
      app.locals.ambassadorCollection = db.collection(
        "ambassador_applications",
      );
      app.locals.streamContentCollection = db.collection("stream_content");
      app.locals.streamPlaybackSessionCollection = db.collection("stream_playback_sessions");
      app.locals.streamPostCollection = db.collection("stream_posts");
      app.locals.streamReviewCollection = db.collection("stream_reviews");
      app.locals.streamSettingsCollection = db.collection("stream_settings");
      app.locals.jobCollection = db.collection("jobs");
      app.locals.jobCompanyCollection = db.collection("job_companies");
      app.locals.jobSavedCollection = db.collection("job_saved");
      app.locals.jobApplicationCollection = db.collection("job_applications");
      app.locals.jobProfileCollection = db.collection("job_profiles");
      app.locals.jobAuditCollection = db.collection("job_audit_log");
      app.locals.jobBillingCollection = db.collection("job_billing");
      app.locals.jobPaymentCollection = db.collection("job_payments");
      app.locals.jobDisputeCollection = db.collection("job_disputes");
      app.locals.sessionCollection = db.collection("user_sessions");
      app.locals.testnetA2UCollection = db.collection("testnet_a2u_payments", { writeConcern: { w: "majority", j: true } });
      if (commerceMode() === "testnet-development" && process.env.PI_NETWORK === "Pi Testnet") {
        app.locals.testnetAdminAuthCollection = db.collection("testnet_admin_sessions", { writeConcern: { w: "majority", j: true } });
        await app.locals.testnetAdminAuthCollection.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
      }
      app.locals.transportBookingCollection =
        db.collection("transport_bookings");
      app.locals.transportDriverCollection = db.collection("transport_drivers");
      app.locals.transportVehicleCollection =
        db.collection("transport_vehicles");
      app.locals.transportTripCollection = db.collection("transport_trips");
      app.locals.transportReceiptCollection =
        db.collection("transport_receipts");
      app.locals.transportNotificationCollection = db.collection(
        "transport_notifications",
      );
      app.locals.teacherApplicationCollection = db.collection("teacher_applications");
      app.locals.tutorLessonRequestCollection = db.collection("tutor_lesson_requests");
      app.locals.tutorLikeCollection = db.collection("tutor_likes");
      app.locals.institutionEvidenceCollection = db.collection("institution_evidence");
      app.locals.institutionCollection = db.collection("institutions");
      app.locals.institutionAdminCollection = db.collection("institution_admins");
      app.locals.institutionApplicationCollection = db.collection("institution_applications");
      app.locals.institutionProgramCollection = db.collection("institution_programs");
      app.locals.institutionStudentApplicationCollection = db.collection("institution_student_applications");
      app.locals.institutionAnnouncementCollection = db.collection("institution_announcements");
      app.locals.institutionAuditCollection = db.collection("institution_audit");
      app.locals.universityCollection = db.collection("universities");
      app.locals.universityProgramCollection = db.collection(
        "university_programs",
      );
      app.locals.universityClaimCollection = db.collection("university_claims");
      app.locals.universityApplicationCollection = db.collection(
        "university_applications",
      );
      app.locals.universityPaymentCollection = db.collection(
        "university_payments",
      );
      app.locals.courseCollection = db.collection("courses");
      app.locals.coursePaymentCollection = db.collection("course_payments");
      app.locals.enrollmentCollection = db.collection("enrollments");
      app.locals.lessonProgressCollection = db.collection("lesson_progress");
      app.locals.quizCollection = db.collection("quizzes");
      app.locals.quizSubmissionCollection = db.collection("quiz_submissions");
      app.locals.certificateCollection = db.collection("certificates");
      const companyIndexes = await app.locals.jobCompanyCollection.listIndexes().toArray();
      const uniqueOwnerIndex = companyIndexes.find((index: { key?: Record<string, number>; unique?: boolean }) =>
        index.unique === true && index.key?.ownerId === 1,
      );
      if (uniqueOwnerIndex?.name) await app.locals.jobCompanyCollection.dropIndex(uniqueOwnerIndex.name);
      await app.locals.jobCompanyCollection.createIndex({ ownerId: 1 });
      await app.locals.jobCompanyCollection.createIndex(
        { ownerId: 1, requestId: 1 },
        { unique: true, partialFilterExpression: { requestId: { $type: "string" } } },
      );
      // Read indexes for the isolated homepage verification/backfill worker.
      await Promise.all([
        app.locals.marketplaceOrderCollection.createIndex({ paymentStatus: 1, paidAt: -1 }),
        app.locals.jobBillingCollection.createIndex({ status: 1, paidAt: -1 }),
        app.locals.transportBookingCollection.createIndex({ paymentStatus: 1, updatedAt: -1 }),
        app.locals.coursePaymentCollection.createIndex({ status: 1, completed_at: -1 }),
        app.locals.universityPaymentCollection.createIndex({ status: 1, completed_at: -1 }),
        app.locals.userCollection.createIndex({ "streamSubscription.paymentStatus": 1, "streamSubscription.startedAt": -1 }),
      ]);
      await Promise.all([
        app.locals.userCollection.createIndex({ uid: 1 }, { unique: true }),
        app.locals.userCollection.createIndex({ "sellerStore.slug": 1 }, { unique: true, partialFilterExpression: { "sellerStore.slug": { $type: "string" } }, collation: { locale: "en", strength: 2 } }),
        app.locals.userCollection.createIndex({ referralCode: 1 }, { unique: true, sparse: true }),
        app.locals.userCollection.createIndex({ invitedByUid: 1, createdAt: -1 }),
        app.locals.referralVisitCollection.createIndex({ referralCode: 1, visitorHash: 1 }, { unique: true }),
        app.locals.referralVisitCollection.createIndex({ referralCode: 1, createdAt: -1 }),
        app.locals.userCollection.createIndex({ piUsername: 1 }),
        app.locals.communityPostCollection.createIndex({ status: 1, createdAt: -1 }),
        app.locals.communityPostCollection.createIndex({ status: 1, publishAt: 1 }),
        app.locals.communityPostCollection.createIndex({ authorId: 1, createdAt: -1 }),
        app.locals.communityPostCollection.createIndex(
          { authorId: 1, clientRequestId: 1 },
          { unique: true, partialFilterExpression: { clientRequestId: { $type: "string" } } },
        ),
        app.locals.communityPostCollection.createIndex({ repostOf: 1, status: 1 }),
        app.locals.communityPostCollection.createIndex(
          { authorId: 1, repostOf: 1 },
          { unique: true, partialFilterExpression: { type: "repost", status: "published" } },
        ),
        app.locals.communityLikeCollection.createIndex({ postId: 1, userId: 1 }, { unique: true }),
        app.locals.communityCommentCollection.createIndex({ postId: 1, createdAt: 1 }),
        app.locals.communityFollowCollection.createIndex({ followerId: 1, followingId: 1 }, { unique: true }),
        app.locals.communityFollowCollection.createIndex({ followingId: 1, createdAt: -1 }),
        app.locals.communityPreferenceCollection.createIndex({ userId: 1, kind: 1, targetId: 1 }, { unique: true }),
        app.locals.communityGuestRateLimitCollection.createIndex({ ipHash: 1, action: 1, windowStart: 1 }, { unique: true }),
        app.locals.communityGuestRateLimitCollection.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
        app.locals.communityPollVoteCollection.createIndex({ postId: 1, userId: 1 }, { unique: true }),
        app.locals.communityGroupCollection.createIndex({ memberIds: 1, updatedAt: -1 }),
        app.locals.communityGroupCollection.createIndex({ creatorId: 1, createdAt: -1 }),
        app.locals.groupMemberCollection.createIndex({ groupId: 1, userId: 1 }, { unique: true }),
        app.locals.groupMemberCollection.createIndex({ userId: 1, status: 1, joinedAt: -1 }),
        app.locals.groupMemberCollection.createIndex({ groupId: 1, status: 1, role: 1 }),
        app.locals.groupInvitationCollection.createIndex({ tokenHash: 1 }, { unique: true }),
        app.locals.groupInvitationCollection.createIndex({ groupId: 1, revokedAt: 1, createdAt: -1 }),
        app.locals.groupAuditLogCollection.createIndex({ groupId: 1, createdAt: -1 }),
        app.locals.conversationCollection.createIndex({ contextType: 1, groupId: 1 }, { sparse: true }),
        app.locals.reportCollection.createIndex(
          { targetType: 1, targetId: 1, reportedBy: 1 },
          { unique: true, partialFilterExpression: { targetType: "community_post" } },
        ),
        app.locals.reportCollection.createIndex(
          { targetId: 1, reportedBy: 1 },
          { name: "community_comment_reporter_unique", unique: true, partialFilterExpression: { targetType: "community_comment" } },
        ),
        app.locals.productCollection.createIndex({
          sellerId: 1,
          createdAt: -1,
        }),
        app.locals.productCollection.createIndex({
          active: 1,
          approved: 1,
          reviewStatus: 1,
          hidden: 1,
          createdAt: -1,
        }),
        app.locals.productCollection.createIndex({
          category: 1,
          active: 1,
          approved: 1,
          reviewStatus: 1,
        }),
        app.locals.marketplaceOrderCollection.createIndex({
          buyerId: 1,
          createdAt: -1,
        }),
        app.locals.marketplaceOrderCollection.createIndex({
          sellerId: 1,
          createdAt: -1,
        }),
        app.locals.orderDisputeCollection.createIndex({
          orderId: 1,
          createdAt: -1,
        }),
        app.locals.orderDisputeCollection.createIndex({
          status: 1,
          updatedAt: -1,
        }),
        app.locals.orderDisputeCollection.createIndex(
          { orderId: 1, active: 1 },
          { unique: true, partialFilterExpression: { active: true } },
        ),
        app.locals.conversationCollection.createIndex({
          participants: 1,
          updatedAt: -1,
        }),
        app.locals.conversationCollection.createIndex(
          { pairKey: 1 },
          {
            unique: true,
            partialFilterExpression: { pairKey: { $type: "string" } },
          },
        ),
        app.locals.messageCollection.createIndex({ conversationId: 1, senderId: 1, clientMessageId: 1 }, { unique: true, partialFilterExpression: { clientMessageId: { $type: "string" } } }),
        app.locals.messageCollection.createIndex({ conversationId: 1, _id: -1 }),
        app.locals.messageCollection.createIndex({ welcomeAccountId: 1 }, { unique: true, partialFilterExpression: { welcomeAccountId: { $type: "string" } } }),
        app.locals.userCollection.createIndex({ welcomeMessagePending: 1 }, { partialFilterExpression: { welcomeMessagePending: true } }),
        app.locals.messageCollection.createIndex({
          conversationId: 1,
          createdAt: 1,
        }),
        app.locals.notificationCollection.createIndex({
          userId: 1,
          createdAt: -1,
        }),
        app.locals.notificationCollection.createIndex(
          { userId: 1, dedupeKey: 1 },
          { unique: true, partialFilterExpression: { dedupeKey: { $type: "string" } } },
        ),
        app.locals.pushSubscriptionCollection.createIndex(
          { endpoint: 1 },
          { unique: true },
        ),
        app.locals.pushSubscriptionCollection.createIndex({ userId: 1 }),
        app.locals.nativePushTokenCollection.createIndex({ token: 1 }, { unique: true }),
        app.locals.nativePushTokenCollection.createIndex({ userId: 1 }),
        app.locals.deviceSessionCollection.createIndex({ sessionKey: 1 }, { unique: true }),
        app.locals.deviceSessionCollection.createIndex({ refreshTokenHash: 1 }, { unique: true, sparse: true }),
        app.locals.deviceSessionCollection.createIndex({ userId: 1, active: 1, lastActiveAt: -1 }),
        app.locals.deviceSessionCollection.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
        app.locals.heroBannerCollection.createIndex({
          placement: 1,
          active: 1,
          order: 1,
        }),
        app.locals.heroBannerCollection.createIndex(
          { sourceKey: 1 },
          { unique: true, sparse: true },
        ),
        app.locals.ambassadorCollection.createIndex(
          { userId: 1 },
          { unique: true },
        ),
        app.locals.ambassadorCollection.createIndex({
          status: 1,
          countryCode: 1,
          services: 1,
        }),
        app.locals.streamContentCollection.createIndex({
          creatorId: 1,
          createdAt: -1,
        }),
        app.locals.streamPostCollection.createIndex({
          creatorId: 1,
          createdAt: -1,
        }),
        app.locals.streamPostCollection.createIndex({
          visibility: 1,
          createdAt: -1,
        }),
        app.locals.streamReviewCollection.createIndex(
          { userId: 1, mediaType: 1, tmdbId: 1 },
          { unique: true },
        ),
        app.locals.streamReviewCollection.createIndex({
          status: 1,
          popularityScore: -1,
          createdAt: -1,
        }),
        app.locals.jobCollection.createIndex({ slug: 1 }, { unique: true }),
        app.locals.jobCollection.createIndex({
          status: 1,
          category: 1,
          createdAt: -1,
        }),
        app.locals.jobCollection.createIndex({
          moderationStatus: 1,
          expiresAt: 1,
          mode: 1,
        }),
        app.locals.jobCollection.createIndex({ employerId: 1, createdAt: -1 }),
        app.locals.jobCompanyCollection.createIndex(
          { slug: 1 },
          { unique: true },
        ),
        app.locals.jobCompanyCollection.createIndex({
          directoryPriority: 1,
          name: 1,
        }),
        app.locals.jobSavedCollection.createIndex(
          { userId: 1, jobId: 1 },
          { unique: true },
        ),
        app.locals.jobApplicationCollection.createIndex(
          { candidateId: 1, jobId: 1 },
          { unique: true },
        ),
        app.locals.jobApplicationCollection.createIndex(
          { idempotencyKey: 1 },
          { unique: true, partialFilterExpression: { idempotencyKey: { $type: "string" } } },
        ),
        app.locals.jobApplicationCollection.createIndex({
          employerId: 1,
          status: 1,
          createdAt: -1,
        }),
        app.locals.jobProfileCollection.createIndex(
          { userId: 1 },
          { unique: true },
        ),
        app.locals.jobAuditCollection.createIndex({
          targetId: 1,
          createdAt: -1,
        }),
        app.locals.jobBillingCollection.createIndex(
          { billingId: 1 },
          { unique: true },
        ),
        app.locals.jobBillingCollection.createIndex({
          employerId: 1,
          status: 1,
          createdAt: -1,
        }),
        app.locals.jobPaymentCollection.createIndex(
          { paymentRecordId: 1 },
          { unique: true },
        ),
        app.locals.jobPaymentCollection.createIndex(
          { txid: 1 },
          { unique: true },
        ),
        app.locals.jobPaymentCollection.createIndex({
          applicationId: 1,
          createdAt: -1,
        }),
        app.locals.jobDisputeCollection.createIndex(
          { disputeId: 1 },
          { unique: true },
        ),
        app.locals.jobDisputeCollection.createIndex({
          status: 1,
          createdAt: -1,
        }),
        app.locals.streamPlaybackSessionCollection.createIndex({ creatorId: 1, updatedAt: -1 }),
        app.locals.streamContentCollection.createIndex(
          { cloudflareUid: 1 },
          { unique: true },
        ),
        app.locals.streamContentCollection.createIndex({
          moderationStatus: 1,
          processingStatus: 1,
          createdAt: -1,
        }),
        app.locals.sessionCollection.createIndex(
          { expires: 1 },
          { expireAfterSeconds: 0 },
        ),
        app.locals.transportBookingCollection.createIndex({
          userId: 1,
          createdAt: -1,
        }),
        app.locals.transportBookingCollection.createIndex(
          { bookingId: 1 },
          { unique: true },
        ),
        app.locals.transportDriverCollection.createIndex({ userId: 1 }),
        app.locals.transportDriverCollection.createIndex(
          { driverId: 1 },
          { unique: true },
        ),
        app.locals.transportDriverCollection.createIndex({
          "currentLocation.lat": 1,
          "currentLocation.lng": 1,
        }),
        app.locals.transportVehicleCollection.createIndex({ userId: 1 }),
        app.locals.transportVehicleCollection.createIndex(
          { vehicleId: 1 },
          { unique: true },
        ),
        app.locals.transportTripCollection.createIndex({
          userId: 1,
          createdAt: -1,
        }),
        app.locals.transportTripCollection.createIndex(
          { tripId: 1 },
          { unique: true },
        ),
        app.locals.transportReceiptCollection.createIndex({
          userId: 1,
          createdAt: -1,
        }),
        app.locals.transportReceiptCollection.createIndex(
          { receiptId: 1 },
          { unique: true },
        ),
        app.locals.transportNotificationCollection.createIndex({
          userId: 1,
          createdAt: -1,
        }),
        app.locals.teacherApplicationCollection.createIndex({ user_id: 1 }, { unique: true }),
        app.locals.teacherApplicationCollection.createIndex({ status: 1, submitted_at: -1 }),
        app.locals.tutorLessonRequestCollection.createIndex({ student_id: 1, created_at: -1 }),
        app.locals.tutorLessonRequestCollection.createIndex({ tutor_id: 1, status: 1, created_at: -1 }),
        app.locals.tutorLikeCollection.createIndex({ tutor_id: 1, student_id: 1 }, { unique: true }),
        app.locals.universityCollection.createIndex(
          { slug: 1 },
          { unique: true },
        ),
        app.locals.universityCollection.createIndex({
          partnership_status: 1,
          country: 1,
          updated_at: -1,
        }),
        app.locals.universityProgramCollection.createIndex({
          university_id: 1,
          created_at: -1,
        }),
        app.locals.universityClaimCollection.createIndex({
          university_id: 1,
          review_status: 1,
          submitted_at: -1,
        }),
        app.locals.universityApplicationCollection.createIndex({
          applicant_id: 1,
          created_at: -1,
        }),
        app.locals.universityApplicationCollection.createIndex({
          university_id: 1,
          status: 1,
          created_at: -1,
        }),
        app.locals.universityPaymentCollection.createIndex({
          user_id: 1,
          created_at: -1,
        }),
        app.locals.universityPaymentCollection.createIndex({
          university_id: 1,
          status: 1,
          created_at: -1,
        }),
        app.locals.enrollmentCollection.createIndex({ user_id: 1, course_id: 1, institutionId: 1 }, { unique: true, partialFilterExpression: { institutionId: { $exists: true }, course_id: { $gt: "" } } }),
        app.locals.certificateCollection.createIndex({ enrollment_id: 1, institutionId: 1 }, { unique: true, partialFilterExpression: { institutionId: { $exists: true } } }),
        app.locals.institutionEvidenceCollection.createIndex({ userId: 1, url: 1 }),
        app.locals.institutionCollection.createIndex({ slug: 1 }, { unique: true }),
        app.locals.institutionCollection.createIndex({ status: 1, institutionType: 1, country: 1 }),
        app.locals.institutionAdminCollection.createIndex({ institutionId: 1, userId: 1 }, { unique: true }),
        app.locals.institutionApplicationCollection.createIndex({ applicantId: 1, status: 1 }),
        app.locals.institutionProgramCollection.createIndex({ institutionId: 1, status: 1 }),
        app.locals.institutionStudentApplicationCollection.createIndex({ institutionId: 1, userId: 1 }),
        app.locals.institutionAuditCollection.createIndex({ institutionId: 1, at: -1 }),
        app.locals.enrollmentCollection.createIndex({ institutionId: 1, programId: 1, user_id: 1 }, { unique: true, partialFilterExpression: { programId: { $exists: true } } }),
        app.locals.courseCollection.createIndex({ slug: 1 }, { unique: true }),
        app.locals.courseCollection.createIndex({
          status: 1,
          published_at: -1,
          enrollment_count: -1,
        }),
        app.locals.courseCollection.createIndex({
          category: 1,
          level: 1,
          course_type: 1,
          status: 1,
        }),
        app.locals.courseCollection.createIndex({
          instructor_id: 1,
          created_at: -1,
        }),
        app.locals.enrollmentCollection.createIndex({
          user_id: 1,
          created_at: -1,
        }),
        app.locals.enrollmentCollection.createIndex({
          course_id: 1,
          status: 1,
        }),
        app.locals.certificateCollection.createIndex(
          { certificate_id: 1 },
          { unique: true },
        ),
        app.locals.certificateCollection.createIndex({
          user_id: 1,
          created_at: -1,
        }),
      ]);
    }

    console.log(
      env.use_memory_db
        ? "Connected to in-memory development database"
        : `Connected to MongoDB on: ${maskMongoUri(mongoUri)}`,
    );

    if (env.pi_payments_enabled && !env.use_memory_db) {
      startStorePaymentRecovery(app);
      let busy = false;
      const billingTimer = setInterval(() => { if (busy) return; busy = true; void recoverJobsBilling(app).catch(() => undefined).finally(() => { busy = false; }); }, 15000);
      billingTimer.unref();
    }

    if (!env.use_memory_db) {
      const inventoryTimer = setInterval(() => { void expireUnfundedReservations(app).catch(() => console.error("Inventory recovery unavailable")); }, 60000);
      inventoryTimer.unref();
    }
    startWelcomeDelivery(app);
    let publishing = false;
    const publishScheduledPosts = () => {
      if (publishing) return;
      publishing = true;
      void publishDueCommunityPosts(app).catch(error => console.error("Scheduled community post publishing failed:", error)).finally(() => { publishing = false; });
    };
    publishScheduledPosts();
    const communityPostTimer = setInterval(publishScheduledPosts, 30_000);
    communityPostTimer.unref();
    app.listen(env.port, () => {
      console.log(`SMAJ PI HUB backend listening on port ${env.port}!`);
      console.log(
        `CORS config: configured to respond to a frontend hosted on ${env.frontend_url}`,
      );
    });
  } catch (err) {
    console.error("Connection to MongoDB failed: ", err);
    process.exit(1);
  }
};

start();
