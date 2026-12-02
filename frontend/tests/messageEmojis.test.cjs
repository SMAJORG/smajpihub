const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const frontendRoot = path.resolve(__dirname, "..");
const readFile = (rel) => fs.readFileSync(path.join(frontendRoot, rel), "utf8");

test("Messages emoji picker includes expanded emoji set and fits 390px mobile viewport", async () => {
  const indexCss = readFile("src/index.css");
  const messagesTsx = readFile("src/pages/private/MessagesPage.tsx");
  const match = messagesTsx.match(/const CHAT_EMOJIS = \[([\s\S]*?)\];/);
  assert.ok(match, "CHAT_EMOJIS list must exist in MessagesPage.tsx");
  const emojis = [...match[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(emojis.length >= 40, `Expected at least 40 emojis, got ${emojis.length}`);

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.setContent(`
      <!doctype html>
      <html>
        <head>
          <meta name="viewport" content="width=device-width, initial-scale=1.0" />
          <style>${indexCss}</style>
        </head>
        <body style="margin:0;position:relative;height:100vh;">
          <div class="chat-emoji-picker" role="dialog" aria-label="Choose an emoji">
            ${emojis.map((e) => `<button type="button">${e}</button>`).join("")}
          </div>
        </body>
      </html>
    `);

    const count = await page.locator(".chat-emoji-picker button").count();
    assert.equal(count, emojis.length);
    const box = await page.locator(".chat-emoji-picker").boundingBox();
    assert.ok(box && box.width <= 390 && box.height <= 230, `Emoji picker must stay compact (${JSON.stringify(box)})`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    assert.equal(overflow, false, "Emoji picker must not cause horizontal overflow");
  } finally {
    await browser.close();
  }
});
