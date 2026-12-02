const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const frontendRoot = path.resolve(__dirname, "..");
const readCss = (rel) => fs.readFileSync(path.join(frontendRoot, rel), "utf8");

test("SMAJ Jobs preference chips are visible in light mode and entire page adapts cleanly to dark mode", async () => {
  const indexCss = readCss("src/index.css");
  const jobsCss = readCss("src/pages/jobs/JobsPage.css");

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.setContent(`
      <!doctype html>
      <html data-theme="light" data-private-theme="light">
        <head>
          <meta name="viewport" content="width=device-width, initial-scale=1.0" />
          <style>${indexCss}</style>
          <style>${jobsCss}</style>
        </head>
        <body>
          <main class="jobs-page">
            <header class="jobs-header">
              <a class="jobs-hub-link" href="#hub">← Hub</a>
              <span class="jobs-brand"><span>SMAJ Jobs</span></span>
              <button class="jobs-menu-button" type="button">☰</button>
            </header>
            <section class="jobs-home-dashboard">
              <section class="jobs-preferences">
                <header><h2>Welcome, Aisha Ali kime</h2></header>
                <div class="jobs-preference-chips">
                  <button type="button">▣ Add pay</button>
                  <button type="button">⌖ 0 locations</button>
                  <button type="button">▰ 0 job titles</button>
                </div>
                <div class="jobs-recommendation-note">Add your preferences to get personalized job recommendations.</div>
              </section>
            </section>
            <nav class="jobs-mobile-nav">
              <a class="active" href="#home"><span>Home</span></a>
              <a href="#alerts"><span>Job alerts</span></a>
            </nav>
          </main>
        </body>
      </html>
    `);

    const lightChip = await page.locator(".jobs-preference-chips button").first().evaluate((el) => {
      const s = getComputedStyle(el);
      return { bg: s.backgroundColor, color: s.color };
    });
    assert.notEqual(lightChip.color, lightChip.bg, "preference chip text must never match chip background in light mode");
    assert.notEqual(lightChip.color, "rgb(255, 255, 255)", "preference chip text must be dark in light mode");

    await page.evaluate(() => {
      document.documentElement.dataset.theme = "dark";
      document.documentElement.dataset.privateTheme = "dark";
    });

    const darkBg = await page.locator(".jobs-page").evaluate((el) => getComputedStyle(el).backgroundColor);
    const darkPrefBg = await page.locator(".jobs-preferences").evaluate((el) => getComputedStyle(el).backgroundColor);
    const darkChip = await page.locator(".jobs-preference-chips button").first().evaluate((el) => {
      const s = getComputedStyle(el);
      return { bg: s.backgroundColor, color: s.color };
    });
    const darkNoteBg = await page.locator(".jobs-recommendation-note").evaluate((el) => getComputedStyle(el).backgroundColor);

    assert.notEqual(darkBg, "rgb(246, 249, 247)", "Jobs page must switch to dark background in dark mode");
    assert.notEqual(darkPrefBg, "rgb(255, 255, 255)", "Preferences card must not stay white in dark mode");
    assert.equal(darkChip.color, "rgb(255, 255, 255)", "Preference chip text must be white in dark mode");
    assert.notEqual(darkChip.bg, "rgb(255, 255, 255)", "Preference chip background must be dark in dark mode");
    assert.notEqual(darkNoteBg, "rgb(237, 243, 255)", "Recommendation note must not stay light blue in dark mode");
  } finally {
    await browser.close();
  }
});
