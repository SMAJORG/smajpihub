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
              <form class="jobs-quick-search" role="search">
                <label><input placeholder="Job title, skill or company" /></label>
                <label><input placeholder="Country, city or remote" /></label>
                <button type="submit">Search</button>
              </form>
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
            <section class="jobs-section jobs-categories">
              <header>
                <div>
                  <span class="jobs-kicker">EXPLORE</span>
                  <h2>Find work by category</h2>
                </div>
              </header>
              <div>
                <a href="#eng"><span>⌘</span><b>Engineering</b><small>18 open roles</small></a>
                <a href="#des"><span>✦</span><b>Design</b><small>29 open roles</small></a>
                <a href="#mkt"><span>↗</span><b>Marketing</b><small>40 open roles</small></a>
                <a href="#ops"><span>◎</span><b>Operations</b><small>51 open roles</small></a>
              </div>
            </section>
            <section class="jobs-directory">
              <div class="jobs-results-layout">
                <aside><b>Filters</b><button type="button">Remote</button></aside>
                <div class="jobs-list">
                  <article class="job-card"><div></div><div><h3>Frontend Engineer</h3></div><button type="button">☆</button></article>
                </div>
              </div>
            </section>
            <section class="jobs-my-jobs-page">
              <div class="jobs-my-jobs-header">
                <nav><a class="active" href="#saved">Saved <b>2</b></a><a href="#applied">Applied <b>1</b></a></nav>
              </div>
              <div class="jobs-my-jobs-list">
                <h2>Saved jobs</h2>
                <article class="jobs-my-job-card"><h2>Product Designer</h2><p>Remote</p><small>Saved today</small></article>
              </div>
            </section>
            <section class="jobs-messages-page">
              <div class="jobs-messages-heading"><h2>Messages</h2><button type="button">Filter</button></div>
              <div class="jobs-message-list"><button type="button"><strong>HR Team</strong><small>Interview invite</small></button></div>
              <div class="jobs-chat-panel">
                <div class="jobs-chat-thread"><article><p>Hello!</p></article></div>
                <form class="jobs-chat-compose"><input placeholder="Write a message" /><button type="submit">Send</button></form>
              </div>
            </section>
            <section class="jobs-profile-overview">
              <article class="jobs-profile-summary-card">
                <div class="jobs-profile-intro"><h2>Aisha Ali kime</h2><p>Open to work</p></div>
              </article>
              <div class="jobs-profile-card-grid">
                <article><h3>Resume</h3><p>Updated</p><a href="#cv">View</a></article>
              </div>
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
        const search = document.querySelector(".jobs-quick-search");
        const searchInput = document.querySelector(".jobs-quick-search input");
        const pref = document.querySelector(".jobs-preferences");
        const chip = document.querySelector(".jobs-preference-chips button");
        const note = document.querySelector(".jobs-recommendation-note");
        const catCard = document.querySelector(".jobs-categories > div > a");
        const catTitle = document.querySelector(".jobs-categories > div > a b");
        const myJobsCard = document.querySelector(".jobs-my-job-card");
        const myJobsTitle = document.querySelector(".jobs-my-job-card h2");
        const msgBtn = document.querySelector(".jobs-message-list > button");
        const chatInput = document.querySelector(".jobs-chat-compose input");
        const profileCard = document.querySelector(".jobs-profile-summary-card");
        const profileTitle = document.querySelector(".jobs-profile-summary-card h2");
        return {
          pageBg: getComputedStyle(root).backgroundColor,
          searchBg: getComputedStyle(search).backgroundColor,
          searchInputBg: getComputedStyle(searchInput).backgroundColor,
          searchInputColor: getComputedStyle(searchInput).color,
          prefBg: getComputedStyle(pref).backgroundColor,
          chipBg: getComputedStyle(chip).backgroundColor,
          chipColor: getComputedStyle(chip).color,
          noteBg: getComputedStyle(note).backgroundColor,
          catCardBg: getComputedStyle(catCard).backgroundColor,
          catTitleColor: getComputedStyle(catTitle).color,
          myJobsCardBg: getComputedStyle(myJobsCard).backgroundColor,
          myJobsTitleColor: getComputedStyle(myJobsTitle).color,
          msgBtnBg: getComputedStyle(msgBtn).backgroundColor,
          chatInputBg: getComputedStyle(chatInput).backgroundColor,
          profileCardBg: getComputedStyle(profileCard).backgroundColor,
          profileTitleColor: getComputedStyle(profileTitle).color,
        };
      });

    const light1 = await getSnapshot();
    assert.notEqual(light1.chipColor, light1.chipBg, "preference chip text must never match chip background in light mode");
    assert.notEqual(light1.chipColor, "rgb(255, 255, 255)", "preference chip text must be dark in light mode");
    assert.notEqual(light1.catTitleColor, light1.catCardBg, "category card title must be readable in light mode");

    await page.evaluate(() => {
      document.documentElement.dataset.theme = "dark";
      document.documentElement.dataset.privateTheme = "dark";
    });
    if (screenshotDir) {
      await page.screenshot({ path: path.join(screenshotDir, "jobs-theme-dark-result.png"), fullPage: true });
    }

    const darkBoth = await getSnapshot();
    assert.notEqual(darkBoth.pageBg, "rgb(246, 249, 247)", "Jobs page must switch to dark background in dark mode");
    assert.notEqual(darkBoth.searchBg, "rgb(255, 255, 255)", "Quick search box must not stay white in dark mode");
    assert.notEqual(darkBoth.searchInputBg, "rgb(255, 255, 255)", "Quick search input must not stay white in dark mode");
    assert.notEqual(darkBoth.prefBg, "rgb(255, 255, 255)", "Preferences card must not stay white in dark mode");
    assert.equal(darkBoth.chipColor, "rgb(255, 255, 255)", "Preference chip text must be white in dark mode");
    assert.notEqual(darkBoth.chipBg, "rgb(255, 255, 255)", "Preference chip background must be dark in dark mode");
    assert.notEqual(darkBoth.noteBg, "rgb(237, 243, 255)", "Recommendation note must not stay light blue in dark mode");
    assert.notEqual(darkBoth.catCardBg, "rgb(255, 255, 255)", "Category card must not stay white in dark mode");
    assert.equal(darkBoth.catTitleColor, "rgb(255, 255, 255)", "Category card title must be white in dark mode");
    assert.notEqual(darkBoth.myJobsCardBg, "rgb(255, 255, 255)", "My Jobs card must not stay white in dark mode");
    assert.equal(darkBoth.myJobsTitleColor, "rgb(255, 255, 255)", "My Jobs card title must be white in dark mode");
    assert.notEqual(darkBoth.msgBtnBg, "rgb(255, 255, 255)", "Messages list item must not stay white in dark mode");
    assert.notEqual(darkBoth.chatInputBg, "rgb(255, 255, 255)", "Messages chat input must not stay white in dark mode");
    assert.notEqual(darkBoth.profileCardBg, "rgb(255, 255, 255)", "Profile summary card must not stay white in dark mode");
    assert.equal(darkBoth.profileTitleColor, "rgb(255, 255, 255)", "Profile summary title must be white in dark mode");

    await page.evaluate(() => {
      document.documentElement.dataset.theme = "light";
      document.documentElement.dataset.privateTheme = "dark";
    });
    const darkPrivateOnly = await getSnapshot();
    assert.notEqual(darkPrivateOnly.pageBg, "rgb(246, 249, 247)", "Jobs page must stay dark when data-private-theme is dark");
    assert.notEqual(darkPrivateOnly.catCardBg, "rgb(255, 255, 255)", "Category card must stay dark when data-private-theme is dark");
    assert.equal(darkPrivateOnly.chipColor, "rgb(255, 255, 255)", "Preference chip text must stay white when data-private-theme is dark");

    await page.evaluate(() => {
      document.documentElement.dataset.theme = "light";
      document.documentElement.dataset.privateTheme = "light";
    });
    if (screenshotDir) {
      await page.screenshot({ path: path.join(screenshotDir, "jobs-theme-light-result.png"), fullPage: true });
    }

    const light2 = await getSnapshot();
    assert.equal(light2.pageBg, light1.pageBg, "Jobs page must switch back to light background");
    assert.equal(light2.searchBg, light1.searchBg, "Quick search box must switch back to light");
    assert.equal(light2.catCardBg, light1.catCardBg, "Category card must switch back to light");
    assert.equal(light2.chipBg, light1.chipBg, "Preference chip background must switch back to light");
    assert.equal(light2.chipColor, light1.chipColor, "Preference chip text must switch back to dark");
    assert.notEqual(light2.chipColor, light2.chipBg, "Preference chip text must remain readable after switching dark -> light");
  } finally {
    await browser.close();
  }
});
