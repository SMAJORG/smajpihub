const assert = require("node:assert/strict");
const { after, test } = require("node:test");
const express = require("express");
const session = require("express-session");
const cookieParser = require("cookie-parser");
const { ObjectId } = require("mongodb");
const { createMemoryCollections } = require("../build/services/memoryDatabase");
const { publishDueCommunityPosts } = require("../build/services/communityScheduler");
const mountAdminEndpoints = require("../build/handlers/admin").default;
const mountCommunityEndpoints = require("../build/handlers/community").default;
const mountUserEndpoints = require("../build/handlers/users").default;
const { getEligibleAvatarFrames, resolveAvatarFrame } = require("../build/services/avatarFrames");

const app = express();
app.set("trust proxy", 1);
const locals = createMemoryCollections();
app.locals = { ...app.locals, ...locals };
const accounts = new Map();
let server;
let baseUrl;

app.use(express.json());
app.use(cookieParser());
app.use(session({ secret: "community-test-session", resave: false, saveUninitialized: true }));
app.use((req, _res, next) => {
  const account = accounts.get(req.get("x-test-user"));
  if (account) req.session.user = { userId: String(account._id), uid: account.uid, role: account.role };
  next();
});
const communityRouter = express.Router();
const adminRouter = express.Router();
const userRouter = express.Router();
mountCommunityEndpoints(communityRouter);
mountAdminEndpoints(adminRouter);
mountUserEndpoints(userRouter);
app.use("/community", communityRouter);
app.use("/admin", adminRouter);
app.use("/user", userRouter);
app.use((error, _req, res, _next) => res.status(500).json({ error: error.message }));

const makeAccount = async (uid, values = {}) => {
  const account = {
    uid,
    username: uid,
    piUsername: uid,
    displayName: `User ${uid}`,
    avatar: "",
    role: "buyer",
    blocked: false,
    publicProfile: true,
    allowContact: true,
    settings: { theme: "light", publicProfile: true, allowContact: true },
    createdAt: new Date(),
    ...values,
  };
  const result = await locals.userCollection.insertOne(account);
  account._id = result.insertedId;
  accounts.set(uid, account);
  return account;
};

const request = async (method, path, uid, body, cookie, forwardedProto) => {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(uid ? { "x-test-user": uid } : {}),
      ...(cookie ? { cookie } : {}),
      ...(forwardedProto ? { "x-forwarded-proto": forwardedProto } : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { response, data: await response.json() };
};

test("community profiles, privacy, eligibility, engagement, and moderation", async () => {
  const author = await makeAccount("author", { email: "private@example.invalid", contactPhone: "+000000000", piAccessToken: "must-not-leak" });
  const viewer = await makeAccount("viewer");
  const otherViewer = await makeAccount("other-viewer");
  const thirdViewer = await makeAccount("third-viewer");
  const privateUser = await makeAccount("private-user", { publicProfile: false, settings: { theme: "light", publicProfile: false, allowContact: true } });
  const seller = await makeAccount("seller", { role: "seller", sellerActive: true });
  const ambassador = await makeAccount("ambassador");
  const employer = await makeAccount("employer");
  const admin = await makeAccount("admin", { role: "admin" });
  const multiRoleSeller = await makeAccount("multi-role-seller", {
    role: "admin", roles: ["admin", "seller", "moderator"], sellerActive: true,
  });

  const listing = await locals.productCollection.insertOne({
    sellerId: seller.uid, title: "Approved item", active: true, hidden: false, approved: true, reviewStatus: "approved",
  });
  await locals.productCollection.insertOne({
    sellerId: multiRoleSeller.uid, title: "Approved role listing", active: true, hidden: false, approved: true, reviewStatus: "approved",
  });
  await locals.ambassadorCollection.insertOne({ userId: ambassador.uid, status: "approved" });
  await locals.jobCompanyCollection.insertOne({
    ownerId: employer.uid, verified: true, moderationStatus: "approved", verificationStatus: "verified",
  });

  server = app.listen(0);
  await new Promise(resolve => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  let result = await request("GET", `/community/profiles/${author.uid}`, viewer.uid);
  assert.equal(result.response.status, 200);
  assert.equal(result.data.profile.uid, author.uid);
  result = await request("GET", `/community/profiles/${privateUser.uid}`, viewer.uid);
  assert.equal(result.response.status, 404);
  result = await request("GET", `/community/profiles/${privateUser.uid}`, privateUser.uid);
  assert.equal(result.response.status, 200);

  result = await request("POST", `/community/follow/${viewer.uid}`, viewer.uid);
  assert.equal(result.response.status, 400);
  result = await request("POST", `/community/follow/${author.uid}`, viewer.uid);
  assert.equal(result.response.status, 201);
  assert.equal(result.data.following, true);
  result = await request("GET", `/community/profiles/${author.uid}/followers`, viewer.uid);
  assert.equal(result.response.status, 200);
  assert.equal(result.data.total, 1);
  assert.equal(result.data.users[0].uid, viewer.uid);
  result = await request("GET", `/community/profiles/${viewer.uid}/following`, viewer.uid);
  assert.equal(result.response.status, 200);
  assert.equal(result.data.users[0].uid, author.uid);
  assert.equal(result.data.users[0].following, true);
  result = await request("GET", `/community/profiles/${privateUser.uid}/followers`, viewer.uid);
  assert.equal(result.response.status, 404);

  result = await request("GET", "/user/search?q=User", viewer.uid);
  assert.equal(result.response.status, 200);
  assert.ok(result.data.users.some(user => user.uid === author.uid));
  assert.ok(!result.data.users.some(user => user.uid === privateUser.uid));

  result = await request("PUT", "/user/social-settings", seller.uid, {
    publicProfile: true, allowContact: true, openToWork: true, activeAvatarFrame: "seller",
  });
  assert.equal(result.response.status, 200);
  assert.deepEqual(result.data.settings.eligibleFrames.sort(), ["open_to_work", "seller"]);
  assert.equal(result.data.settings.activeAvatarFrame, "seller");
  assert.equal((await locals.userCollection.findOne({ uid: seller.uid })).activeAvatarFrame, "seller");
  result = await request("PUT", "/user/social-settings", seller.uid, {
    publicProfile: true, allowContact: true, openToWork: false, activeAvatarFrame: "hiring",
  });
  assert.equal(result.response.status, 403, "the server rejects a frame the account has not unlocked");
  result = await request("PUT", "/user/social-settings", seller.uid, {
    publicProfile: true, allowContact: true, openToWork: true, activeAvatarFrame: "open_to_work",
  });
  assert.equal(result.response.status, 200);
  assert.equal((await locals.userCollection.findOne({ uid: seller.uid })).activeAvatarFrame, "open_to_work");
  result = await request("PUT", "/user/social-settings", seller.uid, {
    publicProfile: true, allowContact: true, openToWork: true, activeAvatarFrame: null,
  });
  assert.equal(result.response.status, 200);
  assert.equal((await locals.userCollection.findOne({ uid: seller.uid })).activeAvatarFrame, null);

  assert.deepEqual(await getEligibleAvatarFrames(locals, multiRoleSeller), ["seller"]);
  result = await request("PUT", "/user/profile", multiRoleSeller.uid, {
    displayName: "Multi-role seller", role: "admin", sellerActive: true,
    country: "NG", contactPhone: "", avatar: "", coverImage: "", bio: "", language: "English",
  });
  assert.equal(result.response.status, 200);
  const savedMultiRoleSeller = await locals.userCollection.findOne({ uid: multiRoleSeller.uid });
  assert.deepEqual(savedMultiRoleSeller.roles, ["admin", "seller", "moderator"]);
  result = await request("PUT", "/user/social-settings", multiRoleSeller.uid, {
    publicProfile: true, allowContact: true, openToWork: false, activeAvatarFrame: "seller",
  });
  assert.equal(result.response.status, 200);
  assert.equal((await locals.userCollection.findOne({ uid: multiRoleSeller.uid })).activeAvatarFrame, "seller");
  await locals.productCollection.deleteOne({ _id: listing.insertedId });
  result = await request("GET", "/user/social-settings", seller.uid);
  assert.equal(result.data.settings.activeAvatarFrame, null);
  assert.ok(!result.data.settings.eligibleFrames.includes("seller"));
  result = await request("PUT", "/user/social-settings", seller.uid, {
    publicProfile: false, allowContact: false, openToWork: true, activeAvatarFrame: "open_to_work",
  });
  assert.equal(result.response.status, 200);
  assert.equal(result.data.settings.publicProfile, false);
  assert.equal(result.data.settings.allowContact, false);
  result = await request("GET", `/community/profiles/${seller.uid}`, viewer.uid);
  assert.equal(result.response.status, 404);
  result = await request("GET", `/community/profiles/${seller.uid}`, seller.uid);
  assert.equal(result.response.status, 200);

  assert.deepEqual(await getEligibleAvatarFrames(locals, ambassador), ["ambassador"]);
  assert.deepEqual(await getEligibleAvatarFrames(locals, employer), ["hiring"]);
  assert.equal((await getEligibleAvatarFrames(locals, multiRoleSeller)).includes("seller"), true);
  assert.equal(resolveAvatarFrame({ activeAvatarFrame: "hiring" }, ["hiring"]), "hiring");
  assert.equal(resolveAvatarFrame({ activeAvatarFrame: "seller" }, []), null);

  const privatePost = await request("POST", "/community/posts", privateUser.uid, { content: "Private post", media: [] });
  assert.equal(privatePost.response.status, 201);
  result = await request("GET", `/community/posts/${privatePost.data.post._id}/public`);
  assert.equal(result.response.status, 404, "private-audience posts must never be exposed publicly");
  result = await request("GET", `/community/feed?authorId=${privateUser.uid}`, privateUser.uid);
  assert.equal(result.data.posts.length, 1);
  result = await request("GET", `/community/feed?authorId=${privateUser.uid}`, viewer.uid);
  assert.equal(result.response.status, 404);
  result = await request("DELETE", `/community/posts/${privatePost.data.post._id}`, privateUser.uid);
  assert.equal(result.response.status, 200);
  result = await request("GET", `/community/posts/${privatePost.data.post._id}/public`);
  assert.equal(result.response.status, 404, "deleted posts must never be exposed publicly");

  const created = await request("POST", "/community/posts", author.uid, { content: "A public community post", media: [] });
  assert.equal(created.response.status, 201);
  const postId = created.data.post._id;
  result = await request("GET", `/community/posts/${postId}/public`);
  assert.equal(result.response.status, 200, "published everyone posts are readable without a session");
  assert.equal(result.data.post._id, postId);
  assert.equal(result.data.post.content, "A public community post");
  assert.equal(result.data.post.author.uid, author.uid);
  assert.equal(result.data.post.audience, "everyone");
  assert.equal(result.response.headers.get("cache-control"), "no-store");
  assert.equal("email" in result.data.post.author, false, "private author email must not leak");
  assert.equal("contactPhone" in result.data.post.author, false, "private author phone must not leak");
  assert.equal("piAccessToken" in result.data.post.author, false, "credentials must not leak");
  result = await request("GET", "/community/posts/not-a-valid-id/public");
  assert.equal(result.response.status, 404);
  const retryAuthor = await makeAccount("retry-author");
  const retryInput = { content: "Retry-safe post", media: [], clientRequestId: "publish-attempt-1234" };
  const firstAttempt = await request("POST", "/community/posts", retryAuthor.uid, retryInput);
  const retryAttempt = await request("POST", "/community/posts", retryAuthor.uid, retryInput);
  assert.equal(firstAttempt.response.status, 201);
  assert.equal(retryAttempt.response.status, 200);
  assert.equal(retryAttempt.data.post._id, firstAttempt.data.post._id);
  result = await request("POST", "/community/posts", retryAuthor.uid, { ...retryInput, content: "Changed after retry" });
  assert.equal(result.response.status, 409);
  result = await request("POST", "/community/posts", author.uid, {
    content: "Invalid media",
    media: [{ type: "image", url: "https://res.cloudinary.com/example/video/upload/sample.mp4" }],
  });
  assert.equal(result.response.status, 400);
  const taggedPost = await request("POST", "/community/posts", author.uid, {
    content: "Tagged image",
    media: [{
      type: "image",
      url: "https://res.cloudinary.com/demo/image/upload/sample.jpg",
      width: 1200,
      height: 1500,
      altText: "A sample image",
      taggedPeople: [viewer.uid],
    }],
  });
  assert.equal(taggedPost.response.status, 201);
  assert.equal(taggedPost.data.post.media[0].altText, "A sample image");
  assert.deepEqual(taggedPost.data.post.media[0].taggedPeople, [viewer.uid]);
  result = await request("GET", `/community/feed?authorId=${author.uid}`, viewer.uid);
  const savedMediaPost = result.data.posts.find(post => post._id === taggedPost.data.post._id);
  assert.equal(savedMediaPost.media[0].url, taggedPost.data.post.media[0].url, "published attachments remain present in the feed response");
  assert.deepEqual(
    [savedMediaPost.media[0].width, savedMediaPost.media[0].height],
    [1200, 1500],
    "media dimensions remain available for layout reservation",
  );
  const captionAuthor = await makeAccount("caption-author");
  const captionsVtt = "WEBVTT\n\n00:00:00.000 --> 00:00:02.500\nA spoken caption.";
  result = await request("POST", "/community/posts", captionAuthor.uid, {
    content: "Captioned video",
    media: [{ type: "video", url: "https://res.cloudinary.com/demo/video/upload/sample.mp4", captionsVtt }],
  });
  assert.equal(result.response.status, 201);
  assert.equal(result.data.post.media[0].captionsVtt, captionsVtt);
  result = await request("POST", "/community/posts", captionAuthor.uid, {
    content: "Invalid captions",
    media: [{ type: "video", url: "https://res.cloudinary.com/demo/video/upload/sample.mp4", captionsVtt: "not a webvtt file" }],
  });
  assert.equal(result.response.status, 400);
  result = await request("POST", "/community/posts", author.uid, {
    content: "Invalid tag",
    media: [{
      type: "image",
      url: "https://res.cloudinary.com/demo/image/upload/sample.jpg",
      taggedPeople: ["not-a-public-user"],
    }],
  });
  assert.equal(result.response.status, 400);
  result = await request("POST", `/community/posts/${postId}/like`, viewer.uid);
  assert.deepEqual(result.data, { liked: true, likeCount: 1 });
  result = await request("POST", `/community/posts/${postId}/like`, viewer.uid);
  assert.deepEqual(result.data, { liked: false, likeCount: 0 });
  result = await request("POST", `/community/posts/${postId}/reaction`, viewer.uid, { reaction: "love" });
  assert.equal(result.data.myReaction, "love");
  assert.equal(result.data.reactionCounts.love, 1);
  assert.equal((await locals.communityLikeCollection.findOne({ postId, userId: viewer.uid })).reaction, "love");
  result = await request("GET", "/community/feed", viewer.uid);
  const refreshedReactionPost = result.data.posts.find(post => post._id === postId);
  assert.equal(refreshedReactionPost.myReaction, "love");
  assert.equal(refreshedReactionPost.reactionCounts.love, 1);
  result = await request("POST", `/community/posts/${postId}/reaction`, viewer.uid, { reaction: "support" });
  assert.equal(result.data.reactionCounts.love, 0);
  assert.equal(result.data.reactionCounts.support, 1);
  result = await request("POST", `/community/posts/${postId}/reaction`, viewer.uid, { reaction: null });
  assert.equal(result.data.likeCount, 0);
  result = await request("POST", `/community/posts/${postId}/comments`, viewer.uid, { content: "A comment" });
  assert.equal(result.response.status, 201);
  assert.equal(result.data.comment.content, "A comment");
  const parentCommentId = result.data.comment._id;
  result = await request("POST", `/community/posts/${postId}/comments`, author.uid, { content: "A reply", parentId: parentCommentId });
  assert.equal(result.response.status, 201);
  assert.equal(result.data.comment.parentId, parentCommentId);
  assert.equal((await locals.communityCommentCollection.find({ postId }).toArray()).length, 2);

  result = await request("POST", `/community/posts/${postId}/repost`, viewer.uid);
  assert.equal(result.response.status, 201);
  const repostId = result.data.post._id;
  result = await request("POST", `/community/posts/${postId}/repost`, viewer.uid);
  assert.equal(result.response.status, 409);

  result = await request("POST", `/community/posts/${postId}/report`, viewer.uid, { reason: "Spam" });
  assert.equal(result.response.status, 201);
  result = await request("POST", `/community/posts/${postId}/report`, viewer.uid, { reason: "Spam" });
  assert.equal(result.response.status, 409);
  await request("POST", `/community/posts/${postId}/report`, otherViewer.uid, { reason: "Spam" });
  await request("POST", `/community/posts/${postId}/report`, thirdViewer.uid, { reason: "Spam" });
  assert.equal((await locals.communityPostCollection.findOne({ _id: new ObjectId(postId) })).status, "hidden");
  result = await request("POST", `/community/posts/${postId}/like`, null);
  assert.equal(result.response.status, 404, "guest interactions cannot bypass post moderation");
  result = await request("GET", "/community/feed", viewer.uid);
  assert.ok(!result.data.posts.some(post => post._id === postId || post._id === repostId));
  result = await request("PATCH", `/admin/community/posts/${postId}/moderate`, admin.uid, { status: "published" });
  assert.equal(result.response.status, 200);
  result = await request("GET", "/community/feed", viewer.uid);
  assert.ok(result.data.posts.some(post => post._id === postId));
  const activePost = result.data.posts.find(post => post._id === postId);
  assert.equal(activePost.myReaction, null);
  assert.equal(activePost.reactionCounts.like, 0);
  assert.equal(activePost.socialActivity.kind, "reposted");
  assert.equal(activePost.socialActivity.displayName, viewer.displayName);

  const privacyAuthor = await makeAccount("privacy-author");
  const limitedPost = await request("POST", "/community/posts", privacyAuthor.uid, {
    content: "Followers-only post", audience: "followers", commentPolicy: "nobody", media: [],
  });
  assert.equal(limitedPost.response.status, 201);
  result = await request("GET", `/community/feed?authorId=${privacyAuthor.uid}`, viewer.uid);
  assert.equal(result.data.posts.length, 0);
  result = await request("POST", `/community/posts/${limitedPost.data.post._id}/comments`, viewer.uid, { content: "Not allowed" });
  assert.equal(result.response.status, 404, "non-followers cannot interact with a restricted post");
  result = await request("POST", `/community/follow/${privacyAuthor.uid}`, viewer.uid);
  assert.equal(result.response.status, 201);
  result = await request("GET", `/community/feed?authorId=${privacyAuthor.uid}`, viewer.uid);
  assert.equal(result.data.posts.length, 1);
  assert.equal(result.data.posts[0].canComment, false);
  result = await request("GET", `/community/posts/${limitedPost.data.post._id}/comments`, viewer.uid);
  assert.equal(result.response.status, 403);
  result = await request("POST", `/community/posts/${limitedPost.data.post._id}/repost`, viewer.uid);
  assert.equal(result.response.status, 403);
  result = await request("GET", `/community/feed?authorId=${privacyAuthor.uid}`, privacyAuthor.uid);
  assert.equal(result.data.posts.length, 1);

  const pollAuthor = await makeAccount("poll-author");
  const pollPost = await request("POST", "/community/posts", pollAuthor.uid, {
    postType: "poll", content: "Choose an option", poll: { question: "Which?", options: ["One", "Two"] },
  });
  assert.equal(pollPost.response.status, 201);
  result = await request("POST", `/community/posts/${pollPost.data.post._id}/poll/vote`, viewer.uid, { optionId: "option-1" });
  assert.equal(result.response.status, 200);
  assert.equal(result.data.options[0].votes, 1);
  result = await request("GET", `/community/feed?authorId=${pollAuthor.uid}`, viewer.uid);
  assert.equal(result.data.posts[0].myVote, "option-1");
  assert.equal(result.data.posts[0].poll.options[0].votes, 1);

  const jobsAuthor = await makeAccount("jobs-author");
  await locals.jobCollection.insertOne({
    slug: "community-job",
    title: "Community engineer",
    company: "SMAJ",
    location: "Remote",
    status: "active",
    moderationStatus: "approved",
    expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
  });
  result = await request("POST", "/community/posts", jobsAuthor.uid, { postType: "job", jobId: "community-job" });
  assert.equal(result.response.status, 201);
  assert.equal(result.data.post.job.id, "community-job");
  result = await request("POST", "/community/posts", jobsAuthor.uid, { postType: "job", jobId: "missing-job" });
  assert.equal(result.response.status, 400);

  const scheduler = await makeAccount("scheduler");
  result = await request("GET", "/community/posts/scheduled", scheduler.uid);
  assert.equal(result.response.status, 200);
  assert.deepEqual(result.data.posts, []);
  const publishAt = new Date(Date.now() + 120_000).toISOString();
  const scheduled = await request("POST", "/community/posts", scheduler.uid, {
    content: "Scheduled community post", media: [], publishAt,
  });
  assert.equal(scheduled.response.status, 201);
  assert.equal(scheduled.data.post.status, "scheduled");
  result = await request("GET", `/community/feed?authorId=${scheduler.uid}`, scheduler.uid);
  assert.equal(result.data.posts.length, 0);
  result = await request("GET", "/community/posts/scheduled", scheduler.uid);
  assert.equal(result.data.posts.length, 1);
  const updatedPublishAt = new Date(Date.now() + 240_000).toISOString();
  result = await request("PATCH", `/community/posts/${scheduled.data.post._id}/schedule`, scheduler.uid, {
    publishAt: updatedPublishAt,
    postType: "poll",
    content: "Scheduled poll edit",
    media: [],
    audience: "everyone",
    commentPolicy: "everyone",
    collaborators: [],
    brandPartnership: false,
    poll: { question: "Edit this poll?", options: ["Yes", "No"] },
  });
  assert.equal(result.response.status, 200);
  assert.equal(result.data.post.poll.question, "Edit this poll?");
  assert.equal(result.data.post.content, "Scheduled poll edit");
  assert.equal((await locals.communityPostCollection.findOne({ _id: new ObjectId(scheduled.data.post._id) })).postType, "poll");
  result = await request("PATCH", `/community/posts/${scheduled.data.post._id}/schedule`, scheduler.uid, { publishAt: updatedPublishAt });
  assert.equal(result.response.status, 200);
  assert.equal(new Date(result.data.post.publishAt).toISOString(), updatedPublishAt);
  result = await request("DELETE", `/community/posts/${scheduled.data.post._id}/schedule`, scheduler.uid);
  assert.equal(result.response.status, 200);
  assert.equal((await locals.communityPostCollection.findOne({ _id: new ObjectId(scheduled.data.post._id) })).status, "cancelled");

  const automatic = await request("POST", "/community/posts", scheduler.uid, {
    content: "Automatically published", media: [], publishAt: new Date(Date.now() + 120_000).toISOString(),
  });
  assert.equal(automatic.response.status, 201);
  assert.equal(await publishDueCommunityPosts(app, new Date(Date.now() + 180_000)), 1);
  assert.equal((await locals.communityPostCollection.findOne({ _id: new ObjectId(automatic.data.post._id) })).status, "published");

  const menuAuthor = await makeAccount("menu-author");
  const menuViewer = await makeAccount("menu-viewer");
  const menuPost = await request("POST", "/community/posts", menuAuthor.uid, {
    content: "Menu actions post",
    media: [{ type: "image", url: "https://res.cloudinary.com/demo/image/upload/menu.jpg" }],
  });
  const menuPostId = menuPost.data.post._id;
  const commentsClosedPost = await request("POST", "/community/posts", menuAuthor.uid, {
    content: "No guest comments", audience: "everyone", commentPolicy: "nobody", media: [],
  });
  let guestFeed = await request("GET", "/community/feed", null, undefined, undefined, "https");
  const guestSetCookie = guestFeed.response.headers.get("set-cookie") || "";
  const guestCookieValue = guestSetCookie.match(/smaj_community_guest=([^;,]+)/)?.[1];
  assert.ok(guestCookieValue, "anonymous feed access establishes a durable guest identity");
  const guestCookieAttributes = guestSetCookie.slice(guestSetCookie.indexOf("smaj_community_guest="));
  assert.match(guestCookieAttributes, /;\s*Path=\/(?:;|,)/i);
  assert.match(guestCookieAttributes, /;\s*HttpOnly(?:;|,)/i);
  assert.match(guestCookieAttributes, /;\s*Secure(?:;|,)/i);
  assert.match(guestCookieAttributes, /;\s*SameSite=None(?:;|,)/i);
  const guestCookie = `smaj_community_guest=${guestCookieValue}`;
  result = await request("POST", `/community/posts/${menuPostId}/like`, null, undefined, guestCookie);
  assert.deepEqual(result.data, { liked: true, likeCount: 1 });
  result = await request("POST", `/community/posts/${menuPostId}/like`, null, undefined, guestCookie);
  assert.deepEqual(result.data, { liked: false, likeCount: 0 });
  result = await request("POST", `/community/posts/${menuPostId}/reaction`, null, { reaction: "love" }, guestCookie);
  assert.equal(result.data.myReaction, "love");
  result = await request("POST", `/community/posts/${menuPostId}/comments`, null, { content: "Guest comment" }, guestCookie);
  assert.equal(result.response.status, 201);
  assert.equal(result.data.comment.author.displayName, "Guest");
  assert.equal(result.data.comment.authorId, "guest");
  result = await request("GET", `/community/posts/${menuPostId}/comments`, null, undefined, guestCookie);
  assert.equal(result.data.comments[0].author.displayName, "Guest");
  assert.equal(result.data.comments[0].authorId, "guest");
  result = await request("POST", `/community/posts/${menuPostId}/save`, null, { saved: true }, guestCookie);
  assert.equal(result.data.saved, true);
  result = await request("POST", `/community/posts/${menuPostId}/share`, null, undefined, guestCookie);
  assert.equal(result.data.shareCount, 1);
  guestFeed = await request("GET", "/community/feed", null, undefined, guestCookie);
  const guestPost = guestFeed.data.posts.find(post => post._id === menuPostId);
  assert.equal(guestPost.savedByMe, true);
  assert.equal(guestPost.myReaction, "love");
  assert.equal(guestPost.likeCount, 1);
  assert.equal(guestPost.commentCount, 1);
  const guestLike = await locals.communityLikeCollection.findOne({ postId: menuPostId });
  assert.match(guestLike.userId, /^guest:[a-f0-9]{64}$/);
  const guestComment = await locals.communityCommentCollection.findOne({ postId: menuPostId });
  assert.match(guestComment.authorId, /^guest:[a-f0-9]{64}$/);
  result = await request("POST", `/community/posts/${menuPostId}/comments/${guestComment._id}/report`, menuViewer.uid, { reason: "Spam or scam" });
  assert.equal(result.response.status, 201, "signed-in users can report a guest comment for review");
  result = await request("POST", `/community/posts/${menuPostId}/comments/${guestComment._id}/report`, menuViewer.uid, { reason: "Spam or scam" });
  assert.equal(result.response.status, 409, "duplicate comment reports are rejected");
  result = await request("GET", "/admin/reports", admin.uid);
  const guestCommentReport = result.data.reports.find(report => report.targetType === "community_comment" && report.targetId === String(guestComment._id));
  assert.equal(guestCommentReport.contentKind, "comment");
  assert.equal(guestCommentReport.contentStatus, "visible");
  result = await request("PATCH", `/admin/community/comments/${guestComment._id}/moderate`, menuViewer.uid, { status: "hidden" });
  assert.equal(result.response.status, 403, "comment moderation is restricted to administrators");
  result = await request("PATCH", `/admin/community/comments/${guestComment._id}/moderate`, admin.uid, { status: "hidden" });
  assert.equal(result.response.status, 200);
  assert.equal((await locals.communityCommentCollection.findOne({ _id: guestComment._id })).status, "hidden");
  assert.equal((await locals.communityPostCollection.findOne({ _id: new ObjectId(menuPostId) })).commentCount, 0,
    "hiding a guest comment updates the public comment count");
  result = await request("PATCH", `/admin/community/comments/${guestComment._id}/moderate`, admin.uid, { status: "visible" });
  assert.equal(result.response.status, 200);
  assert.equal((await locals.communityPostCollection.findOne({ _id: new ObjectId(menuPostId) })).commentCount, 1,
    "restoring a guest comment restores its public comment count");
  result = await request("PATCH", `/admin/community/comments/${guestComment._id}/moderate`, admin.uid, { status: "hidden" });
  assert.equal(result.response.status, 200);
  result = await request("PATCH", `/admin/community/comments/${guestComment._id}/moderate`, admin.uid, { status: "visible" });
  assert.equal(result.response.status, 200);
  assert.equal(await locals.notificationCollection.countDocuments({ userId: menuAuthor.uid }), 0,
    "anonymous reactions and comments do not generate identity-linked notifications");
  result = await request("POST", `/community/posts/${limitedPost.data.post._id}/like`, null, undefined, guestCookie);
  assert.equal(result.response.status, 404, "guests cannot engage with followers-only posts");
  result = await request("POST", `/community/posts/${limitedPost.data.post._id}/comments`, null, { content: "Private comment" }, guestCookie);
  assert.equal(result.response.status, 404);
  result = await request("POST", `/community/posts/${commentsClosedPost.data.post._id}/comments`, null, { content: "Disallowed comment" }, guestCookie);
  assert.equal(result.response.status, 403, "guest comments respect the post's comment policy");
  result = await request("GET", "/community/feed", menuViewer.uid, undefined, guestCookie);
  assert.equal(result.response.status, 200);
  assert.equal(await locals.communityPreferenceCollection.countDocuments({
    userId: menuViewer.uid, kind: "saved_post", targetId: menuPostId,
  }), 0, "read-only feed requests do not transfer guest state");
  result = await request("POST", "/community/guest/saves/transfer", menuViewer.uid, undefined, guestCookie);
  assert.equal(result.data.transferred, 1);
  assert.equal(await locals.communityPreferenceCollection.countDocuments({
    userId: menuViewer.uid, kind: "saved_post", targetId: menuPostId,
  }), 1, "guest saves transfer to the signed-in account");
  assert.equal(await locals.communityPreferenceCollection.countDocuments({
    userId: guestLike.userId, kind: "saved_post", targetId: menuPostId,
  }), 0, "transferred saves are removed from the guest identity");
  assert.equal(await locals.communityLikeCollection.countDocuments({ postId: menuPostId, userId: menuViewer.uid }), 0,
    "guest likes are not transferred to the signed-in account");
  result = await request("GET", "/community/feed", menuViewer.uid);
  const guestActivityPost = result.data.posts.find(post => post._id === menuPostId);
  assert.equal(guestActivityPost.savedByMe, true);
  assert.equal(guestActivityPost.likeCount, 1);
  assert.equal(guestActivityPost.commentCount, 1);
  result = await request("POST", `/community/posts/${menuPostId}/comments`, null, {
    content: "Guest reply", parentId: guestComment._id,
  }, guestCookie);
  assert.equal(result.response.status, 201);
  assert.equal(result.data.comment.parentId, String(guestComment._id), "guests can reply to public comments");
  assert.equal(result.data.comment.author.displayName, "Guest");
  const guestReply = result.data.comment;
  await request("POST", `/community/posts/${menuPostId}/comments`, null, { content: "Another guest comment" }, guestCookie);
  result = await request("POST", `/community/posts/${menuPostId}/comments`, null, { content: "Cookie-rotated comment" });
  assert.equal(result.response.status, 429, "guest comment limits also apply across cookies from the same IP");
  assert.equal(result.response.headers.get("retry-after"), "60");
  const guestCommentRateWindows = await locals.communityGuestRateLimitCollection.find({ action: "comment" }).toArray();
  assert.equal(guestCommentRateWindows.reduce((count, window) => count + window.count, 0), 6);
  assert.ok(guestCommentRateWindows.every(window => /^[a-f0-9]{64}$/.test(window.ipHash)));
  assert.ok(guestCommentRateWindows.every(window => window.expiresAt instanceof Date));
  result = await request("PATCH", `/admin/community/comments/${guestComment._id}/moderate`, admin.uid, { status: "hidden" });
  assert.equal(result.response.status, 200);
  assert.equal((await locals.communityCommentCollection.findOne({ _id: guestComment._id })).status, "hidden");
  assert.equal((await locals.communityCommentCollection.findOne({ _id: new ObjectId(guestReply._id) })).status, "hidden");
  result = await request("GET", `/community/posts/${menuPostId}/comments`, null, undefined, guestCookie);
  assert.ok(!result.data.comments.some(comment => comment._id === String(guestComment._id)),
    "moderated guest comments are omitted from public comment reads");
  assert.equal((await locals.communityPostCollection.findOne({ _id: new ObjectId(menuPostId) })).commentCount, 1,
    "hiding a guest comment also hides its replies and adjusts the count");
  result = await request("PATCH", `/admin/community/comments/${guestComment._id}/moderate`, admin.uid, { status: "visible" });
  assert.equal(result.response.status, 200);
  result = await request("GET", `/community/posts/${menuPostId}/comments`, null, undefined, guestCookie);
  assert.equal(result.data.comments.length, 3, "restoring a guest comment also restores its moderated replies");
  assert.equal((await locals.communityPostCollection.findOne({ _id: new ObjectId(menuPostId) })).commentCount, 3);
  result = await request("POST", `/community/follow/${menuAuthor.uid}`, menuViewer.uid, { following: true });
  assert.equal(result.data.following, true);
  result = await request("POST", `/community/follow/${menuAuthor.uid}`, menuViewer.uid, { following: false });
  assert.equal(result.data.following, false);
  result = await request("POST", `/community/posts/${menuPostId}/save`, menuViewer.uid, { saved: true });
  assert.equal(result.response.status, 200);
  assert.equal(result.data.saved, true);
  result = await request("GET", "/community/feed", menuViewer.uid);
  assert.equal(result.data.posts.find(post => post._id === menuPostId).savedByMe, true);
  result = await request("POST", `/community/posts/${menuPostId}/save`, menuViewer.uid, { saved: false });
  assert.equal(result.data.saved, false);
  assert.equal(await locals.communityPreferenceCollection.countDocuments({
    userId: menuViewer.uid, kind: "saved_post", targetId: menuPostId,
  }), 0);

  result = await request("POST", `/community/posts/${menuPostId}/share`, menuViewer.uid);
  assert.equal(result.data.shareCount, 2);
  assert.equal((await locals.communityPostCollection.findOne({ _id: new ObjectId(menuPostId) })).shareCount, 2);

  result = await request("PATCH", `/community/posts/${menuPostId}`, menuAuthor.uid, { content: "Edited menu actions post" });
  assert.equal(result.response.status, 200);
  assert.equal(result.data.post.content, "Edited menu actions post");
  assert.equal(result.data.post.media[0].url, menuPost.data.post.media[0].url);
  result = await request("PATCH", `/community/posts/${menuPostId}`, menuViewer.uid, { content: "Unauthorized edit" });
  assert.equal(result.response.status, 404);

  const anotherMenuPost = await request("POST", "/community/posts", menuAuthor.uid, { content: "Not interested post", media: [] });
  result = await request("POST", `/community/posts/${anotherMenuPost.data.post._id}/not-interested`, menuViewer.uid);
  assert.equal(result.response.status, 200);
  result = await request("GET", "/community/feed", menuViewer.uid);
  assert.ok(!result.data.posts.some(post => post._id === anotherMenuPost.data.post._id));
  result = await request("GET", `/community/feed?authorId=${menuAuthor.uid}`, menuViewer.uid);
  assert.ok(result.data.posts.some(post => post._id === anotherMenuPost.data.post._id), "profile feeds remain unaffected by feed-only preferences");

  result = await request("POST", `/community/authors/${menuAuthor.uid}/hide`, menuViewer.uid);
  assert.equal(result.data.hidden, true);
  result = await request("GET", "/community/feed", menuViewer.uid);
  assert.ok(!result.data.posts.some(post => post.authorId === menuAuthor.uid));
  result = await request("POST", `/community/authors/${menuViewer.uid}/hide`, menuViewer.uid);
  assert.equal(result.response.status, 400);
});

after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
});
