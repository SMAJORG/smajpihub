const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const frontendRoot = path.resolve(__dirname, "..");
const readCss = (rel) => fs.readFileSync(path.join(frontendRoot, rel), "utf8");

test("light and dark mode CSS variables and components switch consistently without hardcoded light-only surfaces", async () => {
  const indexCss = readCss("src/index.css");
  const videosCss = readCss("src/pages/private/PublicProfileVideos.css");
  const addProductCss = readCss("src/pages/private/AddProductPage.css");
  const messagesCss = readCss("src/pages/private/MessagesInbox.css");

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
          <style>${addProductCss}</style>
          <style>${messagesCss}</style>
        </head>
        <body>
          <div class="public-profile-page">
            <section class="public-profile-videos">
              <h2 class="public-profile-videos-heading">Videos</h2>
              <div class="public-profile-video-info"><strong>Sample Video</strong></div>
            </section>
          </div>
          <div class="product-wizard">
            <button type="button" class="product-color-dropdown-trigger">Select color</button>
            <div class="product-size-options"><button type="button">Large</button></div>
          </div>
          <div class="product-mobile-purchase">
            <span><small>Price</small><strong>10 Pi</strong></span>
          </div>
        </body>
      </html>
    `);

    const darkTokens = await page.evaluate(() => {
      const s = getComputedStyle(document.documentElement);
      return {
        bg: s.getPropertyValue("--smaj-bg").trim(),
        card: s.getPropertyValue("--smaj-card").trim(),
        text: s.getPropertyValue("--smaj-text").trim(),
      };
    });
    assert.notEqual(darkTokens.bg, "#ffffff");
    assert.notEqual(darkTokens.card, "#ffffff");

    const videoBg = await page.locator(".public-profile-videos").evaluate((el) => getComputedStyle(el).backgroundColor);
    const videoTitleColor = await page.locator(".public-profile-video-info strong").evaluate((el) => getComputedStyle(el).color);
    assert.notEqual(videoBg, "rgb(255, 255, 255)", "PublicProfileVideos must not stay white in dark mode");
    assert.equal(videoTitleColor, "rgb(255, 255, 255)", "PublicProfileVideos title must be light in dark mode");

    const colorBtnBg = await page.locator(".product-color-dropdown-trigger").evaluate((el) => getComputedStyle(el).backgroundColor);
    const sizeBtnBg = await page.locator(".product-size-options button").evaluate((el) => getComputedStyle(el).backgroundColor);
    assert.notEqual(colorBtnBg, "rgb(248, 249, 251)", "AddProductPage color trigger must adapt to dark mode");
    assert.notEqual(sizeBtnBg, "rgb(255, 255, 255)", "AddProductPage size button must adapt to dark mode");

    await page.evaluate(() => {
      document.documentElement.dataset.theme = "light";
      document.documentElement.dataset.privateTheme = "light";
    });
    const lightVideoBg = await page.locator(".public-profile-videos").evaluate((el) => getComputedStyle(el).backgroundColor);
    const lightTitleColor = await page.locator(".public-profile-video-info strong").evaluate((el) => getComputedStyle(el).color);
    assert.equal(lightVideoBg, "rgb(255, 255, 255)");
    assert.notEqual(lightTitleColor, "rgb(255, 255, 255)");
  } finally {
    await browser.close();
  }
});
