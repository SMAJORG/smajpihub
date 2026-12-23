import { randomUUID } from "crypto";
import { deliverWelcomeMessage } from "../services/welcomeMessages";
import mountSmajVerification from "./smajVerification";
import { smajVerification } from "../services/smajVerification";
import { freshMainnetAccounts } from "../services/commerceEnvironment";
import mountPiIdentityLinks from "./piIdentityLinks";
import { IdentityLinkError, resolveLinkedPiAccount } from "../services/piIdentityLinks";
import { verifiedPiIdentityFields } from "../services/piRecipientIdentity";
import { SESSION_TTL_MS, REFRESH_COOKIE } from "../services/sessionPolicy";
import { issuePersistentSession, refreshPersistentSession, setRefreshCookie } from "../services/persistentSessions";
import { presenceUpdate } from "../services/userPresence";
import { synchronizeAvatarSnapshots } from "../services/profileAvatars";
import { Router, Request, Response } from "express";

import { ObjectId } from "mongodb";
import { getUserPlatformAPIClient } from "../services/platformAPIClient";
import env from "../environments";
import { minimalSessionUser, resolveCurrentUser } from "../services/auth";
import { createNotification } from "../services/notifications";
import { assertNoBase64Images, resolveImageValue } from "../services/imageStorage";
import { currentDeviceSessionKey, ensureDeviceSession, type DeviceMetadata } from "../services/deviceSessions";
import { ensureReferralCode, verifyReferralAttribution } from "../services/referrals";
import { avatarFrameIds, getEligibleAvatarFrames, getEligibleAvatarFramesForUsers, resolveAvatarFrame } from "../services/avatarFrames";

type VerifiedPiUser = {
  uid?: string;
  username?: string;
  wallet_address?: string;
  credentials?: { scopes?: string[]; valid_until?: { timestamp?: number } };
};

const crossSiteSession = env.is_production && !env.is_solohost;
const sessionCookieOptions = {
  httpOnly: true,
  sameSite: crossSiteSession ? "none" as const : "lax" as const,
  secure: env.is_production && (!env.is_solohost || env.frontend_url.split(",").every(origin => origin.trim().startsWith("https://"))),
  maxAge: SESSION_TTL_MS,
};
const normalizePiUsername = (username: string) => username.trim().replace(/^@+/, "").toLowerCase();
const isConfiguredAdminUser = (user: any) => {
  const usernames = [user?.piUsername, user?.username].map((value) => normalizePiUsername(String(value || "")));
  return usernames.some((username) => env.admin_pi_usernames.includes(username));
};
const verificationStatus = (user: any) => ["none", "pending", "approved", "rejected"].includes(user?.verificationStatus) ? user.verificationStatus : user?.verificationRequested ? "pending" : "none";
const hasCompletePiProfile = (user: any) => Boolean(user?.displayName && user?.piUsername && user?.country && user?.contactPhone && user?.avatar && user?.bio);
const canShowPublicVerification = (user: any) => user?.role === "admin" || hasCompletePiProfile(user);
const normalizeVerificationLevel = (user: any) => {
  const level = user?.verificationLevel === "verified" ? "pi_verified" : user?.verificationLevel;
  if (level === "trusted_seller") return user?.sellerActive || user?.role === "seller" || user?.role === "admin" ? "trusted_seller" : "pi_verified";
  if (level === "seller_verified") return user?.sellerActive || user?.role === "seller" ? "seller_verified" : "pi_verified";
  if (level === "pi_verified") return "pi_verified";
  return "basic";
};
const publicVerificationLevel = (user: any) => verificationStatus(user) === "approved" && canShowPublicVerification(user) ? normalizeVerificationLevel(user) : "basic";
const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const toClientUser = (user: any, activeAvatarFrame: ReturnType<typeof resolveAvatarFrame> = null) => user ? ({
  accountEnvironment: freshMainnetAccounts() ? "mainnet" : "legacy",
  uid: user.uid,
  username: user.username,
  piUsername: user.piUsername,
  displayName: user.displayName,
  country: user.country,
  contactPhone: user.contactPhone || "",
  avatar: user.avatar || "",
  coverImage: user.coverImage || "",
  bio: user.bio || "",
  language: (typeof user.settings?.language === "string" && user.settings.language !== "English" ? user.settings.language : "") || user.language || "English",
  languagePreferenceSaved: Boolean(user.languagePreferenceSaved || user.language || (user.settings?.language && user.settings.language !== "English")),
  sellerActive: Boolean(user.sellerActive || user.role === "seller"),
  publicProfile: user.publicProfile !== false && user.settings?.publicProfile !== false,
  allowContact: user.allowContact !== false && user.settings?.allowContact !== false,
  openToWork: user.openToWork === true,
  activeAvatarFrame,
  role: user.role,
  roles: user.roles,
  blocked: Boolean(user.blocked),
  smajVerification: smajVerification(user),
  verificationLevel: publicVerificationLevel(user),
  verificationStatus: verificationStatus(user),
  verificationRequested: Boolean(user.verificationRequested),
  verificationRequestType: user.verificationRequestType || "",
  settings: user.settings || { theme: "light", language: "English", notifications: true },
  createdAt: user.createdAt,
}) : null;
const toClientUserWithFrame = async (locals: Record<string, any>, user: any) => {
  if (!user) return null;
  const eligibleFrames = await getEligibleAvatarFrames(locals, user);
  return toClientUser(user, resolveAvatarFrame(user, eligibleFrames));
};

export const handleLanguagePreference = async (req: Request, res: Response) => {
  try {
    const user = await resolveCurrentUser(req);
    if (!user) return res.status(401).json({ error: "unauthorized", message: "Sign in before saving your language." });
    const language = req.body?.language;
    if (typeof language !== "string" || !["en", "fr", "ar", "ha", "es", "pt", "zh", "sw", "hi", "tr"].includes(language)) {
      return res.status(400).json({ error: "invalid_language", message: "Choose a supported language." });
    }
    const collection = req.app.locals.userCollection;
    // MongoDB cannot set settings.language when a legacy settings field is
    // null or a scalar. Repair only the value we just read, so a concurrent
    // valid settings update is never overwritten by this initialization.
    if (!user.settings || Object.prototype.toString.call(user.settings) !== "[object Object]") {
      await collection.updateOne({ uid: user.uid, settings: user.settings ?? null }, { $set: { settings: { theme: "light", notifications: true } } });
    }
    const saved = await collection.updateOne({ uid: user.uid }, { $set: { language, "settings.language": language, languagePreferenceSaved: true } });
    if (!saved.matchedCount) return res.status(409).json({ error: "profile_unavailable", message: "Your profile could not be saved. Please retry." });
    const updated = await collection.findOne({ uid: user.uid });
    if (!updated) return res.status(503).json({ error: "profile_unavailable" });
    res.setHeader("Cache-Control", "no-store");
    return res.json({ user: await toClientUserWithFrame(req.app.locals, updated) });
  } catch {
    return res.status(503).json({ error: "language_save_unavailable", message: "Language could not be saved. Please try again." });
  }
};

const saveSession = (req: Request) => new Promise<void>((resolve, reject) => {
  req.session.save((err) => (err ? reject(err) : resolve()));
});

const regenerateSession = (req: Request) => new Promise<void>((resolve, reject) => {
  req.session.regenerate((err) => (err ? reject(err) : resolve()));
});

const establishAuthSession = async (req: Request, currentUser: any, device: DeviceMetadata = {}) => {
  const nextUser = minimalSessionUser(currentUser);
  req.session.cookie.maxAge = SESSION_TTL_MS;
  const previousDevice = currentDeviceSessionKey(req);
  if (previousDevice) {
    await req.app.locals.deviceSessionCollection?.updateOne(
      { sessionKey: previousDevice }, { $set: { active: false, revokedAt: new Date() } },
    );
  }
  await regenerateSession(req);
  req.session.cookie.maxAge = SESSION_TTL_MS;
  delete (req.session as any).currentUser;
  delete (req.session as any).accessToken;
  delete (req.session as any).piUser;
  req.session.user = nextUser;
  await saveSession(req);
  await ensureDeviceSession(req, currentUser.uid, device);
  await saveSession(req);
  if (env.session_debug) {
    console.info("[session-signin]", {
      expectedCookie: {
        secure: sessionCookieOptions.secure,
        sameSite: sessionCookieOptions.sameSite,
        httpOnly: sessionCookieOptions.httpOnly,
        maxAge: sessionCookieOptions.maxAge,
      },
      resolvedCookie: {
        originalMaxAge: req.session.cookie.originalMaxAge,
        expires: req.session.cookie.expires,
        secure: req.session.cookie.secure,
        sameSite: req.session.cookie.sameSite,
        httpOnly: req.session.cookie.httpOnly,
      },
      sessionKeys: Object.keys(req.session).filter((key) => key !== "id"),
      userKeys: Object.keys(req.session.user || {}),
      sessionPayloadBytes: Buffer.byteLength(JSON.stringify({ user: req.session.user, cookie: req.session.cookie })),
    });
  }
};

const refreshExistingAuthSession = async (req: Request, currentUser: any) => {
  if (!currentUser || !req.session.user?.userId) return;
  delete (req.session as any).currentUser;
  delete (req.session as any).accessToken;
  delete (req.session as any).piUser;
  req.session.user = minimalSessionUser(currentUser);
  await saveSession(req);
};

const destroySession = async (req: Request, res: Response) => {
  const currentUser = await resolveCurrentUser(req).catch(() => null)
    || (await refreshPersistentSession(req).catch(() => null))?.user;
  if (currentUser) {
    await req.app.locals.userCollection.updateOne({ _id: currentUser._id }, { $unset: { accessToken: "" } });
    await req.app.locals.userCollection.updateOne({ _id: currentUser._id }, { $set: { accessTokenRevokedAt: new Date() }, $unset: { accessToken: "" } });
    const sessionKey = currentDeviceSessionKey(req);
    if (sessionKey && req.app.locals.deviceSessionCollection) {
      await req.app.locals.deviceSessionCollection.updateOne({ sessionKey, userId: currentUser.uid }, { $set: { active: false, revokedAt: new Date() } });
      await req.app.locals.nativePushTokenCollection?.deleteOne({ sessionKey, userId: currentUser.uid });
    }
    await createNotification(req.app, {
      userId: currentUser.uid,
      type: "security_logout",
      title: "Signed out",
      message: "Your SMAJ PI HUB account was signed out.",
      relatedId: "settings",
    });
  }

  req.session.destroy((err) => {
    if (err) {
      console.error("Error during signout:", err);
      return res.status(500).json({ error: "internal_error", message: "Failed to sign out" });
    }

    res.clearCookie("connect.sid", sessionCookieOptions);
    res.clearCookie(REFRESH_COOKIE, { ...sessionCookieOptions, path: "/user" });
    return res.status(200).json({ message: "User signed out" });
  });
};

export const handleSignIn = async (req: Request, res: Response) => {
  const auth = req.body?.authResult;
  const userCollection = req.app.locals.userCollection;

  const requestId = randomUUID();
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-SMAJ-Request-Id", requestId);
  let stage = "request";
  const failure = (status: number, error: string, message: string, upstreamStatus?: number) => {
    // Do not log credentials, Axios errors, user identities or MongoDB URLs.
    console.warn("[pi-signin]", { requestId, stage, status, error, upstreamStatus, revision: process.env.RENDER_GIT_COMMIT || null });
    return res.status(status).json({ error, message, requestId, stage });
  };
  if (typeof auth?.accessToken !== "string" || !auth.accessToken.trim() || auth.accessToken.length > 8192) {
    return failure(400, "pi_token_missing", "Pi sign-in did not provide an access token. Please retry sign-in.");
  }
  if (!userCollection) return failure(503, "signin_database_unavailable", "The account server database is not ready. Please retry shortly.");

  let verifiedUser: VerifiedPiUser;
  stage = "pi_verification";
  try {
    const meResponse = await getUserPlatformAPIClient().get<VerifiedPiUser>("/v2/me", {
      headers: { Authorization: `Bearer ${auth.accessToken}` }, timeout: 20000,
    });
    verifiedUser = meResponse.data ?? {};
  } catch (err: any) {
    const upstream = err.response?.status;
    if (upstream === 401) return failure(401, "pi_token_rejected", "Pi rejected or expired this sign-in token. Please authenticate with Pi again.", upstream);
    if (upstream === 403) return failure(403, "pi_permissions_denied", "Pi denied this app's sign-in permissions. Review the app permissions in Pi.", upstream);
    if (err.code === "ECONNABORTED" || err.code === "ETIMEDOUT") return failure(504, "pi_verification_timeout", "The account server timed out while contacting Pi. Please retry shortly.", upstream);
    if (upstream === 404 || upstream === 400) return failure(503, "pi_api_configuration_error", "The account server could not reach the configured Pi identity endpoint. The administrator must check PLATFORM_API_URL.", upstream);
    return failure(503, upstream === 429 ? "pi_verification_rate_limited" : "pi_verification_unavailable", upstream === 429 ? "Pi is limiting sign-in verification requests. Please wait and retry." : "The account server could not verify this sign-in with Pi. Please retry shortly.", upstream);
  }
  if (typeof verifiedUser.uid !== "string" || !verifiedUser.uid.trim()) return failure(502, "pi_identity_invalid", "Pi returned an incomplete identity to the account server. Please retry shortly.");
  if (verifiedUser.credentials?.valid_until?.timestamp && verifiedUser.credentials.valid_until.timestamp * 1000 <= Date.now()) return failure(401, "pi_token_expired", "This Pi sign-in token expired. Please authenticate with Pi again.");

  // SDK user fields are presentation data, not authentication assertions. Only
  // the token-verified identity selects the account, even if names changed.
  const normalizedUser = { uid: verifiedUser.uid, username: typeof verifiedUser.username === "string" ? verifiedUser.username.trim() : "" };
  const isConfiguredAdmin = normalizedUser.username ? env.admin_pi_usernames.includes(normalizePiUsername(normalizedUser.username)) : false;

  try {
    // Original Pi sign-in: use only the identity verified by Pi's /me endpoint.
    stage = "account_lookup";
    let currentUser = await resolveLinkedPiAccount(req.app.locals, normalizedUser.uid);
    if (currentUser) {
      if (currentUser.blocked) return failure(403, "blocked", "This SMAJ account has been blocked.");
      const linked = currentUser.uid !== normalizedUser.uid;
      if (linked) normalizedUser.username = currentUser.piUsername || currentUser.username || "";
      normalizedUser.username ||= currentUser.piUsername || currentUser.username || "";
      stage = "account_write";
      const updates: Record<string, any> = {
        lastSeenAt: new Date(), username: normalizedUser.username, piUsername: normalizedUser.username,
        // Keep original app payment credentials and wallet consent isolated.
        ...(!linked ? { ...verifiedPiIdentityFields({ uid: verifiedUser.uid, wallet_address: verifiedUser.wallet_address }, currentUser), accessToken: auth.accessToken, accessTokenRevokedAt: null } : {}),
      };
      // Keep saved profile, verification, seller state and additional roles intact.
      if (!linked && isConfiguredAdmin && currentUser.role !== "admin") {
        updates.role = "admin";
        updates.roles = [...new Set([
          ...(Array.isArray(currentUser.roles) ? currentUser.roles.filter((role: unknown): role is string => typeof role === "string") : []),
          ...(typeof currentUser.role === "string" ? [currentUser.role] : []),
          "admin",
        ])];
      }
      await userCollection.updateOne({ _id: currentUser._id }, { $set: updates });

      currentUser = await userCollection.findOne({ _id: currentUser._id });
    } else {
      if (!normalizedUser.username) return failure(403, "pi_username_permission_required", "Pi did not share a username for registration. Approve the username permission and retry.");
      // Never create a second account for a saved Pi username, and never use a
      // username to authorize access to a differently identified MongoDB record.
      const name = new RegExp("^@*" + normalizedUser.username.replace(/^@+/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i");
      const existing = await userCollection.findOne({ $or: [{ username: name }, { piUsername: name }] });
      if (existing) return failure(409, "signin_account_identity_conflict", "Pi authentication succeeded, but the account server could not match this identity to the saved account. No account was created or changed.");
      const referralAttribution = verifyReferralAttribution(req.body?.referralAttribution);
      const inviter = referralAttribution
        ? await userCollection.findOne({
          referralCode: referralAttribution.code,
          uid: { $ne: normalizedUser.uid },
          blocked: { $ne: true },
        })
        : null;
      stage = "account_write";
      const role = isConfiguredAdmin ? "admin" : "buyer";
      await userCollection.updateOne({ uid: normalizedUser.uid }, { $setOnInsert: {
        username: normalizedUser.username,
        welcomeMessagePending: true,
        piUsername: normalizedUser.username,
        uid: normalizedUser.uid,
        displayName: normalizedUser.username,
        country: "",
        contactPhone: "",
        role,
        roles: [role],
        blocked: false,
        verificationLevel: "basic",
        verificationStatus: "none",
        verificationRequested: false,
        settings: { theme: "light", language: "English", notifications: true },
        createdAt: new Date(),
        lastSeenAt: new Date(),
        ...verifiedPiIdentityFields({ uid: verifiedUser.uid!, wallet_address: verifiedUser.wallet_address }),
        accessToken: auth.accessToken,
        ...(inviter ? { invitedByUid: inviter.uid, invitedAt: new Date() } : {}),
      } }, { upsert: true });

      currentUser = await userCollection.findOne({ uid: normalizedUser.uid });
    }

    if (!currentUser) return failure(503, "signin_account_unavailable", "The account server could not load your saved profile. Please retry shortly.");
    currentUser.referralCode = await ensureReferralCode(userCollection, currentUser);
    stage = "session_create";
    await establishAuthSession(req, currentUser, req.body?.device || {});
    stage = "session_issue";
    const session = await issuePersistentSession(req, currentUser);
    await saveSession(req);
    setRefreshCookie(res, session.refreshToken, sessionCookieOptions);
    if (currentUser.welcomeMessagePending) {
      void deliverWelcomeMessage(req.app, currentUser).catch(() => console.error("Welcome delivery deferred; will retry"));
    }
    await createNotification(req.app, {
      userId: currentUser.uid, type: "security_login", title: "Successful Pi login",
      message: "Your SMAJ PI HUB account was signed in. Review your active devices if this was not you.",
      relatedId: "settings",
    });
    return res.status(200).json({ message: "User signed in", user: await toClientUserWithFrame(req.app.locals, currentUser), session, requestId });
  } catch (err) {
    if (err instanceof IdentityLinkError) return failure(err.status, err.code, err.message);
    return failure(503, stage.startsWith("session_") ? "signin_session_unavailable" : "signin_storage_unavailable", stage.startsWith("session_") ? "The account server verified Pi but could not save your login session. Please retry shortly." : "The account server could not read or save your account. Please retry shortly.");
  }
};

export default function mountUserEndpoints(router: Router) {
  mountSmajVerification(router);
  mountPiIdentityLinks(router);
  router.post("/refresh", async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const result = await refreshPersistentSession(req);
      if (!result) return res.status(401).json({ error: "session_revoked", message: "Please sign in again to establish a new session." });
      await saveSession(req);
      setRefreshCookie(res, result.session.refreshToken, sessionCookieOptions);
      return res.json({ user: await toClientUserWithFrame(req.app.locals, result.user), session: result.session });
    } catch (error) {
      return res.status(503).json({ error: "authentication_unavailable", message: "Session renewal is temporarily unavailable. Please retry." });
    }
  });

  router.post("/presence", async (req, res) => {
    const user = await resolveCurrentUser(req);
    if (!user) return res.status(401).json({ message: "Sign in to update presence." });
    const { sessionId, active } = req.body || {};
    if (req.body?.owner && req.body.owner !== user.uid) return res.status(401).json({ message: "Presence account changed." });
    if (typeof sessionId !== "string" || !/^[a-zA-Z0-9_-]{20,80}$/.test(sessionId) || typeof active !== "boolean") return res.status(400).json({ message: "Invalid presence update." });
    const sessions = (user as any).presenceSessions || {};
    const currentSessions = Object.values(sessions).filter((entry: any) => new Date(entry?.expiresAt || 0).getTime() > Date.now());
    if (active && !sessions[sessionId] && currentSessions.length >= 32) return res.status(429).json({ message: "Too many active sessions." });
    await req.app.locals.userCollection.updateOne({ uid: user.uid }, presenceUpdate(user, sessionId, active));
    return res.status(200).json({ updated: true });
  });
  router.post("/dev-signin", async (req: Request, res: Response) => {
    if (!env.dev_auth || env.is_production) {
      return res.status(404).json({ error: "not_found", message: "Development sign-in is disabled" });
    }

    const uid = "local-dev-user";
    const userCollection = req.app.locals.userCollection;
    await userCollection.updateOne(
      { uid },
      {
        $setOnInsert: {
          _id: new ObjectId(),
          username: "localdev",
          piUsername: "localdev",
          uid,
          displayName: "Local Dev Seller",
          country: "Local",
          contactPhone: "@localdev",
          role: "seller",
          roles: ["seller"],
          sellerActive: true,
          blocked: false,
          verificationLevel: "basic",
          verificationStatus: "none",
          verificationRequested: false,
          settings: { theme: "light", language: "English", notifications: true },
          createdAt: new Date(),
          accessToken: "dev-token",
        },
      },
      { upsert: true },
    );
    const currentUser = await userCollection.findOne({ uid });
    await establishAuthSession(req, currentUser, req.body?.device || {});
    // The client shows one login confirmation; do not duplicate it with push/inbox alerts.
    const session = await issuePersistentSession(req, currentUser);
    await saveSession(req);
    setRefreshCookie(res, session.refreshToken, sessionCookieOptions);
    return res.status(200).json({ message: "Development user signed in", user: await toClientUserWithFrame(req.app.locals, currentUser), session });
  });

  // POST /user/signin
  router.post("/signin", handleSignIn);

  // GET /user (session check)
  router.get("/", async (req: Request, res: Response) => {
    let currentUser = await resolveCurrentUser(req);
    if (currentUser && currentUser.role !== "admin" && isConfiguredAdminUser(currentUser)) {
      await req.app.locals.userCollection.updateOne(
        { uid: currentUser.uid },
        { $set: { role: "admin", roles: [...new Set([
          ...(Array.isArray(currentUser.roles) ? currentUser.roles.filter((role: unknown): role is string => typeof role === "string") : []),
          ...(typeof currentUser.role === "string" ? [currentUser.role] : []),
          "admin",
        ])], updatedAt: new Date() } },
      );
      currentUser = await req.app.locals.userCollection.findOne({ uid: currentUser.uid });
      if (currentUser) await refreshExistingAuthSession(req, currentUser);
    }
    if (!currentUser && (req.get("authorization") || req.get("x-smaj-access-token") || "").includes("hub_access.")) {
      return res.status(401).json({ error: "session_expired" });
    }
    let session;
    if (currentUser) {
      const key = currentDeviceSessionKey(req);
      const record = key && await req.app.locals.deviceSessionCollection?.findOne({ sessionKey: key, userId: currentUser.uid });
      if (!record || !record.refreshTokenHash) {
        req.session.user = minimalSessionUser(currentUser);
        session = await issuePersistentSession(req, currentUser);
        await saveSession(req);
        setRefreshCookie(res, session.refreshToken, sessionCookieOptions);
      }
    }
    return res.status(200).json({ user: await toClientUserWithFrame(req.app.locals, currentUser), ...(session ? { session } : {}) });
  });

  router.put("/profile", async (req: Request, res: Response) => {
    const currentUser = await resolveCurrentUser(req);
    const userCollection = req.app.locals.userCollection;

    if (!currentUser) {
      return res.status(200).json({ user: null, message: "Profile saved locally" });
    }

    const displayName = String(req.body?.displayName || currentUser.displayName || currentUser.username || "Pi User").trim();
    const country = String(req.body?.country || "").trim();
    const contactPhone = String(req.body?.contactPhone || "").trim();
    const avatarInput = String(req.body?.avatar || currentUser.avatar || "");
    const coverImageInput = String(req.body?.coverImage || currentUser.coverImage || "");
    const bio = String(req.body?.bio || currentUser.bio || "").trim();
    const language = String(req.body?.language || currentUser.language || currentUser.settings?.language || "English").trim();
    const sellerActive = typeof req.body?.sellerActive === "boolean" ? req.body.sellerActive : Boolean(currentUser.sellerActive || currentUser.role === "seller");
    const requestedRole = req.body?.role;
    const role = currentUser.role === "admin" ? "admin" : sellerActive || requestedRole === "seller" ? "seller" : "buyer";

    if (displayName.length > 80 || country.length > 80 || contactPhone.length > 40 || bio.length > 500 || language.length > 40 || avatarInput.length > 6_500_000 || coverImageInput.length > 6_500_000 || !["buyer", "seller", "admin"].includes(role)) {
      return res.status(400).json({ error: "bad_request", message: "Profile image or text is too large." });
    }

    let avatar = "";
    let coverImage = "";
    try {
      avatar = await resolveImageValue(avatarInput, "avatar", "avatar");
      coverImage = await resolveImageValue(coverImageInput, "profile-banner", "cover-image");
    } catch (err: any) {
      if (err?.statusCode === 413) return res.status(413).json({ error: "payload_too_large", message: err.message });
      if (err?.statusCode === 400 || err?.statusCode === 503) return res.status(err.statusCode).json({ error: "image_upload_failed", message: err.message });
      console.error("Profile image upload failed:", err);
      return res.status(500).json({ error: "image_upload_failed", message: "Profile image upload failed." });
    }

    const nextVerificationLevel = !sellerActive && ["seller_verified", "trusted_seller"].includes(normalizeVerificationLevel(currentUser)) ? "pi_verified" : normalizeVerificationLevel(currentUser);

    const roles = new Set((Array.isArray(currentUser.roles) ? currentUser.roles : []).filter((entry: unknown): entry is string => typeof entry === "string"));
    if (currentUser.role) roles.add(currentUser.role);
    if (role === "admin") roles.add("admin");
    if (sellerActive || role === "seller") roles.add("seller");
    else roles.delete("seller");
    roles.add(role);
    const profileUpdates = { displayName, country, contactPhone, avatar, coverImage, bio, language, sellerActive, role, roles: [...roles], verificationLevel: nextVerificationLevel };
    assertNoBase64Images(profileUpdates, "user");
    await Promise.all([
      userCollection.updateOne(
        { uid: currentUser.uid },
        { $set: { ...profileUpdates, "streamProfile.avatarUrl": avatar } },
      ),
      synchronizeAvatarSnapshots(req, currentUser, avatar),
    ]);

    const updatedUser = await userCollection.findOne({ uid: currentUser.uid });
    await refreshExistingAuthSession(req, updatedUser);
    return res.status(200).json({ user: await toClientUserWithFrame(req.app.locals, updatedUser) });
  });

  router.get("/stats", async (req: Request, res: Response) => {
    const currentUser = await resolveCurrentUser(req);
    if (!currentUser) return res.status(200).json({ stats: { totalProducts: 0, approvedListings: 0, successfulOrders: 0, completedSales: 0 } });
    const [totalProducts, approvedListings, successfulOrders, completedSales] = await Promise.all([
      req.app.locals.productCollection.countDocuments({ sellerId: currentUser.uid }),
      req.app.locals.productCollection.countDocuments({ sellerId: currentUser.uid, active: true, hidden: { $ne: true }, approved: true, reviewStatus: "approved" }),
      req.app.locals.marketplaceOrderCollection.countDocuments({ $or: [{ sellerId: currentUser.uid }, { buyerId: currentUser.uid }], status: "completed" }),
      req.app.locals.marketplaceOrderCollection.countDocuments({ sellerId: currentUser.uid, status: "completed" }),
    ]);
    return res.status(200).json({ stats: { totalProducts, approvedListings, successfulOrders, completedSales } });
  });

  router.get("/search", async (req: Request, res: Response) => {
    const rawQuery = String(req.query.q || "").trim().slice(0, 80);
    const query = rawQuery.replace(/^@+/, "").trim();
    if (!query) return res.status(200).json({ users: [] });
    const limit = Math.max(1, Math.min(50, Number.parseInt(String(req.query.limit || "12"), 10) || 12));
    const regex = { $regex: escapeRegex(query), $options: "i" };
    const [users, viewer] = await Promise.all([
      req.app.locals.userCollection
      .find({ blocked: { $ne: true }, publicProfile: { $ne: false }, "settings.publicProfile": { $ne: false }, $or: [{ displayName: regex }, { username: regex }, { piUsername: regex }, { country: regex }] })
      .project({ uid: 1, username: 1, piUsername: 1, displayName: 1, country: 1, avatar: 1, role: 1, roles: 1, sellerActive: 1, openToWork: 1, activeAvatarFrame: 1, allowContact: 1, settings: 1, verificationLevel: 1, verificationStatus: 1 })
      .limit(Math.min(100, limit * 2))
      .toArray(),
      resolveCurrentUser(req),
    ]);
    const visibleUsers = users.filter((user: any) => user.settings?.publicProfile !== false);
    const followedIds = new Set(viewer && visibleUsers.length
      ? (await req.app.locals.communityFollowCollection.find({ followerId: viewer.uid, followingId: { $in: visibleUsers.map((user: any) => user.uid) } }).toArray()).map((item: any) => item.followingId)
      : []);
    const resultUsers = visibleUsers.slice(0, limit);
    const eligibleFramesByUser = await getEligibleAvatarFramesForUsers(req.app.locals, resultUsers);
    const results = resultUsers.map((user: any) => {
      const eligibleFrames = eligibleFramesByUser.get(String(user.uid)) || [];
      return {
        uid: user.uid,
        username: user.username,
        piUsername: user.piUsername,
        displayName: user.displayName || user.username || user.piUsername || "Pi user",
        country: user.country || "",
        avatar: user.avatar || "",
        role: user.role || "buyer",
        sellerActive: Boolean(user.sellerActive || user.role === "seller"),
        activeAvatarFrame: resolveAvatarFrame(user, eligibleFrames),
        allowContact: user.allowContact !== false && user.settings?.allowContact !== false,
        following: followedIds.has(user.uid),
        verificationLevel: publicVerificationLevel(user),
        verificationStatus: verificationStatus(user),
      };
    });
    return res.status(200).json({ users: results });
  });

  router.get("/contacts", async (req: Request, res: Response) => {
    const viewer = await resolveCurrentUser(req);
    if (!viewer) return res.status(401).json({ error: "unauthorized" });
    const rawQuery = String(req.query.q || "").trim().slice(0, 80);
    const query = rawQuery.replace(/^@+/, "").trim();
    const limit = Math.max(1, Math.min(50, Number.parseInt(String(req.query.limit || "30"), 10) || 30));
    const filter: Record<string, any> = {
      uid: { $ne: viewer.uid },
      blocked: { $ne: true },
      publicProfile: { $ne: false },
      "settings.publicProfile": { $ne: false },
    };
    if (query) {
      const regex = { $regex: escapeRegex(query), $options: "i" };
      filter.$or = [{ displayName: regex }, { username: regex }, { piUsername: regex }, { country: regex }];
    }
    const users = await req.app.locals.userCollection
      .find(filter)
      .project({ uid: 1, username: 1, piUsername: 1, displayName: 1, country: 1, avatar: 1, role: 1, sellerActive: 1, activeAvatarFrame: 1, allowContact: 1, settings: 1, verificationLevel: 1, verificationStatus: 1 })
      .sort({ displayName: 1, username: 1 })
      .limit(Math.min(100, limit * 2))
      .toArray();
    const visibleUsers = users.filter((user: any) => user.settings?.publicProfile !== false).slice(0, limit);
    const eligibleFramesByUser = await getEligibleAvatarFramesForUsers(req.app.locals, visibleUsers);
    const results = visibleUsers.map((user: any) => {
      const eligibleFrames = eligibleFramesByUser.get(String(user.uid)) || [];
      return {
        uid: user.uid,
        username: user.username,
        piUsername: user.piUsername,
        displayName: user.displayName || user.username || user.piUsername || "Pi user",
        country: user.country || "",
        avatar: user.avatar || "",
        role: user.role || "buyer",
        sellerActive: Boolean(user.sellerActive || user.role === "seller"),
        activeAvatarFrame: resolveAvatarFrame(user, eligibleFrames),
        allowContact: user.allowContact !== false && user.settings?.allowContact !== false,
        verificationLevel: publicVerificationLevel(user),
        verificationStatus: verificationStatus(user),
      };
    });
    return res.status(200).json({ users: results });
  });

  router.get("/social-settings", async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    const user = await resolveCurrentUser(req);
    if (!user) return res.status(401).json({ error: "unauthorized" });
    const eligibleFrames = await getEligibleAvatarFrames(req.app.locals, user);
    return res.json({
      settings: {
        publicProfile: user.publicProfile !== false && user.settings?.publicProfile !== false,
        allowContact: user.allowContact !== false && user.settings?.allowContact !== false,
        openToWork: user.openToWork === true,
        eligibleFrames,
        activeAvatarFrame: resolveAvatarFrame(user, eligibleFrames),
      },
    });
  });

  router.put("/social-settings", async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    const user = await resolveCurrentUser(req);
    if (!user) return res.status(401).json({ error: "unauthorized" });
    const { publicProfile, allowContact, openToWork, activeAvatarFrame } = req.body || {};
    if (typeof publicProfile !== "boolean" || typeof allowContact !== "boolean" || typeof openToWork !== "boolean"
      || (activeAvatarFrame !== null && !avatarFrameIds.includes(activeAvatarFrame))) {
      return res.status(400).json({ error: "invalid_social_settings", message: "Choose valid profile privacy and avatar frame settings." });
    }
    const eligibleFrames = await getEligibleAvatarFrames(req.app.locals, { ...user, openToWork });
    if (activeAvatarFrame && !eligibleFrames.includes(activeAvatarFrame)) {
      return res.status(403).json({ error: "frame_not_eligible", message: "That avatar frame is not currently available for your account." });
    }
    const userCollection = req.app.locals.userCollection;
    const settingsAreObject = user.settings && Object.prototype.toString.call(user.settings) === "[object Object]";
    const socialFields = { publicProfile, allowContact, openToWork, activeAvatarFrame, socialSettingsUpdatedAt: new Date() };
    const saved = settingsAreObject
      ? await userCollection.updateOne({ uid: user.uid }, {
        $set: { ...socialFields, "settings.publicProfile": publicProfile, "settings.allowContact": allowContact },
      })
      : await userCollection.updateOne({ uid: user.uid, settings: user.settings ?? null }, {
        $set: {
          ...socialFields,
          settings: { theme: "light", notifications: true, publicProfile, allowContact },
        },
      });
    if (!saved.matchedCount) return res.status(409).json({ error: "profile_changed", message: "Your profile changed while saving. Reload and retry." });
    const updatedUser = await req.app.locals.userCollection.findOne({ uid: user.uid });
    if (!updatedUser) return res.status(503).json({ error: "profile_unavailable", message: "Your profile could not be reloaded." });
    await refreshExistingAuthSession(req, updatedUser);
    return res.json({
      settings: { publicProfile, allowContact, openToWork, eligibleFrames, activeAvatarFrame },
      user: toClientUser(updatedUser, resolveAvatarFrame(updatedUser, eligibleFrames)),
    });
  });

  router.get("/recent-searches", async (req: Request, res: Response) => {
    const currentUser = await resolveCurrentUser(req);
    return res.status(200).json({ searches: Array.isArray(currentUser?.recentSearches) ? currentUser.recentSearches.slice(0, 10) : [] });
  });

  router.post("/recent-searches", async (req: Request, res: Response) => {
    const currentUser = await resolveCurrentUser(req);
    const query = String(req.body?.query || "").trim().slice(0, 80);
    if (!query) return res.status(400).json({ error: "bad_request", message: "Search query is required" });
    if (!currentUser) return res.status(200).json({ searches: [query] });
    const current = Array.isArray(currentUser.recentSearches) ? currentUser.recentSearches : [];
    const searches = [query, ...current.filter((item: string) => item.toLowerCase() !== query.toLowerCase())].slice(0, 10);
    await req.app.locals.userCollection.updateOne({ uid: currentUser.uid }, { $set: { recentSearches: searches } });
    const updatedUser = await req.app.locals.userCollection.findOne({ uid: currentUser.uid });
    await refreshExistingAuthSession(req, updatedUser);
    return res.status(200).json({ searches });
  });

  router.delete("/recent-searches", async (req: Request, res: Response) => {
    const currentUser = await resolveCurrentUser(req);
    if (currentUser) {
      await req.app.locals.userCollection.updateOne({ uid: currentUser.uid }, { $set: { recentSearches: [] } });
      const updatedUser = await req.app.locals.userCollection.findOne({ uid: currentUser.uid });
      await refreshExistingAuthSession(req, updatedUser);
    }
    return res.status(200).json({ searches: [] });
  });

  router.post("/verification-request", async (req: Request, res: Response) => {
    const currentUser = await resolveCurrentUser(req);
    if (!currentUser) return res.status(200).json({ user: null, message: "Verification request saved locally" });
    const requestedLevel = ["pi_verified", "seller_verified", "trusted_seller"].includes(req.body?.level) ? req.body.level : "pi_verified";
    const profileComplete = hasCompletePiProfile(currentUser);
    const [approvedListings, completedSales] = await Promise.all([
      req.app.locals.productCollection.countDocuments({ sellerId: currentUser.uid, active: true, hidden: { $ne: true }, approved: true, reviewStatus: "approved" }),
      req.app.locals.marketplaceOrderCollection.countDocuments({ sellerId: currentUser.uid, status: "completed" }),
    ]);
    if (requestedLevel === "pi_verified" && !profileComplete) {
      return res.status(400).json({ error: "profile_incomplete", message: "Complete your profile before requesting Real Pi User verification." });
    }
    if (requestedLevel === "seller_verified" && (!(currentUser.sellerActive || currentUser.role === "seller") || approvedListings < 10)) {
      return res.status(400).json({ error: "seller_locked", message: "Seller verification unlocks after seller tools are active and 10 approved listings are completed." });
    }
    if (requestedLevel === "trusted_seller" && (approvedListings < 100 || completedSales < 20)) {
      return res.status(400).json({ error: "trusted_locked", message: "Trusted Seller unlocks after 100 approved listings and 20 completed sales." });
    }
    await req.app.locals.userCollection.updateOne(
      { uid: currentUser.uid },
      { $set: { verificationRequested: true, verificationStatus: "pending", verificationRequestType: requestedLevel, verificationRequestedAt: new Date() } },
    );
    await createNotification(req.app, {
      userId: currentUser.uid,
      type: "verification_requested",
      title: "Verification request sent",
      message: requestedLevel === "trusted_seller" ? "Team will review your trusted seller verification request." : requestedLevel === "seller_verified" ? "Team will review your seller verification request." : "Team will review your SMAJ identity verification request.",
      relatedId: "settings",
    });
    const admins = await req.app.locals.userCollection.find({ role: "admin" }).project({ uid: 1 }).toArray();
    await Promise.all(admins.map((admin: any) => createNotification(req.app, {
      userId: admin.uid,
      type: "admin_verification_request",
      title: "New verification request",
      message: `${currentUser.displayName || currentUser.username} requested ${requestedLevel === "trusted_seller" ? "Trusted Seller" : requestedLevel === "seller_verified" ? "Seller Verified" : "SMAJ Verified"} status.`,
      relatedId: currentUser.uid,
    })));
    const updatedUser = await req.app.locals.userCollection.findOne({ uid: currentUser.uid });
    await refreshExistingAuthSession(req, updatedUser);
    return res.status(200).json({ user: await toClientUserWithFrame(req.app.locals, updatedUser), message: "Verification request submitted" });
  });

  router.get("/sessions", async (req: Request, res: Response) => {
    const currentUser = await resolveCurrentUser(req);
    if (!currentUser) return res.status(401).json({ error: "unauthorized" });
    // Always upsert the current device. The express session can outlive its
    // device_sessions record (for example after TTL cleanup or an older login),
    // so checking only for deviceSessionId can incorrectly return an empty list.
    await ensureDeviceSession(req, currentUser.uid);
    const currentKey = currentDeviceSessionKey(req);
    const sessions = await req.app.locals.deviceSessionCollection
      .find({ userId: currentUser.uid, active: true })
      .sort({ lastActiveAt: -1 })
      .limit(50)
      .toArray();
    return res.json({ sessions: sessions.map((item: any) => ({
      id: item.sessionKey,
      name: item.name,
      platform: item.platform,
      browser: item.browser,
      operatingSystem: item.operatingSystem,
      osVersion: item.osVersion,
      location: item.location,
      createdAt: item.createdAt,
      lastActiveAt: item.lastActiveAt,
      expiresAt: item.expiresAt,
      notificationsEnabled: Boolean(item.notificationsEnabled),
      current: item.sessionKey === currentKey,
    })) });
  });

  router.delete("/sessions/:sessionKey", async (req: Request, res: Response) => {
    const currentUser = await resolveCurrentUser(req);
    if (!currentUser) return res.status(401).json({ error: "unauthorized" });
    const sessionKey = String(req.params.sessionKey || "");
    if (!/^[a-f0-9]{64}$/.test(sessionKey)) return res.status(400).json({ error: "invalid_session" });
    if (sessionKey === currentDeviceSessionKey(req)) return res.status(400).json({ error: "current_session", message: "Use Logout to remove this device." });
    const result = await req.app.locals.deviceSessionCollection.updateOne(
      { sessionKey, userId: currentUser.uid, active: true },
      { $set: { active: false, revokedAt: new Date() } },
    );
    await req.app.locals.userCollection.updateOne({ _id: currentUser._id }, { $set: { accessTokenRevokedAt: new Date() }, $unset: { accessToken: "" } });
    await req.app.locals.nativePushTokenCollection?.deleteOne({ sessionKey, userId: currentUser.uid });
    return res.json({ removed: result.matchedCount > 0 });
  });

  router.post("/sessions/revoke-others", async (req: Request, res: Response) => {
    const currentUser = await resolveCurrentUser(req);
    if (!currentUser) return res.status(401).json({ error: "unauthorized" });
    const currentKey = currentDeviceSessionKey(req);
    await req.app.locals.deviceSessionCollection.updateMany(
      { userId: currentUser.uid, sessionKey: { $ne: currentKey }, active: true },
      { $set: { active: false, revokedAt: new Date() } },
    );
    await req.app.locals.userCollection.updateOne({ _id: currentUser._id }, { $set: { accessTokenRevokedAt: new Date() }, $unset: { accessToken: "" } });
    await req.app.locals.nativePushTokenCollection?.deleteMany?.({ userId: currentUser.uid, sessionKey: { $ne: currentKey } });
    return res.json({ removed: true });
  });
  router.put("/language", handleLanguagePreference);
  router.put("/settings", async (req: Request, res: Response) => {
    const currentUser = await resolveCurrentUser(req);
    if (!currentUser) {
      return res.status(200).json({ user: null, message: "Settings saved locally" });
    }

    const theme = req.body?.theme;
    const language = String(req.body?.language || "").trim();
    const notifications = req.body?.notifications;
    if (!["dark", "light"].includes(theme) || !language || language.length > 40 || typeof notifications !== "boolean") {
      return res.status(400).json({ error: "bad_request", message: "Invalid settings" });
    }

    const settings = { theme, language, notifications };
    await req.app.locals.userCollection.updateOne({ uid: currentUser.uid }, { $set: { settings } });
    const updatedUser = await req.app.locals.userCollection.findOne({ uid: currentUser.uid });
    await refreshExistingAuthSession(req, updatedUser);
    return res.status(200).json({ user: await toClientUserWithFrame(req.app.locals, updatedUser) });
  });

  // GET|POST /user/signout
  router.get("/signout", (_, res) => res.status(405).json({ message: "Use POST to sign out" }));
  router.post("/signout", destroySession);
}
