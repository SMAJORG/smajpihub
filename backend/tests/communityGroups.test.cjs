const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { ObjectId } = require("mongodb");
const mountCommunityEndpoints = require("../build/handlers/community").default;

function createCollection(seed = []) {
  const docs = [...seed];
  const matches = (doc, query = {}) =>
    Object.entries(query).every(([key, value]) => {
      if (key === "$and" && Array.isArray(value)) return value.every((sub) => matches(doc, sub));
      if (key === "$or" && Array.isArray(value)) return value.some((sub) => matches(doc, sub));
      const actual = doc[key];
      if (value && typeof value === "object" && !Array.isArray(value) && !(value instanceof ObjectId) && !(value instanceof Date)) {
        if ("$exists" in value) return value.$exists ? actual !== undefined : actual === undefined;
        if ("$gte" in value) return new Date(actual).getTime() >= new Date(value.$gte).getTime();
        if ("$in" in value) {
          return Array.isArray(actual)
            ? actual.some((item) => value.$in.includes(item))
            : value.$in.includes(actual);
        }
        if ("$nin" in value) return !value.$nin.includes(actual);
        if ("$ne" in value) return actual !== value.$ne;
      }
      if (Array.isArray(actual)) return actual.includes(value);
      if (actual instanceof ObjectId && value instanceof ObjectId) return actual.equals(value);
      return actual === value;
    });

  const applyUpdate = (doc, update) => {
    if (update.$set) Object.assign(doc, update.$set);
  };

  return {
    docs,
    find(query = {}) {
      let result = docs.filter((doc) => matches(doc, query));
      const cursor = {
        sort() {
          return cursor;
        },
        skip(n) {
          result = result.slice(n);
          return cursor;
        },
        limit(n) {
          result = result.slice(0, n);
          return cursor;
        },
        async toArray() {
          return result.map((doc) => ({ ...doc }));
        },
      };
      return cursor;
    },
    async countDocuments(query = {}) {
      return docs.filter((doc) => matches(doc, query)).length;
    },
    async findOne(query = {}) {
      const found = docs.find((doc) => matches(doc, query));
      return found ? { ...found } : null;
    },
    async insertOne(doc) {
      const _id = doc._id || new ObjectId();
      docs.push({ ...doc, _id });
      return { insertedId: _id };
    },
    async updateOne(query, update) {
      const found = docs.find((doc) => matches(doc, query));
      if (!found) return { matchedCount: 0, modifiedCount: 0 };
      applyUpdate(found, update);
      return { matchedCount: 1, modifiedCount: 1 };
    },
  };
}

function setupApp() {
  const users = [
    { _id: new ObjectId(), uid: "u-alice", username: "alice", piUsername: "alice", displayName: "Alice", role: "buyer", verificationStatus: "approved" },
    { _id: new ObjectId(), uid: "u-bob", username: "bob", piUsername: "bob", displayName: "Bob", role: "buyer", verificationStatus: "none" },
    { _id: new ObjectId(), uid: "u-carol", username: "carol", piUsername: "carol", displayName: "Carol", role: "buyer", verificationStatus: "none" },
  ];
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const uid = req.headers["x-test-uid"];
    const found = uid ? users.find((u) => u.uid === uid) : null;
    req.session = found ? { user: { userId: String(found._id), uid: found.uid, username: found.username, role: found.role } } : {};
    next();
  });
  app.locals.userCollection = createCollection(users);
  app.locals.communityGroupCollection = createCollection([]);
  app.locals.notificationCollection = createCollection([]);
  app.locals.communityPostCollection = createCollection([]);
  app.locals.communityLikeCollection = createCollection([]);
  app.locals.communityCommentCollection = createCollection([]);
  app.locals.communityFollowCollection = createCollection([]);
  app.locals.communityPreferenceCollection = createCollection([]);
  app.locals.communityGuestRateLimitCollection = createCollection([]);
  app.locals.communityPollVoteCollection = createCollection([]);
  app.locals.jobProfileCollection = createCollection([]);
  app.locals.userSessionCollection = createCollection([]);
  const router = express.Router();
  mountCommunityEndpoints(router);
  app.use("/community", router);
  return app;
}

async function withServer(app, fn) {
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}/community`;
  const call = async (method, path, { user, body } = {}) => {
    const headers = { "content-type": "application/json" };
    if (user) {
      headers["x-test-uid"] = user.uid;
    }
    const response = await fetch(`${base}${path}`, {
      method: String(method || "GET").toUpperCase(),
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, body: await response.json() };
  };
  try {
    await fn(call);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("community groups enforce auth, existing-user validation, membership, and owner deletion", async () => {
  const app = setupApp();
  const [alice, bob, carol] = app.locals.userCollection.docs;

  await withServer(app, async (call) => {
    assert.equal((await call("get", "/groups")).status, 401);
    assert.equal((await call("post", "/groups", { body: { name: "Test" } })).status, 401);

    const shortName = await call("post", "/groups", { user: alice, body: { name: "A", memberIds: ["u-bob"] } });
    assert.equal(shortName.status, 400);
    assert.equal(shortName.body.error, "invalid_group_name");

    const unknownMember = await call("post", "/groups", {
      user: alice,
      body: { name: "Pi Builders", memberIds: ["u-does-not-exist"] },
    });
    assert.equal(unknownMember.status, 400);
    assert.equal(unknownMember.body.error, "invalid_group_members");

    const created = await call("post", "/groups", {
      user: alice,
      body: { name: "Pi Builders", description: "Existing users group", memberIds: ["u-bob"] },
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.group.name, "Pi Builders");
    assert.deepEqual(created.body.group.memberIds, ["u-alice", "u-bob"]);
    assert.equal(created.body.group.memberCount, 2);

    const aliceGroups = await call("get", "/groups", { user: alice });
    assert.equal(aliceGroups.status, 200);
    assert.equal(aliceGroups.body.groups.length, 1);

    const bobGroups = await call("get", "/groups", { user: bob });
    assert.equal(bobGroups.status, 200);
    assert.equal(bobGroups.body.groups.length, 1);

    const carolGroups = await call("get", "/groups", { user: carol });
    assert.equal(carolGroups.status, 200);
    assert.equal(carolGroups.body.groups.length, 0);

    const groupId = created.body.group._id;
    const addedCarol = await call("post", `/groups/${groupId}/members`, {
      user: alice,
      body: { memberIds: ["u-carol"] },
    });
    assert.equal(addedCarol.status, 200);
    assert.deepEqual(addedCarol.body.group.memberIds, ["u-alice", "u-bob", "u-carol"]);

    const bobRemoveCarol = await call("delete", `/groups/${groupId}/members/u-carol`, { user: bob });
    assert.equal(bobRemoveCarol.status, 403);

    const carolLeave = await call("delete", `/groups/${groupId}/members/u-carol`, { user: carol });
    assert.equal(carolLeave.status, 200);
    assert.deepEqual(carolLeave.body.group.memberIds, ["u-alice", "u-bob"]);

    const bobDelete = await call("delete", `/groups/${groupId}`, { user: bob });
    assert.equal(bobDelete.status, 404);

    const aliceDelete = await call("delete", `/groups/${groupId}`, { user: alice });
    assert.equal(aliceDelete.status, 200);
    assert.equal(aliceDelete.body.deleted, true);

    const afterDelete = await call("get", "/groups", { user: alice });
    assert.equal(afterDelete.body.groups.length, 0);
  });
});

test("community groups support creator editing and isolated group posts", async () => {
  const app = setupApp();
  const [alice, bob, carol] = app.locals.userCollection.docs;

  await withServer(app, async (call) => {
    const created = await call("post", "/groups", {
      user: alice,
      body: { name: "Pi Builders", description: "Initial", memberIds: ["u-bob"] },
    });
    assert.equal(created.status, 201);
    const groupId = created.body.group._id;

    const bobEdit = await call("patch", `/groups/${groupId}`, {
      user: bob,
      body: { name: "Hacked", description: "Nope" },
    });
    assert.equal(bobEdit.status, 403);

    const aliceEdit = await call("patch", `/groups/${groupId}`, {
      user: alice,
      body: { name: "Pi Core Builders", description: "Updated description" },
    });
    assert.equal(aliceEdit.status, 200);
    assert.equal(aliceEdit.body.group.name, "Pi Core Builders");
    assert.equal(aliceEdit.body.group.description, "Updated description");

    const carolPost = await call("post", "/posts", {
      user: carol,
      body: { content: "Sneaky post", groupId },
    });
    assert.equal(carolPost.status, 404);

    const bobPost = await call("post", "/posts", {
      user: bob,
      body: { content: "Hello Pi Core Builders!", groupId },
    });
    assert.equal(bobPost.status, 201);
    assert.equal(bobPost.body.post.groupId, groupId);

    const groupFeedAlice = await call("get", `/feed?groupId=${groupId}`, { user: alice });
    assert.equal(groupFeedAlice.status, 200);
    assert.equal(groupFeedAlice.body.posts.length, 1);
    assert.equal(groupFeedAlice.body.posts[0].content, "Hello Pi Core Builders!");

    const groupFeedCarol = await call("get", `/feed?groupId=${groupId}`, { user: carol });
    assert.equal(groupFeedCarol.status, 404);

    const globalFeed = await call("get", "/feed", { user: carol });
    assert.equal(globalFeed.status, 200);
    assert.equal(globalFeed.body.posts.length, 0);
  });
});
