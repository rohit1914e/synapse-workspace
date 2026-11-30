import { expect, test, type Browser, type Page } from "@playwright/test";

test.describe.configure({ mode: "serial" });

const id = Math.random().toString(36).slice(2, 8);
const PASSWORD = "correct-horse-1";
const slug = `orbit-${id}`;
let docUrl = "";
let editorInvite = "";
let viewerInvite = "";

async function register(page: Page, name: string, email: string) {
  await page.goto("/register");
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/onboarding/);
}
async function person(browser: Browser, name: string, email: string) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await register(page, name, email);
  return { ctx, page };
}
async function join(page: Page, link: string) {
  await page.goto(link);
  await page.getByRole("button", { name: "Accept and join" }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${slug}`));
}
const editorOf = (page: Page) => page.getByLabel("Document text");

test("an owner creates a workspace and a document, and makes invite links for an editor and a viewer", async ({ browser }) => {
  const o = await person(browser, "Olga Owner", `olga-${id}@example.com`);
  await o.page.getByLabel("Workspace name").fill(`Orbit ${id}`);
  await o.page.getByLabel("Workspace address").fill(slug);
  await o.page.getByRole("button", { name: "Create workspace" }).click();
  await expect(o.page).toHaveURL(new RegExp(`/w/${slug}`));

  await o.page.goto(`/w/${slug}/pages`);
  await o.page.getByRole("button", { name: /New/ }).first().click();
  await o.page.getByLabel("Title").fill("Live notes");
  await o.page.getByRole("button", { name: "Create document" }).click();
  await expect(o.page).toHaveURL(/\/d\//);
  docUrl = new URL(o.page.url()).pathname;
  await expect(editorOf(o.page)).toBeVisible();

  for (const role of ["EDITOR", "VIEWER"] as const) {
    await o.page.goto(`/w/${slug}/members`);
    await o.page.getByRole("button", { name: "Create invite link" }).click();
    const dialog = o.page.getByRole("dialog");
    await dialog.getByLabel("Role").selectOption(role);
    await dialog.getByRole("button", { name: "Create link" }).click();
    const link = await dialog.getByLabel("Invite link").inputValue();
    const path = new URL(link).pathname;
    if (role === "EDITOR") editorInvite = path;
    else viewerInvite = path;
  }
  await o.ctx.close();
});

test("two people edit the same document live, the work survives a reload, and a viewer can only read", async ({ browser }) => {
  const owner = await browser.newContext();
  const op = await owner.newPage();
  await op.goto("/login");
  await op.getByLabel("Email").fill(`olga-${id}@example.com`);
  await op.getByLabel("Password").fill(PASSWORD);
  await op.getByRole("button", { name: "Sign in" }).click();
  await expect(op).not.toHaveURL(/\/login/);

  const e = await person(browser, "Eli Editor", `eli-${id}@example.com`);
  await join(e.page, editorInvite);

  await op.goto(docUrl);
  await e.page.goto(docUrl);
  await expect(editorOf(op)).toBeVisible();
  await expect(editorOf(e.page)).toBeVisible();

  await editorOf(op).click();
  await op.keyboard.type("Hello from the owner. ");
  await expect(editorOf(e.page)).toContainText("Hello from the owner.");
  await editorOf(e.page).click();
  await e.page.keyboard.press("Control+End");
  await e.page.keyboard.type("Reply from the editor.");
  await expect(editorOf(op)).toContainText("Reply from the editor.");

  // Persisted: a fresh page load shows both edits.
  await e.page.waitForTimeout(1500);
  await op.reload();
  await expect(editorOf(op)).toContainText("Hello from the owner.");
  await expect(editorOf(op)).toContainText("Reply from the editor.");

  const v = await person(browser, "Vic Viewer", `vic-${id}@example.com`);
  await join(v.page, viewerInvite);
  await v.page.goto(docUrl);
  await expect(editorOf(v.page)).toContainText("Hello from the owner.");
  await expect(editorOf(v.page)).toHaveAttribute("contenteditable", "false");
  await Promise.all([owner.close(), e.ctx.close(), v.ctx.close()]);
});

test("a task can be added to the board, and outsiders and anonymous users are kept out", async ({ browser, request }) => {
  const owner = await browser.newContext();
  const op = await owner.newPage();
  await op.goto("/login");
  await op.getByLabel("Email").fill(`olga-${id}@example.com`);
  await op.getByLabel("Password").fill(PASSWORD);
  await op.getByRole("button", { name: "Sign in" }).click();
  await expect(op).not.toHaveURL(/\/login/);
  await op.goto(`/w/${slug}/tasks`);
  await op.getByRole("button", { name: "Add a task to To do" }).click();
  await op.getByPlaceholder(/What need/).fill("Write the launch post");
  await op.getByRole("button", { name: "Add task" }).click();
  await expect(op.getByText("Write the launch post")).toBeVisible();
  await op.reload();
  await expect(op.getByText("Write the launch post")).toBeVisible();
  await owner.close();

  const out = await person(browser, "Otto Outsider", `otto-${id}@example.com`);
  expect((await out.page.goto(`/w/${slug}`))?.status()).toBe(404);
  expect((await out.page.goto(docUrl))?.status()).toBe(404);
  await out.ctx.close();

  const anon = await request.post("/api/sync-token", { data: { name: "x" } });
  expect([401, 415]).toContain(anon.status());
  const h = (await request.get("/")).headers();
  expect(h["x-content-type-options"]).toBe("nosniff");
});

test("pages don't scroll sideways on a phone", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 740 } });
  const page = await ctx.newPage();
  for (const path of ["/", "/login", "/register"]) {
    await page.goto(path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), path).toBeLessThanOrEqual(0);
  }
  await ctx.close();
});
