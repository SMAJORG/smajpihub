const assert = require("node:assert/strict");
const { after, test } = require("node:test");
const express = require("express");
const session = require("express-session");
const { createMemoryCollections } = require("../build/services/memoryDatabase");
const mountUserEndpoints = require("../build/handlers/users").default;

const app = express();
const locals = createMemoryCollections();
app.locals = { ...app.locals, ...locals };
let server;
let baseUrl;

app.use(express.json());
app.use(session({ secret: "user-search-test", resave: false, saveUninitialized: true }));
const userRouter = express.Router();
mountUserEndpoints(userRouter);
app.use("/user", userRouter);

test("GET /user/search finds registered users including @handle queries and custom limits", async () => {
  await new Promise(resolve => {
    server = app.listen(0, "127.0.0.1", () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });

  const users = [
    { uid: "u-alice", username: "AlicePi", piUsername: "AlicePi", displayName: "Alice Candidate", country: "India", blocked: false, publicProfile: true, settings: { publicProfile: true } },
    { uid: "u-hidden", username: "HiddenUser", piUsername: "HiddenUser", displayName: "Alice Hidden", country: "India", blocked: false, publicProfile: false, settings: { publicProfile: false } },
    { uid: "u-blocked", username: "BlockedUser", piUsername: "BlockedUser", displayName: "Alice Blocked", country: "India", blocked: true, publicProfile: true, settings: { publicProfile: true } },
  ];
  for (let i = 1; i <= 16; i += 1) {
    users.push({
      uid: `u-cand-${i}`,
      username: `candidate_${i}`,
      piUsername: `candidate_${i}`,
      displayName: `Candidate Member ${i}`,
      country: "Nigeria",
      blocked: false,
      publicProfile: true,
      settings: { publicProfile: true },
    });
  }
  await locals.userCollection.insertMany(users);

  const byHandle = await fetch(`${baseUrl}/user/search?q=${encodeURIComponent("@AlicePi")}`).then(r => r.json());
  assert.equal(byHandle.users.length, 1);
  assert.equal(byHandle.users[0].uid, "u-alice");

  const defaultLimit = await fetch(`${baseUrl}/user/search?q=Candidate`).then(r => r.json());
  assert.equal(defaultLimit.users.length, 12);

  const expandedLimit = await fetch(`${baseUrl}/user/search?q=Candidate&limit=30`).then(r => r.json());
  assert.equal(expandedLimit.users.length, 17);
  assert.equal(expandedLimit.users.some(u => u.uid === "u-hidden" || u.uid === "u-blocked"), false);
});

after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
});
