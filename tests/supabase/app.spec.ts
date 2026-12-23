import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { createDraft, publishProposal } from "../e2e/helpers";
import { localStack, newAccount } from "./stack";

const COOKIE = "scopeswap-account";
const PRIVATE = ["/dashboard", "/settings", "/proposals/x", "/proposals/x/edit", "/proposals/x/preview", "/proposals/x/print"];

async function signIn(page: Page, account?: { email: string; password: string }) {
  const who = account ?? (await newAccount(localStack()));
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(who.email);
  await page.getByLabel("Password").fill(who.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  return who;
}
const session = async (context: BrowserContext) => (await context.cookies()).filter((c) => c.name.startsWith(COOKIE));

test("a studio signs in, publishes, and its client accepts without an account", async ({ page, browser }) => {
  const { email } = await signIn(page);
  await expect(page.getByTestId("proposal-row")).toHaveCount(0);
  const { path, id } = await publishProposal(page, "Hosted bakery site");

  const visitor = await browser.newContext();
  const client = await visitor.newPage();
  await client.goto(path);
  await expect(client.getByRole("heading", { level: 1, name: "Hosted bakery site" })).toBeVisible();
  await expect.poll(async () => { await page.goto(`/proposals/${id}`); return page.getByRole("main").getByText("Viewed", { exact: true }).count(); }).toBeGreaterThan(0);
  await client.getByRole("button", { name: "Review and accept" }).click();
  await client.getByLabel("Your full name").fill("Lia Bayani");
  await client.getByRole("dialog").getByRole("checkbox").check();
  await client.getByRole("button", { name: "Accept proposal" }).click();
  await expect(client.getByTestId("acceptance-record")).toContainText("Accepted by Lia Bayani");
  await expect(client.getByTestId("record-total")).toHaveText("₱160,000");
  await client.goto(`${path}/print`);
  await expect(client.getByText("Lia Bayani").first()).toBeVisible();
  expect(await visitor.cookies()).toEqual([]);

  await page.goto("/dashboard");
  await expect(page.getByTestId("proposal-row")).toContainText("Accepted");
  await expect(page.getByTestId("proposal-row")).toContainText("₱160,000");

  // Another studio on the same installation.
  const other = await browser.newContext();
  const stranger = await other.newPage();
  await signIn(stranger);
  await expect(stranger.getByTestId("proposal-row")).toHaveCount(0);
  for (const at of ["", "/edit", "/preview", "/print"]) {
    await stranger.goto(`/proposals/${id}${at}`);
    await expect(stranger.getByText("Hosted bakery site"), at).toHaveCount(0);
  }
  await stranger.goto("/settings");
  await expect(stranger.getByLabel("Email")).not.toHaveValue(email);
});

test("private pages need an account, and samples stay with the local store", async ({ page }) => {
  for (const path of PRIVATE) {
    await page.goto(path);
    await expect(page, path).toHaveURL(/\/sign-in$/);
  }
  expect((await page.request.get("/demo", { maxRedirects: 0 })).headers().location).toBe("/dashboard");

  const { email } = await newAccount(localStack());
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("wrong");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("That email and password don't match an account.")).toBeVisible();
  expect(await session(page.context())).toEqual([]);

  const account = await signIn(page);
  await page.goto("/settings");
  await expect(page.getByLabel("Email")).toHaveValue(account.email);
  await expect(page.getByText("Sample proposals")).toHaveCount(0);
});

test("signing out ends the session here and nowhere else", async ({ page, browser }) => {
  const account = await signIn(page);
  const cookies = await session(page.context());
  expect(cookies.length).toBeGreaterThan(0);
  expect(cookies.every((c) => c.httpOnly && c.sameSite === "Lax")).toBe(true);

  const elsewhere = await (await browser.newContext()).newPage();
  await signIn(elsewhere, account);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  expect(await session(page.context())).toEqual([]);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/sign-in$/);
  await expire(elsewhere.context());
  await elsewhere.goto("/dashboard");
  await expect(elsewhere).toHaveURL(/\/dashboard$/);
});

test("an expired session renews itself, even when several pages ask at once", async ({ page, context }) => {
  await signIn(page);
  await createDraft(page, "Long lunch");
  const editor = page.url();
  const before = await expire(context);
  const tabs = await Promise.all([1, 2, 3, 4].map(() => context.newPage()));
  const paths = ["/dashboard", "/settings", editor, "/dashboard"];
  const replies = await Promise.all(tabs.map((tab, i) => tab.goto(paths[i]!)));
  expect(replies.map((r) => r!.status())).toEqual([200, 200, 200, 200]);
  await expect(tabs[0]!.getByTestId("proposal-row")).toContainText("Long lunch");
  await expect(tabs[1]!.getByRole("heading", { name: "Settings" })).toBeVisible();
  await expect(tabs[2]!.getByLabel("Cover introduction")).toBeVisible();
  await expect(tabs[3]!.getByTestId("proposal-row")).toContainText("Long lunch");
  expect(decode(await session(context)).access_token).not.toBe(before.access_token);
  await tabs[1]!.goto("/dashboard");
  await expect(tabs[1]!.getByTestId("proposal-row")).toContainText("Long lunch");

  // And when the first thing to notice is an autosave.
  await expire(context);
  await page.getByLabel("Cover introduction").fill("Saved after renewal");
  await expect(page.getByTestId("save-state")).toHaveText("Saved");
  await page.reload();
  await expect(page.getByLabel("Cover introduction")).toHaveValue("Saved after renewal");
});

test("a forged session opens nothing", async ({ page, context }) => {
  await signIn(page);
  const real = decode(await session(context));
  const [head, body, signature] = String(real.access_token).split(".") as [string, string, string];
  const claims = JSON.parse(Buffer.from(body, "base64url").toString());
  const forged = `${head}.${Buffer.from(JSON.stringify({ ...claims, sub: crypto.randomUUID() })).toString("base64url")}.${signature}`;
  await write(context, { ...real, access_token: forged });
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/sign-in$/);
});

test("sign-in fits a small phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/sign-in");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await expect(page.getByLabel("Email")).toBeFocused();
});

// The session cookie is "base64-" plus encoded JSON, split into numbered parts when long.
interface Session { access_token: string; expires_at: number; [key: string]: unknown }
function decode(cookies: { name: string; value: string }[]): Session {
  const value = [...cookies].sort((a, b) => a.name.localeCompare(b.name)).map((c) => c.value).join("");
  return JSON.parse(Buffer.from(value.replace(/^base64-/, ""), "base64url").toString()) as Session;
}
async function write(context: BrowserContext, value: Session) {
  const [sample] = await session(context);
  await context.clearCookies({ name: new RegExp(`^${COOKIE}`) });
  const parts = `base64-${Buffer.from(JSON.stringify(value)).toString("base64url")}`.match(/.{1,3000}/g)!;
  await context.addCookies(parts.map((part, i) => ({ ...sample!, name: parts.length === 1 ? COOKIE : `${COOKIE}.${i}`, value: part })));
}
/** Makes the app believe the access token has run out, so it must use the refresh token. */
async function expire(context: BrowserContext): Promise<Session> {
  const current = decode(await session(context));
  await write(context, { ...current, expires_at: Math.floor(Date.now() / 1000) - 60 });
  return current;
}
