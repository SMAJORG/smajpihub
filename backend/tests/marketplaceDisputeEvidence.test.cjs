const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { ObjectId } = require("mongodb");

function buildRouter({ user = { uid: "buyer" }, disputeStatus = "open", orderFound = true } = {}) {
  const routes = new Map();
  const router = {};
  for (const method of ["get", "post", "put", "patch", "delete"]) {
    router[method] = (route, ...handlers) => routes.set(method + " " + route, handlers.at(-1));
  }
  const orderId = new ObjectId();
  const disputeId = new ObjectId();
  let savedUpdate;
  const locals = {
    marketplaceOrderCollection: {
      findOne: async () => orderFound ? { _id: orderId, buyerId: "buyer", sellerId: "seller" } : null,
    },
    orderDisputeCollection: {
      findOne: async (query) => query.status?.$in?.includes(disputeStatus) ? ({ _id: disputeId, orderId: orderId.toString(), status: disputeStatus }) : null,
      updateOne: async (filter, update) => { savedUpdate = { filter, update }; return { modifiedCount: 1 }; },
    },
  };
  const source = fs.readFileSync(path.join(__dirname, "../src/handlers/marketplace.ts"), "utf8");
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const exports = {};
  const mocks = {
    "../services/publicSellerEvidence": { withSellerEvidence: async (_req, rows) => rows },
    "../services/sellerDashboard": { buildSellerDashboard: async () => ({}) },
    "../services/financialIntegrity": { financialTransaction: async (_app, fn) => fn(), financialError: (message) => new Error(message) },
    "../services/profileAvatars": { enrichProfileAvatars: async (_req, rows) => rows },
    "../services/notifications": { createNotification: async () => {} },
    "../services/auth": { resolveCurrentUser: async () => user },
    "../services/avatarFrames": { getEligibleAvatarFrames: () => [], resolveAvatarFrame: () => null },
    "../services/imageStorage": { assertNoBase64Images: () => {}, resolveImageValue: value => value },
    "../services/orderLifecycle": { canTransitionOrder: () => true, releaseOrderInventory: async () => {}, timelineEntry: () => ({}) },
    "../environments": { __esModule: true, default: { pi_network: "Pi Testnet" } },
    express: {},
    mongodb: { ObjectId },
    crypto: require("node:crypto"),
  };
  new Function("require", "exports", js)((name) => mocks[name] || require(name), exports);
  exports.default(router);
  return { routes, locals, orderId, disputeId, get savedUpdate() { return savedUpdate; } };
}

async function invoke(context, body = {}) {
  const result = { status: 200, body: null };
  const response = {
    status(value) { result.status = value; return this; },
    json(value) { result.body = value; return this; },
  };
  await context.routes.get("post /orders/:id/disputes/:disputeId/evidence")(
    { app: { locals: context.locals }, params: { id: context.orderId.toString(), disputeId: context.disputeId.toString() }, body },
    response,
  );
  return result;
}

test("buyer can submit a bounded message and HTTPS evidence link to an active dispute", async () => {
  const context = buildRouter();
  const result = await invoke(context, { message: "The parcel arrived damaged.", links: ["https://evidence.example/photo.jpg"] });
  assert.equal(result.status, 201);
  assert.equal(result.body.evidence.submittedBy, "buyer");
  assert.equal(result.body.evidence.submittedByRole, "buyer");
  assert.equal(context.savedUpdate.update.$push.evidence.$slice, -20);
  assert.deepEqual(context.savedUpdate.update.$push.evidence.$each[0].links, ["https://evidence.example/photo.jpg"]);
});

test("non-participants cannot access an order dispute", async () => {
  const context = buildRouter({ user: { uid: "outsider" }, orderFound: false });
  const result = await invoke(context, { message: "I want to interfere with this case." });
  assert.equal(result.status, 404);
  assert.equal(context.savedUpdate, undefined);
});

test("closed disputes reject evidence", async () => {
  const context = buildRouter({ disputeStatus: "resolved" });
  const result = await invoke(context, { message: "Additional information." });
  assert.equal(result.status, 404);
  assert.equal(context.savedUpdate, undefined);
});

test("evidence rejects non-HTTPS URLs and empty submissions", async () => {
  const context = buildRouter();
  const insecure = await invoke(context, { message: "See this file.", links: ["http://unsafe.example/file"] });
  assert.equal(insecure.status, 400);
  const empty = await invoke(context, {});
  assert.equal(empty.status, 400);
  assert.equal(context.savedUpdate, undefined);
});

test("seller evidence is attributed to the seller account", async () => {
  const context = buildRouter({ user: { uid: "seller" } });
  const result = await invoke(context, { message: "The order was dispatched on time." });
  assert.equal(result.status, 201);
  assert.equal(result.body.evidence.submittedByRole, "seller");
});
