const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const frontendRoot = path.resolve(__dirname, "..");
const readCss = (rel) => fs.readFileSync(path.join(frontendRoot, rel), "utf8");

test("Public Profile Media tab adapts cleanly to both dark and light mode", async () => {
  const indexCss = readCss("src/index.css");
  const videosCss = readCss("src/pages/private/PublicProfileVideos.css");

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.setContent(`
      <!doctype html>
      <html data-theme="dark" data-private-theme="dark">
        <head>
          <meta name="viewport" content="width=device-width, initial-scale=1.0" />
          <style>${indexCss}</style>
          <style>${videosCss}</style>
        </head>
        <body>
          <main class="public-profile-page">
            <section class="public-profile-videos" aria-label="Profile videos">
              <h2 class="public-profile-videos-heading">Videos</h2>
              <div class="public-profile-videos-list">
                <button class="public-profile-video-row" type="button">
                  <span class="public-profile-video-thumb"><span class="public-profile-video-play">▶</span></span>
                  <span class="public-profile-video-info"><strong>One Pi one World</strong><span>Dec 1, 2026</span></span>
                </button>
              </div>
            </section>
          </main>
        </body>
      </html>
    `);

    const darkBg = await page.locator(".public-profile-videos").evaluate((el) => getComputedStyle(el).backgroundColor);
    const darkThumbBg = await page.locator(".public-profile-video-thumb").evaluate((el) => getComputedStyle(el).backgroundColor);
    const darkTitle = await page.locator(".public-profile-video-info strong").evaluate((el) => getComputedStyle(el).color);
    const darkDate = await page.locator(".public-profile-video-info > span").evaluate((el) => getComputedStyle(el).color);

    assert.notEqual(darkBg, "rgb(255, 255, 255)", "Media tab background must not stay white in dark mode");
    assert.notEqual(darkThumbBg, "rgb(233, 233, 237)", "Video thumbnail container must not stay light gray in dark mode");
    assert.equal(darkTitle, "rgb(255, 255, 255)", "Video title must be white in dark mode");
    assert.notEqual(darkDate, "rgb(102, 114, 133)", "Date text must use dark-mode muted token");

    await page.evaluate(() => {
      document.documentElement.dataset.theme = "light";
      document.documentElement.dataset.privateTheme = "light";
    });
    const lightBg = await page.locator(".public-profile-videos").evaluate((el) => getComputedStyle(el).backgroundColor);
    assert.equal(lightBg, "rgb(255, 255, 255)", "Media tab background must be white in light mode");
  } finally {
    await browser.close();
  }
});
