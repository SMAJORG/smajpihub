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
              <section class="jobs-recommended">
                <h2>Recommended jobs</h2>
                <div class="jobs-recommendation-note">We can't find any job recommendations for you at the moment.</div>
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

    const screenshotDir = process.env.JOBS_THEME_SCREENSHOT_DIR;

    const getSnapshot = () =>
      page.evaluate(() => {
        const root = document.querySelector(".jobs-page");
        const pref = document.querySelector(".jobs-preferences");
        const chip = document.querySelector(".jobs-preference-chips button");
        const note = document.querySelector(".jobs-recommendation-note");
        return {
          pageBg: getComputedStyle(root).backgroundColor,
          prefBg: getComputedStyle(pref).backgroundColor,
          chipBg: getComputedStyle(chip).backgroundColor,
          chipColor: getComputedStyle(chip).color,
          noteBg: getComputedStyle(note).backgroundColor,
        };
      });

    const light1 = await getSnapshot();
    assert.notEqual(light1.chipColor, light1.chipBg, "preference chip text must never match chip background in light mode");
    assert.notEqual(light1.chipColor, "rgb(255, 255, 255)", "preference chip text must be dark in light mode");

    await page.evaluate(() => {
      document.documentElement.dataset.theme = "dark";
      document.documentElement.dataset.privateTheme = "dark";
    });
    if (screenshotDir) {
      await page.screenshot({ path: path.join(screenshotDir, "jobs-theme-dark-result.png"), fullPage: false });
    }

    const darkBoth = await getSnapshot();
    assert.notEqual(darkBoth.pageBg, "rgb(246, 249, 247)", "Jobs page must switch to dark background in dark mode");
    assert.notEqual(darkBoth.prefBg, "rgb(255, 255, 255)", "Preferences card must not stay white in dark mode");
    assert.equal(darkBoth.chipColor, "rgb(255, 255, 255)", "Preference chip text must be white in dark mode");
    assert.notEqual(darkBoth.chipBg, "rgb(255, 255, 255)", "Preference chip background must be dark in dark mode");
    assert.notEqual(darkBoth.noteBg, "rgb(237, 243, 255)", "Recommendation note must not stay light blue in dark mode");

    await page.evaluate(() => {
      document.documentElement.dataset.theme = "light";
      document.documentElement.dataset.privateTheme = "dark";
    });
    const darkPrivateOnly = await getSnapshot();
    assert.notEqual(darkPrivateOnly.pageBg, "rgb(246, 249, 247)", "Jobs page must stay dark when data-private-theme is dark");
    assert.equal(darkPrivateOnly.chipColor, "rgb(255, 255, 255)", "Preference chip text must stay white when data-private-theme is dark");

    await page.evaluate(() => {
      document.documentElement.dataset.theme = "light";
      document.documentElement.dataset.privateTheme = "light";
    });
    if (screenshotDir) {
      await page.screenshot({ path: path.join(screenshotDir, "jobs-theme-light-result.png"), fullPage: false });
    }

    const light2 = await getSnapshot();
    assert.equal(light2.pageBg, light1.pageBg, "Jobs page must switch back to light background");
    assert.equal(light2.chipBg, light1.chipBg, "Preference chip background must switch back to light");
    assert.equal(light2.chipColor, light1.chipColor, "Preference chip text must switch back to dark");
    assert.notEqual(light2.chipColor, light2.chipBg, "Preference chip text must remain readable after switching dark -> light");
  } finally {
    await browser.close();
  }
});
