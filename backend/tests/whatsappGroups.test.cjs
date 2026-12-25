const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { ObjectId } = require("mongodb");
const mountUserEndpoints = require("../build/handlers/users").default;
const mountGroupEndpoints = require("../build/handlers/groups").default;
const mountMessageEndpoints = require("../build/handlers/messages").default;

function createCollection(seed = []) {
  const docs = [...seed];
  const matches = (doc, query = {}) =>
    Object.entries(query).every(([key, value]) => {
      if (key === "$and" && Array.isArray(value)) return value.every((sub) => matches(doc, sub));
      if (key === "$or" && Array.isArray(value)) return value.some((sub) => matches(doc, sub));
      const actual = key.includes(".")
        ? key.split(".").reduce((acc, part) => (acc && typeof acc === "object" ? acc[part] : undefined), doc)
        : doc[key];
      if (value && typeof value === "object" && !Array.isArray(value) && !(value instanceof ObjectId) && !(value instanceof Date) && !(value instanceof RegExp)) {
        if ("$regex" in value) return new RegExp(value.$regex, value.$options || "").test(String(actual || ""));
        if ("$exists" in value) return value.$exists ? actual !== undefined : actual === undefined;
        if ("$lt" in value) return String(actual || "") < String(value.$lt);
        if ("$in" in value) return Array.isArray(actual) ? actual.some((i) => value.$in.includes(i)) : value.$in.includes(actual);
        if ("$ne" in value) return actual !== value.$ne;
      }
      if (Array.isArray(actual)) return actual.includes(value);
      if (actual instanceof ObjectId && value instanceof ObjectId) return actual.equals(value);
      return actual === value;
    });

  const applyUpdate = (doc, update) => {
    if (update.$set) Object.assign(doc, update.$set);
    if (update.$inc) {
      for (const [k, v] of Object.entries(update.$inc)) doc[k] = Number(doc[k] || 0) + Number(v);
    }
    if (update.$addToSet) {
      for (const [k, v] of Object.entries(update.$addToSet)) {
        const arr = Array.isArray(doc[k]) ? [...doc[k]] : [];
        const items = v && typeof v === "object" && Array.isArray(v.$each) ? v.$each : [v];
        for (const item of items) if (!arr.includes(item)) arr.push(item);
        doc[k] = arr;
      }
    }
    if (update.$pull) {
      for (const [k, v] of Object.entries(update.$pull)) {
        const arr = Array.isArray(doc[k]) ? doc[k] : [];
        const blocked = v && typeof v === "object" && Array.isArray(v.$in) ? v.$in : [v];
        doc[k] = arr.filter((item) => !blocked.includes(item));
      }
    }
  };

  return {
    docs,
    find(query = {}) {
      let result = docs.filter((doc) => matches(doc, query));
      const cursor = {
        project() { return cursor; },
        sort() { return cursor; },
        skip(n) { result = result.slice(n); return cursor; },
        limit(n) { result = result.slice(0, n); return cursor; },
        async toArray() { return result.map((doc) => ({ ...doc })); },
      };
      return cursor;
    },
    async findOne(query = {}) {
      const found = docs.find((doc) => matches(doc, query));
      return found ? { ...found } : null;
    },
    async countDocuments(query = {}) {
      return docs.filter((doc) => matches(doc, query)).length;
    },
    async insertOne(doc) {
      const _id = doc._id || new ObjectId();
      docs.push({ ...doc, _id });
      return { insertedId: _id };
    },
    async insertMany(items) {
      for (const item of items) docs.push({ ...item, _id: item._id || new ObjectId() });
      return { insertedCount: items.length };
    },
    async updateOne(query, update, options = {}) {
      const found = docs.find((doc) => matches(doc, query));
      if (!found) {
        if (options && options.upsert) {
          const created = { _id: new ObjectId(), ...(update.$setOnInsert || {}), ...(update.$set || {}) };
          docs.push(created);
          return { matchedCount: 0, modifiedCount: 0, upsertedId: created._id };
        }
        return { matchedCount: 0, modifiedCount: 0 };
      }
      applyUpdate(found, update);
      return { matchedCount: 1, modifiedCount: 1 };
    },
    async updateMany(query, update) {
      let modifiedCount = 0;
      for (const doc of docs) {
        if (matches(doc, query)) {
          applyUpdate(doc, update);
          modifiedCount += 1;
        }
      }
      return { matchedCount: modifiedCount, modifiedCount };
    },
    async deleteOne(query) {
      const index = docs.findIndex((doc) => matches(doc, query));
      if (index === -1) return { deletedCount: 0 };
      docs.splice(index, 1);
      return { deletedCount: 1 };
    },
  };
}

function setupApp() {
  const users = [
    { _id: new ObjectId(), uid: "u-alice", username: "alice", piUsername: "alice", displayName: "Alice", role: "buyer", verificationStatus: "approved", contactPhone: "+1-555-0001" },
    { _id: new ObjectId(), uid: "u-bob", username: "bob", piUsername: "bob", displayName: "Bob", role: "buyer", verificationStatus: "none", contactPhone: "+1-555-0002" },
    { _id: new ObjectId(), uid: "u-carol", username: "carol", piUsername: "carol", displayName: "Carol", role: "buyer", verificationStatus: "none", contactPhone: "+1-555-0003" },
    { _id: new ObjectId(), uid: "u-blocked", username: "blocked", piUsername: "blocked", displayName: "Blocked User", role: "buyer", blocked: true },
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
  app.locals.groupMemberCollection = createCollection([]);
  app.locals.groupInvitationCollection = createCollection([]);
  app.locals.groupAuditLogCollection = createCollection([]);
  app.locals.conversationCollection = createCollection([]);
  app.locals.messageCollection = createCollection([]);
  app.locals.notificationCollection = createCollection([]);
  app.locals.userSessionCollection = createCollection([]);

  const userRouter = express.Router();
  mountUserEndpoints(userRouter);
  app.use("/api/users", userRouter);

  const groupsRouter = express.Router();
  mountGroupEndpoints(groupsRouter);
  app.use("/api/groups", groupsRouter);

  const messagesRouter = express.Router();
  mountMessageEndpoints(messagesRouter);
  app.use("/messages", messagesRouter);
  return app;
}

async function withServer(app, fn) {
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const reqJson = async (method, path, { uid, body } = {}) => {
    const headers = { "content-type": "application/json" };
    if (uid) headers["x-test-uid"] = uid;
    const res = await fetch(`${base}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() };
  };
  try {
    await fn(reqJson);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("WhatsApp-like group creation, RBAC permissions, invitations, leave, and audit logging", async () => {
  const app = setupApp();

  await withServer(app, async (req) => {
    // 1. Unauthenticated access rejected
    assert.equal((await req("GET", "/api/users/contacts")).status, 401);
    assert.equal((await req("POST", "/api/groups", { body: { name: "Test" } })).status, 401);
    assert.equal((await req("GET", "/api/groups")).status, 401);

    // 2. Contacts excludes self, blocked users, and private fields
    const contacts = await req("GET", "/api/users/contacts", { uid: "u-alice" });
    assert.equal(contacts.status, 200);
    assert.deepEqual(contacts.body.users.map((u) => u.uid).sort(), ["u-bob", "u-carol"]);
    assert.equal(contacts.body.users[0].contactPhone, undefined);

    // 3. Validation checks on group creation
    assert.equal((await req("POST", "/api/groups", { uid: "u-alice", body: { name: "A" } })).status, 400);
    assert.equal((await req("POST", "/api/groups", { uid: "u-alice", body: { name: "Bad Img", imageDataUrl: "data:text/html;base64,AAAA" } })).status, 400);
    assert.equal((await req("POST", "/api/groups", { uid: "u-alice", body: { name: "Blocked", memberIds: ["u-blocked"] } })).status, 400);

    // 4. Create group with deduplicated participants
    const created = await req("POST", "/api/groups", {
      uid: "u-alice",
      body: { name: "Smaj team", description: "Team chat", memberIds: ["u-bob", "u-bob", "u-alice"] },
    });
    assert.equal(created.status, 201);
    const groupId = created.body.group._id;
    const conversationId = created.body.conversation._id;
    assert.deepEqual(created.body.group.memberIds, ["u-alice", "u-bob"]);
    assert.equal(created.body.initialMessage.messageType, "system");
    assert.equal(app.locals.groupMemberCollection.docs.length, 2);

    // 5. Non-member denied access
    assert.equal((await req("GET", `/api/groups/${groupId}`, { uid: "u-carol" })).status, 404);

    // 6. Permissions enforcement: admin enables onlyAdminsCanSend & onlyAdminsCanAddMembers
    assert.equal((await req("PATCH", `/api/groups/${groupId}`, { uid: "u-bob", body: { name: "Nope" } })).status, 403);
    assert.equal((await req("PATCH", `/api/groups/${groupId}`, {
      uid: "u-alice",
      body: { settings: { onlyAdminsCanSend: true, onlyAdminsCanAddMembers: true } },
    })).status, 200);

    assert.equal((await req("POST", `/messages/${conversationId}`, {
      uid: "u-bob",
      body: { message: "Should be blocked", messageType: "text" },
    })).status, 403);

    assert.equal((await req("POST", `/messages/${conversationId}`, {
      uid: "u-alice",
      body: { message: "Admin allowed", messageType: "text" },
    })).status, 201);

    assert.equal((await req("POST", `/api/groups/${groupId}/members`, {
      uid: "u-bob",
      body: { memberIds: ["u-carol"] },
    })).status, 403);

    // 7. Role management: creator cannot be demoted or removed; Bob promoted then demoted
    assert.equal((await req("PATCH", `/api/groups/${groupId}/members/u-alice`, { uid: "u-alice", body: { role: "member" } })).status, 400);
    assert.equal((await req("DELETE", `/api/groups/${groupId}/members/u-alice`, { uid: "u-alice" })).status, 400);
    assert.equal((await req("PATCH", `/api/groups/${groupId}/members/u-bob`, { uid: "u-alice", body: { role: "admin" } })).status, 200);
    assert.equal((await req("POST", `/messages/${conversationId}`, {
      uid: "u-bob",
      body: { message: "Now Bob can send as admin!", messageType: "text" },
    })).status, 201);
    assert.equal((await req("PATCH", `/api/groups/${groupId}/members/u-bob`, { uid: "u-alice", body: { role: "member" } })).status, 200);

    // 8. Invitation links: hashed storage, join, revoke
    const inviteRes = await req("POST", `/api/groups/${groupId}/invitations`, { uid: "u-alice", body: { expiresInHours: 24, maxUses: 2 } });
    assert.equal(inviteRes.status, 201);
    const token = inviteRes.body.token;
    assert.ok(token && token.length >= 16);
    assert.equal(app.locals.groupInvitationCollection.docs[0].tokenHash.includes(token), false);

    const joinRes = await req("POST", `/api/groups/join/${token}`, { uid: "u-carol" });
    assert.equal(joinRes.status, 200);
    assert.equal(joinRes.body.joined, true);

    assert.equal((await req("DELETE", `/api/groups/${groupId}/invitations/${inviteRes.body.invitation._id}`, { uid: "u-alice" })).status, 200);
    assert.equal((await req("POST", `/api/groups/join/${token}`, { uid: "u-carol" })).status, 404);

    // 9. Leave group & verify ownership/membership update
    const leaveRes = await req("POST", `/api/groups/${groupId}/leave`, { uid: "u-carol" });
    assert.equal(leaveRes.status, 200);
    const afterLeave = await req("GET", `/api/groups/${groupId}`, { uid: "u-alice" });
    assert.deepEqual(afterLeave.body.group.memberIds, ["u-alice", "u-bob"]);

    // 10. Audit logs captured sensitive actions
    const actions = new Set(app.locals.groupAuditLogCollection.docs.map((d) => d.action));
    for (const expected of ["group_created", "settings_updated", "role_changed", "invite_created", "invite_joined", "invite_revoked", "member_left"]) {
      assert.ok(actions.has(expected), `Missing audit log action: ${expected}`);
    }

    // 11. WhatsApp-style group replies, reactions, image/document attachments, and system message guards
    const systemMsgId = created.body.initialMessage._id;
    assert.equal((await req("POST", `/messages/${conversationId}/messages/${systemMsgId}/reactions`, { uid: "u-alice", body: { emoji: "👍" } })).status, 400);
    assert.equal((await req("PATCH", `/messages/${conversationId}/messages/${systemMsgId}`, { uid: "u-alice", body: { message: "Hacked" } })).status, 400);
    assert.equal((await req("DELETE", `/messages/${conversationId}/messages/${systemMsgId}`, { uid: "u-alice", body: { scope: "everyone" } })).status, 400);

    // Re-open messaging for all members
    assert.equal((await req("PATCH", `/api/groups/${groupId}`, { uid: "u-alice", body: { settings: { onlyAdminsCanSend: false } } })).status, 200);

    const aliceMsg = await req("POST", `/messages/${conversationId}`, {
      uid: "u-alice",
      body: { message: "Check the roadmap!", messageType: "text" },
    });
    assert.equal(aliceMsg.status, 201);

    const bobReply = await req("POST", `/messages/${conversationId}`, {
      uid: "u-bob",
      body: { message: "On it!", messageType: "text", replyToMessageId: aliceMsg.body.message._id },
    });
    assert.equal(bobReply.status, 201);
    assert.equal(bobReply.body.message.replyTo.senderName, "Alice");
    assert.equal(bobReply.body.message.replyTo.message, "Check the roadmap!");

    // Reactions: Alice reacts 👍, Bob reacts 👍, Alice toggles off 👍, Carol (non-member) blocked
    const r1 = await req("POST", `/messages/${conversationId}/messages/${aliceMsg.body.message._id}/reactions`, { uid: "u-alice", body: { emoji: "👍" } });
    assert.equal(r1.status, 200);
    assert.equal(r1.body.message.reactions.length, 1);

    const r2 = await req("POST", `/messages/${conversationId}/messages/${aliceMsg.body.message._id}/reactions`, { uid: "u-bob", body: { emoji: "👍" } });
    assert.equal(r2.status, 200);
    assert.equal(r2.body.message.reactions.length, 2);

    const r3 = await req("POST", `/messages/${conversationId}/messages/${aliceMsg.body.message._id}/reactions`, { uid: "u-alice", body: { emoji: "👍" } });
    assert.equal(r3.status, 200);
    assert.deepEqual(r3.body.message.reactions, [{ emoji: "👍", userId: "u-bob" }]);

    const rBlocked = await req("POST", `/messages/${conversationId}/messages/${aliceMsg.body.message._id}/reactions`, { uid: "u-carol", body: { emoji: "❤️" } });
    assert.ok(rBlocked.status === 403 || rBlocked.status === 404);

    // Image with caption and PDF document attachment
    const imgMsg = await req("POST", `/messages/${conversationId}`, {
      uid: "u-bob",
      body: {
        messageType: "image",
        message: "Design mockup",
        attachmentDataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
        attachmentName: "mockup.png",
        attachmentMimeType: "image/png",
        attachmentSize: 68,
      },
    });
    assert.equal(imgMsg.status, 201);
    assert.equal(imgMsg.body.message.messageType, "image");
    assert.equal(imgMsg.body.message.message, "Design mockup");

    const docMsg = await req("POST", `/messages/${conversationId}`, {
      uid: "u-alice",
      body: {
        messageType: "document",
        attachmentDataUrl: "data:application/pdf;base64,JVBERi0xLjQK",
        attachmentName: "agenda.pdf",
        attachmentMimeType: "application/pdf",
        attachmentSize: 9,
      },
    });
    assert.equal(docMsg.status, 201);
    assert.equal(docMsg.body.message.messageType, "document");
    assert.equal(docMsg.body.message.attachmentName, "agenda.pdf");
  });
});
