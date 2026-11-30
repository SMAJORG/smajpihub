const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const http = require("node:http");

let playwright;
try {
  playwright = require(process.env.PLAYWRIGHT_CORE_PATH || "@playwright/test");
} catch {
  try {
    playwright = require("playwright-core");
  } catch {}
}

test(
  "community search finds registered people even when they have no posts in the feed",
  { skip: !playwright, timeout: 120000 },
  async () => {
    const root = path.resolve("frontend");
    const output = fs.mkdtempSync(path.join(os.tmpdir(), "smaj-community-search-"));
    const authStub = `
      export function useAuthContext() {
        return {
          user: {
            uid: "viewer-1",
            username: "Viewer",
            piUsername: "Viewer",
            displayName: "Viewer User",
            activeAvatarFrame: null,
          },
        };
      }
    `;
    const badgeStub = `export default function TrustBadge() { return null; }`;

    await require("esbuild").build({
      stdin: {
        contents: `
          import React from 'react';
          import { createRoot } from 'react-dom/client';
          import { createBrowserRouter, RouterProvider } from 'react-router-dom';
          import CommunityPage from './src/pages/private/CommunityPage';
          import './src/design-tokens.css';
          import './src/index.css';
          const router = createBrowserRouter([
            { path: '/community/feed', element: <CommunityPage /> },
            { path: '/people/:uid', element: <div data-testid="profile-route">Public Profile</div> },
            { path: '/messages', element: <div data-testid="messages-route">Messages</div> },
          ]);
          createRoot(document.getElementById('root')).render(<RouterProvider router={router} />);
        `,
        resolveDir: root,
        loader: "tsx",
      },
      bundle: true,
      absWorkingDir: root,
      alias: { "@mui/styled-engine": "@mui/styled-engine-sc" },
      outfile: path.join(output, "fixture.js"),
      platform: "browser",
      format: "iife",
      jsx: "automatic",
      external: ["/assets/*", "/chat-doodles.svg"],
      define: { "import.meta.env": JSON.stringify({ MODE: "test" }), "process.env.NODE_ENV": '"test"' },
      plugins: [{
        name: "community-search-fixtures",
        setup(build) {
          build.onResolve({ filter: /AuthContext$/ }, () => ({ path: "auth", namespace: "fixture" }));
          build.onResolve({ filter: /(?:TrustBadge|SmajVerifiedBadge)$/ }, () => ({ path: "badge", namespace: "fixture" }));
          build.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path: key }) => ({
            contents: key === "auth" ? authStub : badgeStub,
            resolveDir: root,
            loader: "tsx",
          }));
        },
      }],
    });

    const registeredUsers = [
      {
        uid: "cand-1",
        username: "Soumya428",
        piUsername: "Soumya428",
        displayName: "Soumya Roy",
        country: "India",
        avatar: "",
        allowContact: true,
        following: false,
      },
      {
        uid: "cand-2",
        username: "longhandle",
        piUsername: "longhandle",
        displayName: "Alexandra Bartholomew Montgomery-Smythe",
        country: "United Kingdom",
        avatar: "",
        allowContact: true,
        following: false,
      },
    ];

    const searchQueries = [];
    const server = http.createServer((request, response) => {
      const url = new URL(request.url, "http://localhost");
      if (url.pathname === "/community/feed") {
        response.setHeader("Content-Type", "text/html");
        return response.end(`
          <!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
          <link rel="stylesheet" href="/fixture.css"><div id="root"></div>
          <script>window.__ENV = { apiBaseURL: location.origin };</script>
          <script src="/fixture.js"></script>
        `);
      }
      if (url.pathname === "/fixture.js" || url.pathname === "/fixture.css") {
        response.setHeader("Content-Type", url.pathname.endsWith(".js") ? "application/javascript" : "text/css");
        return response.end(fs.readFileSync(path.join(output, url.pathname.slice(1))));
      }
      if (url.pathname === "/community/feed" || url.pathname.startsWith("/community/feed")) {
        response.setHeader("Content-Type", "application/json");
        return response.end(JSON.stringify({ posts: [], hasMore: false }));
      }
      if (url.pathname === "/user/search") {
        const q = (url.searchParams.get("q") || "").replace(/^@+/, "").toLowerCase();
        searchQueries.push(q);
        const matches = registeredUsers.filter(u =>
          `${u.displayName} ${u.username} ${u.piUsername} ${u.country}`.toLowerCase().includes(q)
        );
        response.setHeader("Content-Type", "application/json");
        return response.end(JSON.stringify({ users: matches }));
      }
      if (url.pathname === "/community/follow/cand-1" && request.method === "POST") {
        response.setHeader("Content-Type", "application/json");
        return response.end(JSON.stringify({ following: true }));
      }
      if (url.pathname === "/messages/sync") {
        response.setHeader("Content-Type", "application/json");
        return response.end(JSON.stringify({ cursor: "1", conversations: [] }));
      }
      response.writeHead(404);
      response.end();
    });

    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    const browser = await playwright.chromium.launch({ headless: true });

    try {
      const base = `http://127.0.0.1:${server.address().port}`;
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await context.newPage();
      await page.route("**/community/feed*", route => {
        if (route.request().headers().accept?.includes("application/json") || route.request().url().includes("scope=")) {
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ posts: [], hasMore: false }) });
        }
        return route.continue();
      });

      await page.goto(`${base}/community/feed`);
      const input = page.getByPlaceholder("Search people and posts");
      await input.fill("@Soumya");

      await page.locator(".community-people-card").first().waitFor({ state: "visible" });
      const cardText = await page.locator(".community-people-card").first().innerText();
      assert.ok(cardText.includes("Soumya Roy"), `Expected Soumya Roy in "${cardText}"`);
      assert.ok(cardText.includes("@Soumya428"), `Expected @Soumya428 in "${cardText}"`);
      assert.ok(searchQueries.includes("soumya"), "Expected stripped @ query 'soumya' sent to /user/search");

      await page.locator(".community-people-follow").first().click();
      await page.locator(".community-people-follow.following").first().waitFor({ state: "visible" });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      assert.equal(overflow, false, "Mobile 390px community people search must not overflow horizontally");

      await page.locator(".community-people-identity").first().click();
      await page.getByTestId("profile-route").waitFor({ state: "visible" });

      await context.close();
      await browser.close();
      await new Promise(resolve => server.close(resolve));
      fs.rmSync(output, { recursive: true, force: true });
    } catch (error) {
      await browser.close().catch(() => undefined);
      await new Promise(resolve => server.close(resolve));
      fs.rmSync(output, { recursive: true, force: true });
      throw error;
    }
  }
);
