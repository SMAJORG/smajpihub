const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const frontendRoot = path.resolve(__dirname, "..");
const readCss = (rel) => fs.readFileSync(path.join(frontendRoot, rel), "utf8");

test("long registered user names wrap cleanly on 390px mobile viewport without ellipsis clipping or horizontal overflow", async () => {
  const indexCss = readCss("src/index.css");
  const communityCss = readCss("src/pages/private/community.css");
  const messagesCss = readCss("src/pages/private/MessagesInbox.css");
  const longName = "Alexandria Bartholomew-Constantinople Verification Test User 2026";

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.setContent(`
      <!doctype html>
      <html>
        <head>
          <meta name="viewport" content="width=device-width, initial-scale=1.0" />
          <style>${indexCss}</style>
          <style>${communityCss}</style>
          <style>${messagesCss}</style>
        </head>
        <body style="margin:0;max-width:390px;overflow-x:hidden;">
          <div class="community-feed-post-header" style="padding:12px;">
            <div class="community-feed-author-details">
              <a class="community-feed-author-name" href="#author"><span class="community-feed-author-name-text">${longName}</span><span class="trust-badge">✓</span></a>
            </div>
          </div>
          <div class="public-profile-connections-list" style="padding:12px;">
            <article>
              <a class="public-profile-connection-identity" href="#conn">
                <span><strong>${longName}</strong><small>@alexandria_long_username_2026</small></span>
              </a>
            </article>
          </div>
          <div class="account-dashboard-page" style="padding:12px;">
            <div class="account-dashboard-identity">
              <div>
                <h1 class="profile-name-line"><span class="profile-name-text">${longName}</span><span class="trust-badge">✓</span></h1>
              </div>
            </div>
          </div>
          <div class="full-screen-page" style="padding:12px;">
            <div class="messages-page">
              <div class="conversation-list">
                <button type="button" data-conversation-id="c1">
                  <div><strong class="conversation-name">${longName}</strong></div>
                </button>
              </div>
            </div>
          </div>
          <div class="mobile-account-summary" style="padding:12px;">
            <div><strong>${longName}</strong></div>
          </div>
        </body>
      </html>
    `);

    const selectors = [
      ".community-feed-author-name",
      ".community-feed-author-name-text",
      ".public-profile-connection-identity strong",
      ".profile-name-text",
      ".conversation-name",
      ".mobile-account-summary strong",
    ];

    for (const selector of selectors) {
      const metrics = await page.locator(selector).evaluate((el) => {
        const style = window.getComputedStyle(el);
        return {
          textOverflow: style.textOverflow,
          whiteSpace: style.whiteSpace,
          scrollWidth: el.scrollWidth,
          clientWidth: el.clientWidth,
        };
      });
      if (selector === ".community-feed-author-name") {
        assert.equal(metrics.textOverflow, "clip", `${selector} wrapper must keep the badge visible`);
      } else if (selector === ".community-feed-author-name-text") {
        assert.equal(metrics.textOverflow, "ellipsis", `${selector} must shorten long names`);
        assert.equal(metrics.whiteSpace, "nowrap", `${selector} must keep the badge on the same line`);
      } else {
        assert.notEqual(metrics.textOverflow, "ellipsis", `${selector} must not use text-overflow: ellipsis`);
        assert.notEqual(metrics.whiteSpace, "nowrap", `${selector} must not force white-space: nowrap`);
      }
      assert.ok(metrics.scrollWidth <= metrics.clientWidth + 2, `${selector} clipped horizontally (${metrics.scrollWidth} > ${metrics.clientWidth})`);
    }

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    assert.equal(overflow, false, "page must not overflow horizontally on 390px mobile viewport");
  } finally {
    await browser.close();
  }
});
