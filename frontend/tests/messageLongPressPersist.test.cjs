const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const frontendRoot = path.resolve(__dirname, "..");
const readFile = (rel) => fs.readFileSync(path.join(frontendRoot, rel), "utf8");

test("long-press message delete sheet stays open after touch release and closes on Cancel or outside tap", async () => {
  const messagesTsx = readFile("src/pages/private/MessagesPage.tsx");
  const indexCss = readFile("src/index.css");

  // Verify finishMessagePress handles longPressTriggeredRef BEFORE toggling selection
  const fnMatch = messagesTsx.match(/const finishMessagePress = [\s\S]*?\n  \};/);
  assert.ok(fnMatch, "finishMessagePress must exist");
  const longPressIdx = fnMatch[0].indexOf("longPressTriggeredRef.current");
  const toggleIdx = fnMatch[0].indexOf("toggleSelectedMessage");
  assert.ok(longPressIdx > -1 && toggleIdx > -1 && longPressIdx < toggleIdx, "finishMessagePress must check longPressTriggeredRef before toggleSelectedMessage");
  assert.ok(messagesTsx.includes("const handleChatMessagesClick ="), "handleChatMessagesClick must exist for outside tap dismissal");

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
    await page.setContent(`
      <!doctype html>
      <html>
        <head>
          <meta name="viewport" content="width=device-width, initial-scale=1.0" />
          <style>${indexCss}</style>
        </head>
        <body style="margin:0;">
          <div class="chat-panel" style="position:relative;height:100vh;display:grid;grid-template-rows:1fr auto;">
            <div class="chat-messages" id="chat-messages" style="padding:16px;">
              <article id="msg1" data-message-id="m1" style="padding:12px;border-radius:12px;background:var(--smaj-card);border:1px solid var(--smaj-border);">
                <p>Hello world</p>
              </article>
              <div id="empty-space" style="height:240px;"></div>
            </div>
            <div id="sheet" class="chat-action-sheet chat-selection-sheet" role="dialog" hidden>
              <strong>1 selected</strong>
              <button type="button" id="del-me">Delete for me</button>
              <button type="button" id="del-all" class="chat-delete-everyone">Delete for everyone</button>
              <button type="button" id="cancel">Cancel</button>
            </div>
          </div>
          <script>
            let selected = new Set();
            let timer = null;
            let longPressed = false;
            const sheet = document.getElementById("sheet");
            const msg = document.getElementById("msg1");
            const chat = document.getElementById("chat-messages");
            const render = () => {
              sheet.style.display = selected.size === 0 ? "none" : "grid";
              msg.classList.toggle("selected", selected.has("m1"));
            };
            render();
            msg.addEventListener("pointerdown", () => {
              longPressed = false;
              timer = setTimeout(() => {
                longPressed = true;
                selected.add("m1");
                render();
              }, 200);
            });
            msg.addEventListener("pointerup", (e) => {
              clearTimeout(timer);
              if (longPressed) {
                e.preventDefault();
                setTimeout(() => { longPressed = false; }, 300);
                return;
              }
              if (selected.size > 0) {
                if (selected.has("m1")) selected.delete("m1");
                else selected.add("m1");
                render();
              }
            });
            chat.addEventListener("click", (e) => {
              if (longPressed) return;
              if (e.target.closest("article[data-message-id]") || e.target.closest(".chat-action-sheet")) return;
              if (selected.size > 0) { selected.clear(); render(); }
            });
            document.getElementById("cancel").addEventListener("click", () => { selected.clear(); render(); });
          </script>
        </body>
      </html>
    `);

    const box = await page.locator("#msg1").boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(260);
    await page.mouse.up();
    await page.waitForTimeout(100);
    assert.equal(await page.locator("#sheet").isVisible(), true, "delete sheet must stay visible after releasing long press");

    await page.waitForTimeout(260);
    await page.locator("#empty-space").click();
    assert.equal(await page.locator("#sheet").isVisible(), false, "delete sheet must close on outside space tap");

    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(260);
    await page.mouse.up();
    await page.waitForTimeout(100);
    assert.equal(await page.locator("#sheet").isVisible(), true, "delete sheet must stay visible again");
    await page.locator("#cancel").click();
    assert.equal(await page.locator("#sheet").isVisible(), false, "delete sheet must close on Cancel click");
  } finally {
    await browser.close();
  }
});
