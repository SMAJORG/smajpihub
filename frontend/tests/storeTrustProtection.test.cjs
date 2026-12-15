const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

const tracking = fs.readFileSync("src/pages/private/OrderTrackingPage.tsx", "utf8");
const handler = fs.readFileSync("../backend/src/handlers/marketplace.ts", "utf8");

test("order tracking loads dispute history and renders buyer/seller evidence", () => {
  assert.match(tracking, /\/marketplace\/orders\/\$\{id\}\/disputes/);
  assert.match(tracking, /BUYER & SELLER PROTECTION/);
  assert.match(tracking, /Submitted evidence/);
  assert.match(tracking, /Submit Evidence/);
});

test("evidence submission uses the authenticated dispute endpoint and bounds the input", () => {
  assert.match(tracking, /\/marketplace\/orders\/\$\{order\._id\}\/disputes\/\$\{dispute\._id\}\/evidence/);
  assert.match(tracking, /maxLength=\{1000\}/);
  assert.match(handler, /orderDisputeCollection\.findOne\([\s\S]*?status: \{ \$in: \["open", "under_review"\] \}/);
  assert.match(handler, /submittedBy: user\.uid/);
  assert.match(handler, /submittedByRole: order\.buyerId === user\.uid \? "buyer" : "seller"/);
  assert.match(handler, /url\.protocol !== "https:"/);
  assert.match(handler, /\$slice: -20/);
});

test("closed disputes do not expose an evidence submission form", () => {
  assert.match(tracking, /\["open", "under_review"\]\.includes\(dispute\.status\)/);
  assert.match(tracking, /This dispute is closed and no longer accepts evidence/);
});
