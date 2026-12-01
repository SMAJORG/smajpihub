const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const frontendRoot = path.resolve(__dirname, "..");
const readCss = (rel) => fs.readFileSync(path.join(frontendRoot, rel), "utf8");

test("Token Rewards page adapts cleanly to both dark and light mode", async () => {
  const indexCss = readCss("src/index.css");

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.setContent(`
      <!doctype html>
      <html data-theme="dark" data-private-theme="dark">
        <head>
          <meta name="viewport" content="width=device-width, initial-scale=1.0" />
          <style>${indexCss}</style>
        </head>
        <body>
          <main class="token-rewards-page token-rewards-compact">
            <header class="token-rewards-header">
              <a href="#back" aria-label="Back">←</a>
              <div><span>SMAJ PI HUB</span><h1>Token Rewards</h1><p>Your rewards, all in one place.</p></div>
              <span class="token-rewards-soon">COMING SOON</span>
            </header>
            <section class="token-rewards-summary">
              <article><span>◎</span><strong>0</strong><small>Tokens</small></article>
              <article><span>★</span><strong>0</strong><small>Points</small></article>
              <article class="token-package-card"><span>🎁</span><strong>—</strong><small>Package</small></article>
            </section>
            <section class="token-redeem-card">
              <span class="token-redeem-icon">🎁</span>
              <div><h2>Redeem gift code</h2><p>Available when rewards launch.</p></div>
              <button type="button" disabled>Coming soon</button>
            </section>
            <section class="token-rewards-preview">
              <div class="token-rewards-preview-heading"><h2>Explore future rewards</h2><span>PREVIEW</span></div>
            </section>
          </main>
        </body>
      </html>
    `);

    const summaryIconBg = await page.locator(".token-rewards-summary article > span").first().evaluate((el) => getComputedStyle(el).backgroundColor);
    const redeemIconBg = await page.locator(".token-redeem-icon").evaluate((el) => getComputedStyle(el).backgroundColor);
    const redeemBtnBg = await page.locator(".token-redeem-card button").evaluate((el) => getComputedStyle(el).backgroundColor);
    const redeemBtnColor = await page.locator(".token-redeem-card button").evaluate((el) => getComputedStyle(el).color);
    const previewBadgeBg = await page.locator(".token-rewards-preview-heading > span").evaluate((el) => getComputedStyle(el).backgroundColor);

    assert.notEqual(summaryIconBg, "rgb(237, 233, 254)", "summary icon background must not stay light lavender in dark mode");
    assert.notEqual(redeemIconBg, "rgb(237, 233, 254)", "redeem icon background must not stay light lavender in dark mode");
    assert.notEqual(redeemBtnBg, "rgb(243, 244, 246)", "redeem button must not stay bright white-gray in dark mode");
    assert.equal(redeemBtnColor, "rgb(255, 255, 255)", "redeem button text must be light in dark mode");
    assert.notEqual(previewBadgeBg, "rgb(237, 233, 254)", "PREVIEW badge must not stay light lavender in dark mode");

    await page.evaluate(() => {
      document.documentElement.dataset.theme = "light";
      document.documentElement.dataset.privateTheme = "light";
    });
    const lightBtnColor = await page.locator(".token-redeem-card button").evaluate((el) => getComputedStyle(el).color);
    assert.notEqual(lightBtnColor, "rgb(255, 255, 255)", "redeem button text must be dark in light mode");
  } finally {
    await browser.close();
  }
});
