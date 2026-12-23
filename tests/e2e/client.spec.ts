import { expect, test } from "@playwright/test";
import { publishProposal, toggleItem, total } from "./helpers";

test("the sample link shows real tradeoffs", async ({ page }) => {
  await page.goto("/demo");
  await expect(page).toHaveURL(/\/p\/[A-Za-z0-9_-]{32}$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Isla Appliances website redesign");

  // Filipino edition needs the editorial workspace, so the essential editor is swapped out.
  await page.getByRole("radio", { name: /Essential editor/ }).check({ force: true });
  await toggleItem(page, "Filipino language edition");
  await expect(page.getByText(/Replaced Essential editor/)).toBeVisible();
  await expect(page.getByRole("radio", { name: /Editorial workspace/ })).toBeChecked();
  const withFilipino = await total(page).textContent();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("radio", { name: /Essential editor/ })).toBeChecked();
  await expect(total(page)).not.toHaveText(withFilipino!);

  await page.getByRole("button", { name: "Details for Side-by-side comparison" }).click();
  await expect(page.getByText("shareable link so a household can decide together")).toBeVisible();

  await page.getByLabel("Maximum budget").fill("700,000");
  for (const plan of ["essential", "recommended", "maximum"]) await expect(page.getByTestId(`plan-${plan}`)).toBeVisible();
  await page.getByTestId("plan-recommended").getByRole("button", { name: /Why these items/ }).click();
  await expect(page.getByText("Nice to have, so left out to protect the budget").first()).toBeVisible();

  await page.getByRole("button", { name: "Save option" }).click();
  await page.getByRole("button", { name: "Compare" }).click();
  const table = page.getByRole("dialog").getByRole("table");
  await expect(table).toContainText("Recommended");
  await expect(table).toContainText("Studio's suggestion");
  await page.getByRole("button", { name: "Use this (Recommended)" }).click();
  await expect(page.getByTestId("plan-recommended").getByRole("button", { name: "In use" })).toBeDisabled();
});

test("an impossible budget is explained, not hidden", async ({ page }) => {
  await page.goto("/demo");
  await page.getByLabel("Maximum budget").fill("50000");
  await expect(page.getByText(/The smallest version of this project is ₱/)).toBeVisible();
  await page.getByRole("button", { name: "Use the smallest version" }).click();
  await expect(page.getByRole("complementary").getByText(/over your budget/)).toBeVisible();
  await page.getByLabel("Maximum budget").fill("lots");
  await expect(page.getByText("Enter an amount, such as 500,000.")).toBeVisible();
});

test("a client can propose a configuration, and the studio can revise from it", async ({ page, context }) => {
  const { path, id } = await publishProposal(page, "Farm shop");
  const client = await context.newPage();
  await client.goto(path);
  await toggleItem(client, "Online checkout");
  await client.getByRole("button", { name: /^Send to/ }).click();
  await client.getByLabel("Your full name").fill("Nena Farms");
  await client.getByLabel("Message").fill("Can checkout come first?");
  await client.getByRole("button", { name: "Send configuration" }).click();
  await expect(client.getByText(/They can see this exact configuration/)).toBeVisible();

  await page.goto(`/proposals/${id}`);
  await expect(page.getByText("Can checkout come first?")).toBeVisible();
  await expect(page.getByText("Added Online checkout.")).toBeVisible();
  await page.getByRole("button", { name: "Revise from this" }).click();
  await expect(page).toHaveURL(/\/edit$/);
  await page.getByRole("tab", { name: /Scope/ }).click();
  await expect(page.getByLabel("Inclusion of Online checkout")).toHaveValue("suggested");
});

test("a client can decline with a reason", async ({ page, context }) => {
  const { path } = await publishProposal(page, "Not this year");
  const client = await context.newPage();
  await client.goto(path);
  await client.getByRole("button", { name: "Decline" }).click();
  await client.getByLabel("Your full name").fill("Oscar Lim");
  await client.getByLabel("Reason").fill("Budget moved to next year");
  await client.getByRole("button", { name: "Decline proposal" }).click();
  await expect(client.getByText("This proposal was declined.")).toBeVisible();
  await expect(client.getByRole("button", { name: "Review and accept" })).toHaveCount(0);
  await page.goto("/dashboard");
  await expect(page.getByTestId("proposal-row").filter({ hasText: "Not this year" })).toContainText("Declined");
});

test("the PDF page prints the chosen configuration", async ({ page, context }) => {
  await page.goto("/demo");
  await toggleItem(page, "Service booking");
  const expected = (await total(page).textContent())!;
  const [print] = await Promise.all([context.waitForEvent("page"), page.getByRole("link", { name: "Save as PDF" }).click()]);
  await expect(print.getByTestId("record-total")).toHaveText(expected);
  await expect(print.getByText("Service booking", { exact: false }).first()).toBeVisible();
  const pdf = await print.pdf({ format: "A4" });
  expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  expect(pdf.length).toBeGreaterThan(20_000);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("the summary bar follows, opens and never overflows", async ({ page }) => {
    await page.goto("/demo");
    const bar = page.getByTestId("total-mobile");
    await expect(bar).toBeInViewport();
    const before = await bar.locator(".sr-only").textContent();
    await page.getByRole("checkbox", { name: /^Guided product finder/ }).click();
    await expect(bar.locator(".sr-only")).not.toHaveText(before!);
    await page.getByRole("button", { name: "Review", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Your project" })).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: "Review and accept" }).click();
    await expect(page.getByRole("dialog", { name: "Accept this configuration" })).toBeVisible();
    await page.keyboard.press("Escape");
    for (const path of ["/demo", "/dashboard", "/settings"]) {
      await page.goto(path);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), path).toBeLessThanOrEqual(0);
    }
  });
});
