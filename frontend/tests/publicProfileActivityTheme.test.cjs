const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const frontendRoot = path.resolve(__dirname, "..");
const readCss = (rel) => fs.readFileSync(path.join(frontendRoot, rel), "utf8");

test("Public Profile Activity tab adapts cleanly to both dark and light mode", async () => {
  const indexCss = readCss("src/index.css");
  const communityCss = readCss("src/pages/private/community.css");

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.setContent(`
      <!doctype html>
      <html data-theme="dark" data-private-theme="dark">
        <head>
          <meta name="viewport" content="width=device-width, initial-scale=1.0" />
          <style>${indexCss}</style>
          <style>${communityCss}</style>
        </head>
        <body>
          <main class="public-profile-page">
            <section class="public-profile-panel public-profile-activity-redesign">
              <div class="community-section-heading public-profile-activity-header">
                <div><h2>Activity</h2><p>Public activity across SMAJ PI HUB</p></div>
                <span class="public-profile-activity-badge">★</span>
              </div>
              <div class="public-profile-activity-cards">
                <div class="public-profile-activity-card"><strong>9</strong><span>Posts</span></div>
                <div class="public-profile-activity-card"><strong>6</strong><span>Listings</span></div>
                <div class="public-profile-activity-card"><strong>0</strong><span>Jobs</span></div>
              </div>
              <div class="public-profile-activity-filters">
                <button type="button" aria-pressed="true">All</button>
                <button type="button" aria-pressed="false">Posts</button>
                <button type="button" aria-pressed="false">Listings</button>
              </div>
              <div class="public-profile-activity-list">
                <div class="public-profile-activity-row">
                  <span class="public-profile-activity-row-icon">■</span>
                  <div class="public-profile-activity-row-copy"><strong>Community posts</strong><span>9 posts shared with the community</span></div>
                  <strong class="public-profile-activity-row-count">9</strong>
                </div>
              </div>
              <div class="public-profile-activity-footer">Only public activity is displayed</div>
            </section>
          </main>
        </body>
      </html>
    `);

    const darkCardBg = await page.locator(".public-profile-activity-card").first().evaluate((el) => getComputedStyle(el).backgroundColor);
    const darkCardNum = await page.locator(".public-profile-activity-card strong").first().evaluate((el) => getComputedStyle(el).color);
    const darkFilterBg = await page.locator('.public-profile-activity-filters button[aria-pressed="false"]').first().evaluate((el) => getComputedStyle(el).backgroundColor);
    const darkRowIconBg = await page.locator(".public-profile-activity-row-icon").first().evaluate((el) => getComputedStyle(el).backgroundColor);

    assert.notEqual(darkCardBg, "rgb(247, 246, 250)", "stat cards must not stay light in dark mode");
    assert.equal(darkCardNum, "rgb(255, 255, 255)", "stat card numbers must be white in dark mode");
    assert.notEqual(darkFilterBg, "rgb(255, 255, 255)", "inactive filter buttons must not stay white in dark mode");
    assert.notEqual(darkRowIconBg, "rgb(242, 237, 255)", "activity icon tiles must not stay light lavender in dark mode");

    await page.evaluate(() => {
      document.documentElement.dataset.theme = "light";
      document.documentElement.dataset.privateTheme = "light";
    });
    const lightCardNum = await page.locator(".public-profile-activity-card strong").first().evaluate((el) => getComputedStyle(el).color);
    assert.notEqual(lightCardNum, "rgb(255, 255, 255)", "stat card numbers must be dark in light mode");
  } finally {
    await browser.close();
  }
});
