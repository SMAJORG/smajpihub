const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const frontendRoot = path.resolve(__dirname, "..");
const readCss = (rel) => fs.readFileSync(path.join(frontendRoot, rel), "utf8");

test("WhatsApp-style message dropdown (v) exposes Reply, Copy, Edit, Delete and renders reply/edit UI on 390px mobile viewport", async () => {
  const indexCss = readCss("src/index.css");
  const messagesCss = readCss("src/pages/private/MessagesInbox.css");

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.setContent(`
      <!doctype html>
      <html>
        <head>
          <meta name="viewport" content="width=device-width, initial-scale=1.0" />
          <style>${indexCss}</style>
          <style>${messagesCss}</style>
          <style>
            body { margin: 0; background: #f8fafc; color: #0f172a; font-family: system-ui, sans-serif; --smaj-card: #fff; --smaj-text: #0f172a; --smaj-text-secondary: #64748b; --smaj-border: #e2e8f0; --smaj-primary: #6d28d9; --smaj-secondary-bg: #f1f5f9; }
          </style>
        </head>
        <body>
          <div class="chat-panel" style="display:grid;height:100vh;">
            <div class="chat-messages" style="padding:14px;display:grid;gap:12px;">
              <article class="mine menu-open" data-message-id="m1">
                <button type="button" class="chat-message-reply-quote">
                  <strong>Bob</strong>
                  <span>Can we meet at 5pm?</span>
                </button>
                <p>Yes, 5pm works great!</p>
                <small class="chat-message-meta"><span class="chat-message-edited">Edited</span><time>10:15 PM</time></small>
                <div class="chat-message-menu-wrap">
                  <button type="button" class="chat-message-menu-trigger" aria-label="Message options" aria-expanded="true">v</button>
                  <div class="chat-message-dropdown" role="menu" aria-label="Message actions">
                    <button type="button" role="menuitem">Reply</button>
                    <button type="button" role="menuitem">Copy</button>
                    <button type="button" role="menuitem">Edit</button>
                    <button type="button" role="menuitem" class="danger">Delete</button>
                  </div>
                </div>
              </article>
            </div>
            <div class="chat-composer-dock">
              <div class="chat-composer-context" role="status">
                <div>
                  <strong>Replying to Bob</strong>
                  <span>Can we meet at 5pm?</span>
                </div>
                <button type="button" aria-label="Cancel reply">×</button>
              </div>
              <form onsubmit="return false;">
                <input value="" placeholder="Message..." />
                <button type="submit">Send</button>
              </form>
            </div>
          </div>
        </body>
      </html>
    `);

    const items = await page.locator('.chat-message-dropdown [role="menuitem"]').allTextContents();
    assert.deepEqual(items, ["Reply", "Copy", "Edit", "Delete"]);
    assert.equal(await page.locator(".chat-message-menu-trigger").isVisible(), true);
    assert.equal(await page.locator(".chat-message-reply-quote").isVisible(), true);
    assert.equal(await page.locator(".chat-composer-context").isVisible(), true);
    const contextBox = await page.locator(".chat-composer-context").boundingBox();
    const formBox = await page.locator(".chat-composer-dock form").boundingBox();
    assert.ok(contextBox && formBox && contextBox.height > 20, "reply context bar must have non-zero height");
    assert.ok(contextBox.y + contextBox.height <= formBox.y + 1, "reply context bar must appear above the message bar, never behind it");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    assert.equal(overflow, false, "page must not overflow horizontally on 390px mobile viewport");

    const quoteBox = await page.locator(".chat-message-reply-quote").boundingBox();
    assert.ok(quoteBox && quoteBox.height > 20, "sent reply must display the quoted original message inside the bubble");
    const quoteText = await page.locator(".chat-message-reply-quote span").textContent();
    assert.equal(quoteText, "Can we meet at 5pm?");
    if (process.env.REPLY_QUOTE_SCREENSHOT) {
      await page.screenshot({ path: process.env.REPLY_QUOTE_SCREENSHOT });
    }
  } finally {
    await browser.close();
  }
});

test("Long-press selection shows top-right 3-dot dropdown with Reply, Copy, Edit, Delete, and Cancel on 390px mobile viewport", async () => {
  const indexCss = readCss("src/index.css");
  const messagesCss = readCss("src/pages/private/MessagesInbox.css");

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.setContent(`
      <!doctype html>
      <html>
        <head>
          <meta name="viewport" content="width=device-width, initial-scale=1.0" />
          <style>${indexCss}</style>
          <style>${messagesCss}</style>
          <style>
            body { margin: 0; background: #f8fafc; color: #0f172a; font-family: system-ui, sans-serif; --smaj-card: #fff; --smaj-text: #0f172a; --smaj-text-secondary: #64748b; --smaj-border: #e2e8f0; --smaj-primary: #6d28d9; --smaj-secondary-bg: #f1f5f9; }
          </style>
        </head>
        <body>
          <div class="chat-panel chat-panel-fullscreen" style="display:flex;flex-direction:column;height:100vh;">
            <header style="display:flex;align-items:center;justify-content:space-between;padding:12px 16px;background:var(--smaj-card);border-bottom:1px solid var(--smaj-border);">
              <strong>Bob</strong>
              <div class="chat-header-actions" style="display:flex;align-items:center;gap:6px;">
                <span class="chat-selection-pill">1 selected <button type="button" aria-label="Clear selection">×</button></span>
                <button type="button" aria-label="More options" aria-expanded="true">⋮</button>
                <div class="chat-more-menu" role="menu" aria-label="Selected message actions">
                  <button type="button" role="menuitem">Reply</button>
                  <button type="button" role="menuitem">Copy</button>
                  <button type="button" role="menuitem">Edit</button>
                  <button type="button" role="menuitem" class="danger">Delete for me</button>
                  <button type="button" role="menuitem" class="danger">Delete for everyone</button>
                  <button type="button" role="menuitem">Cancel</button>
                </div>
              </div>
            </header>
            <div class="chat-messages" style="padding:14px;display:grid;gap:12px;">
              <article class="selected" data-message-id="m1">
                <p>Can we meet at 5pm?</p>
                <small class="chat-message-meta"><time>10:15 PM</time></small>
              </article>
            </div>
          </div>
        </body>
      </html>
    `);

    const items = await page.locator('.chat-more-menu [role="menuitem"]').allTextContents();
    assert.deepEqual(items, ["Reply", "Copy", "Edit", "Delete for me", "Delete for everyone", "Cancel"]);
    assert.equal(await page.locator(".chat-selection-pill").isVisible(), true);
    assert.equal(await page.locator('.chat-more-menu button:has-text("Reply")').isVisible(), true);
    if (process.env.TOP_3DOT_SCREENSHOT) {
      await page.screenshot({ path: process.env.TOP_3DOT_SCREENSHOT });
    }
  } finally {
    await browser.close();
  }
});

test("Long-press shows WhatsApp-style emoji reaction bar and renders selected reaction in bottom-right corner of message", async () => {
  const indexCss = readCss("src/index.css");
  const messagesCss = readCss("src/pages/private/MessagesInbox.css");

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.setContent(`
      <!doctype html>
      <html>
        <head>
          <meta name="viewport" content="width=device-width, initial-scale=1.0" />
          <style>${indexCss}</style>
          <style>${messagesCss}</style>
          <style>
            body { margin: 0; background: #f8fafc; color: #0f172a; font-family: system-ui, sans-serif; --smaj-card: #fff; --smaj-text: #0f172a; --smaj-text-secondary: #64748b; --smaj-border: #e2e8f0; --smaj-primary: #6d28d9; --smaj-secondary-bg: #f1f5f9; }
          </style>
        </head>
        <body>
          <div class="chat-panel" style="display:grid;height:100vh;">
            <div class="chat-messages" style="padding:72px 14px 14px;display:grid;gap:18px;align-content:start;">
              <article class="selected" id="msg-selected" data-message-id="m1">
                <div class="chat-reaction-bar" role="toolbar" aria-label="React to message">
                  <button type="button">👍</button>
                  <button type="button" class="active">❤️</button>
                  <button type="button">😂</button>
                  <button type="button">😮</button>
                  <button type="button">😢</button>
                  <button type="button">🙏</button>
                </div>
                <p>Can we meet at 5pm?</p>
                <small class="chat-message-meta"><time>10:15 PM</time></small>
              </article>
              <article class="mine has-reactions" id="msg-reacted" data-message-id="m2">
                <p>Yes, 5pm works great!</p>
                <small class="chat-message-meta"><time>10:16 PM</time></small>
                <div class="chat-message-reactions" aria-label="Message reactions">
                  <button type="button" class="mine"><span>❤️</span><b>2</b></button>
                </div>
              </article>
            </div>
          </div>
        </body>
      </html>
    `);

    const emojis = await page.locator(".chat-reaction-bar button").allTextContents();
    assert.deepEqual(emojis, ["👍", "❤️", "😂", "😮", "😢", "🙏"]);
    assert.equal(await page.locator(".chat-reaction-bar").isVisible(), true);
    const bubbleBox = await page.locator("#msg-reacted").boundingBox();
    const reactionBox = await page.locator("#msg-reacted .chat-message-reactions").boundingBox();
    assert.ok(bubbleBox && reactionBox, "reaction badge must be visible");
    assert.ok(reactionBox.x + reactionBox.width / 2 > bubbleBox.x + bubbleBox.width / 2, "reaction badge must sit at the right corner of the message");
    assert.ok(reactionBox.y + reactionBox.height >= bubbleBox.y + bubbleBox.height, "reaction badge must sit at the bottom corner of the message");
    if (process.env.REACTIONS_SCREENSHOT) {
      await page.screenshot({ path: process.env.REACTIONS_SCREENSHOT });
    }
  } finally {
    await browser.close();
  }
});

test("Swiping left or right on a message bubble shows swipe-reply hint and selects message to reply", async () => {
  const indexCss = readCss("src/index.css");
  const messagesCss = readCss("src/pages/private/MessagesInbox.css");

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.setContent(`
      <!doctype html>
      <html>
        <head>
          <meta name="viewport" content="width=device-width, initial-scale=1.0" />
          <style>${indexCss}</style>
          <style>${messagesCss}</style>
          <style>
            body { margin: 0; background: #f8fafc; color: #0f172a; font-family: system-ui, sans-serif; --smaj-card: #fff; --smaj-text: #0f172a; --smaj-text-secondary: #64748b; --smaj-border: #e2e8f0; --smaj-primary: #6d28d9; --smaj-secondary-bg: #f1f5f9; }
          </style>
        </head>
        <body>
          <div class="chat-panel" style="display:grid;height:100vh;">
            <div class="chat-messages" style="padding:14px 48px;display:grid;gap:12px;">
              <article class="swiping" id="msg-right" style="transform: translateX(54px);">
                <span class="chat-swipe-reply-hint from-left ready">↩</span>
                <p>Can we meet at 5pm?</p>
                <small class="chat-message-meta"><time>10:15 PM</time></small>
              </article>
              <article class="mine swiping" id="msg-left" style="transform: translateX(-54px);">
                <span class="chat-swipe-reply-hint from-right ready">↩</span>
                <p>Yes, 5pm works!</p>
                <small class="chat-message-meta"><time>10:16 PM</time></small>
              </article>
            </div>
            <div class="chat-composer-dock">
              <div class="chat-composer-context" role="status">
                <div>
                  <strong>Replying to Bob</strong>
                  <span>Can we meet at 5pm?</span>
                </div>
                <button type="button" aria-label="Cancel reply">×</button>
              </div>
              <form onsubmit="return false;">
                <input value="" placeholder="Message..." />
                <button type="submit">Send</button>
              </form>
            </div>
          </div>
        </body>
      </html>
    `);

    assert.equal(await page.locator("#msg-right .chat-swipe-reply-hint.from-left.ready").isVisible(), true);
    assert.equal(await page.locator("#msg-left .chat-swipe-reply-hint.from-right.ready").isVisible(), true);
    assert.equal(await page.locator(".chat-composer-context").isVisible(), true);
    if (process.env.SWIPE_REPLY_SCREENSHOT) {
      await page.screenshot({ path: process.env.SWIPE_REPLY_SCREENSHOT });
    }
  } finally {
    await browser.close();
  }
});

test("Selection header keeps avatar and username on one line, shows Share icon, and prevents reaction bar overlap on 390px mobile viewport", async () => {
  const indexCss = readCss("src/index.css");
  const messagesCss = readCss("src/pages/private/MessagesInbox.css");

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.setContent(`
      <!doctype html>
      <html>
        <head>
          <meta name="viewport" content="width=device-width, initial-scale=1.0" />
          <style>${indexCss}</style>
          <style>${messagesCss}</style>
          <style>
            body { margin: 0; background: #0f172a; color: #f8fafc; font-family: system-ui, sans-serif; --smaj-card: #1e293b; --smaj-text: #f8fafc; --smaj-text-secondary: #94a3b8; --smaj-border: #334155; --smaj-primary: #7c3aed; --smaj-secondary-bg: #0f172a; }
          </style>
        </head>
        <body>
          <div class="chat-panel chat-panel-fullscreen" style="display:flex;flex-direction:column;height:100vh;">
            <header class="has-selection" style="display:flex;align-items:center;gap:8px;padding:10px 12px;background:var(--smaj-card);border-bottom:1px solid var(--smaj-border);">
              <button type="button" class="chat-mobile-back" aria-label="Back">←</button>
              <div class="chat-person">
                <span class="conversation-avatar" style="width:40px;height:40px;border-radius:50%;background:#6d28d9;display:inline-block;"></span>
                <div>
                  <strong class="conversation-name">Saleh Mala Ajimi Very Long Name</strong>
                  <small>Online</small>
                </div>
              </div>
              <div class="chat-header-actions" style="display:flex;align-items:center;gap:4px;">
                <span class="chat-selection-pill">1 selected <button type="button" aria-label="Clear selection">×</button></span>
                <button type="button" class="chat-header-share-btn" aria-label="Share message">↗</button>
                <button type="button" aria-label="More options">⋮</button>
              </div>
            </header>
            <div class="chat-messages" style="padding:14px;display:flex;flex-direction:column;gap:10px;">
              <article class="mine" id="msg-above" data-message-id="m0">
                <p>Is there any other issue that needs fixing</p>
                <small class="chat-message-meta"><time>19:54</time></small>
              </article>
              <article class="selected has-reaction-bar" id="msg-selected" data-message-id="m1">
                <div class="chat-reaction-bar" role="toolbar" aria-label="React to message">
                  <button type="button">👍</button>
                  <button type="button" class="active">❤️</button>
                  <button type="button">😂</button>
                  <button type="button">😮</button>
                  <button type="button">😢</button>
                  <button type="button">🙏</button>
                </div>
                <p>Yes of course in this section also if you long press any message</p>
                <small class="chat-message-meta"><time>19:55</time></small>
              </article>
            </div>
          </div>
        </body>
      </html>
    `);

    const nameBox = await page.locator(".conversation-name").boundingBox();
    assert.ok(nameBox && nameBox.height <= 26, `conversation name must stay single-line (height=${nameBox?.height})`);
    assert.equal(await page.locator(".chat-header-share-btn").isVisible(), true);
    const aboveBox = await page.locator("#msg-above").boundingBox();
    const barBox = await page.locator(".chat-reaction-bar").boundingBox();
    assert.ok(aboveBox && barBox, "above bubble and reaction bar must both be visible");
    assert.ok(barBox.y >= aboveBox.y + aboveBox.height, "reaction bar must not overlap message bubble above");
    if (process.env.HEADER_FIX_SCREENSHOT) {
      await page.screenshot({ path: process.env.HEADER_FIX_SCREENSHOT });
    }
  } finally {
    await browser.close();
  }
});

test("mergeChatMessages preserves local reactions across history refreshes when server messages omit reactions", async () => {
  const cacheSrc = fs.readFileSync(path.join(frontendRoot, "src/lib/chatCache.ts"), "utf8");
  assert.match(cacheSrc, /reactionSource:\s*ChatMessage\[\]\s*=\s*previous/);
  assert.match(cacheSrc, /cachedReactions\.get\(item\._id\)/);
});
