// README screenshots. Needs the sync server, a dev server and the demo seed:
//   npm run db:seed    npm run sync    npm run dev    npm run screenshots
import { chromium } from "@playwright/test";

const BASE = process.env.BASE_URL ?? "http://localhost:3160";
const OUT = "docs/screenshots";
const browser = await chromium.launch();
const shot = async (page, name, opts = {}) => {
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/${name}.png`, ...opts });
  console.log("saved", name);
};
async function signIn(email) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("synapse-demo-2026");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForFunction(() => !location.pathname.startsWith("/login"), null, { timeout: 120_000 });
  return page;
}
const W = `${BASE}/w/orbit-labs`;
const page = await signIn("priya@example.com");
const second = await signIn("arjun@example.com");

await page.goto(W);
await shot(page, "home");
await page.goto(`${W}/pages`);
await shot(page, "pages");
const hrefs = await page.locator('a[href*="/d/"]').evaluateAll((els) => els.map((e) => [e.textContent, e.getAttribute("href")]));
const doc = hrefs.find(([t]) => /Sprint 14/.test(t))[1];
const board = hrefs.find(([t]) => /Onboarding flow/.test(t))[1];
// Two people in the same document, so cursors and presence show.
await page.goto(`${BASE}${doc}`);
await second.goto(`${BASE}${doc}`);
await second.waitForTimeout(2500);
await shot(page, "document", { fullPage: false });
await page.goto(`${BASE}${board}`);
await shot(page, "whiteboard");
await page.goto(`${W}/tasks`);
await shot(page, "tasks");
await page.goto(`${W}/members`);
await shot(page, "members");
const m = await browser.newContext({ viewport: { width: 390, height: 800 } });
const mp = await m.newPage();
await mp.goto(BASE);
await shot(mp, "mobile-home");
await browser.close();
