import { expect, test } from "@playwright/test";
import { addDeliverable, createDraft, publish, publishProposal, toggleItem, total } from "./helpers";

test("a proposal goes from idea to accepted, and stays that way", async ({ page, context }) => {
  const { path, id } = await publishProposal(page, "Bakery ordering site");

  const client = await context.newPage();
  await client.goto(path);
  await expect(client.getByRole("heading", { level: 1, name: "Bakery ordering site" })).toBeVisible();
  await expect(total(client)).toHaveText("₱160,000");
  const before = await client.getByTestId("delivery").textContent();

  // Removing the catalog, then choosing checkout, brings the catalog back and says why.
  await toggleItem(client, "Product catalog");
  await expect(total(client)).toHaveText("₱100,000");
  await expect(client.getByTestId("delivery")).not.toHaveText(before!);
  await toggleItem(client, "Online checkout");
  await expect(total(client)).toHaveText("₱240,000");
  await expect(client.getByText("Also added Product catalog, which it needs.")).toBeVisible();

  // A budget produces plans, and one can be applied.
  await client.getByLabel("Maximum budget").fill("180000");
  await expect(client.getByTestId("plan-essential")).toContainText("₱100,000");
  await client.getByRole("button", { name: "Use Essential" }).click();
  await expect(total(client)).toHaveText("₱100,000");
  await expect(client.getByTestId("item-" + (await itemId(client, "Product catalog")))).toHaveAttribute("data-selected", "false");
  await toggleItem(client, "Product catalog");

  // The choice survives a reload before anything is decided.
  await client.reload();
  await expect(total(client)).toHaveText("₱160,000");
  await expect(client.getByLabel("Maximum budget")).toHaveValue("180,000");
  await expect.poll(async () => { await page.goto(`/proposals/${id}`); return page.getByRole("main").getByText("Viewed", { exact: true }).count(); }).toBeGreaterThan(0);

  await client.getByRole("button", { name: "Review and accept" }).click();
  const dialog = client.getByRole("dialog");
  await dialog.getByLabel("Your full name").fill("Lia Bayani");
  await dialog.getByRole("button", { name: "Accept proposal" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Tick the box");
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Accept proposal" }).click();
  await expect(client.getByTestId("acceptance-record")).toContainText("Accepted by Lia Bayani");
  await expect(client.getByTestId("record-total")).toHaveText("₱160,000");
  await expect(client.getByRole("button", { name: "Review and accept" })).toHaveCount(0);

  // The studio sees it, and it is still there after a reload.
  await page.goto("/dashboard");
  const row = page.getByTestId("proposal-row").filter({ hasText: "Bakery ordering site" });
  await expect(row).toContainText("Accepted");
  await expect(row).toContainText("₱160,000");
  await row.getByRole("link", { name: "Bakery ordering site" }).click();
  await expect(page.getByTestId("acceptance")).toContainText("Lia Bayani");
  await page.reload();
  await expect(page.getByTestId("record-total")).toHaveText("₱160,000");
  await page.goto(`/proposals/${id}/edit`);
  await expect(page).toHaveURL(new RegExp(`/proposals/${id}$`));
});

const itemId = async (page: import("@playwright/test").Page, name: string) =>
  (await page.locator('[data-testid^="item-"]').filter({ hasText: name }).first().getAttribute("data-testid"))!.replace("item-", "");

test("an old tab cannot accept after a new version is published", async ({ page, context }) => {
  const { path } = await publishProposal(page, "Clinic portal");
  const client = await context.newPage();
  await client.goto(path);
  await client.getByRole("button", { name: "Review and accept" }).click();

  await page.getByRole("tab", { name: /Basics/ }).click();
  await page.getByLabel("Project title").fill("Clinic portal, phase one");
  await expect(page.getByTestId("save-state")).toHaveText("Saved");
  expect(await publish(page, 2)).toBe(path);

  await client.getByLabel("Your full name").fill("Dr. Cruz");
  await client.getByRole("dialog").getByRole("checkbox").check();
  await client.getByRole("button", { name: "Accept proposal" }).click();
  await expect(client.getByRole("alert").filter({ hasText: "newer version" })).toBeVisible();
  await client.getByRole("button", { name: "Reload" }).click();
  await expect(client.getByRole("heading", { level: 1 })).toHaveText("Clinic portal, phase one");
});

test("edits autosave, reorder by keyboard and survive a reload", async ({ page }) => {
  await createDraft(page, "Autosave check");
  await page.getByRole("tab", { name: /Scope/ }).click();
  await addDeliverable(page, "First", "1,000", "8", "required");
  await addDeliverable(page, "Second", "2,000.50", "4.5", "optional");
  const titles = () => page.getByLabel("Deliverable title").evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));

  await page.getByRole("button", { name: "Actions for Second" }).click();
  await page.getByRole("menuitem", { name: "Move up" }).click();
  expect(await titles()).toEqual(["Second", "First"]);

  await page.getByRole("button", { name: "Reorder Second" }).focus();
  await page.keyboard.press("Space");
  await expect(page.getByText("Picked up Second.")).toBeAttached();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByText("Second is over First.")).toBeAttached();
  await page.keyboard.press("Space");
  await expect.poll(titles).toEqual(["First", "Second"]);

  // And with the pointer.
  const from = (await page.getByRole("button", { name: "Reorder Second" }).boundingBox())!;
  const to = (await page.getByRole("button", { name: "Reorder First" }).boundingBox())!;
  await page.mouse.move(from.x + 10, from.y + 10);
  await page.mouse.down();
  await page.mouse.move(to.x + 10, to.y + 12, { steps: 8 });
  await page.mouse.up();
  await expect.poll(titles).toEqual(["Second", "First"]);

  await page.getByRole("button", { name: "Actions for First" }).click();
  await page.getByRole("menuitem", { name: "Duplicate" }).click();
  await page.getByRole("button", { name: "Actions for First (copy)" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(titles).toEqual(["Second", "First", "First (copy)"]);

  await expect(page.getByTestId("save-state")).toHaveText("Saved");
  await page.reload();
  await page.getByRole("tab", { name: /Scope/ }).click();
  expect(await titles()).toEqual(["Second", "First", "First (copy)"]);
  await expect(page.getByLabel("Price of Second")).toHaveValue("2,000.50");
  await expect(page.getByLabel("Effort for Second, in hours")).toHaveValue("4.5");
});

test("publishing is blocked until problems are fixed, and loops cannot be made", async ({ page }) => {
  await createDraft(page, "Checks");
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await page.getByRole("button", { name: /Add at least one deliverable/ }).click();
  await expect(page.getByRole("tab", { name: /Scope/ })).toHaveAttribute("data-state", "active");
  await addDeliverable(page, "Alpha", "10", "1", "optional");
  await addDeliverable(page, "Beta", "10", "1", "optional");
  await page.getByRole("button", { name: "Edit details for Beta" }).click();
  await page.getByLabel("Needs", { exact: true }).selectOption({ label: "Alpha" });
  await page.getByRole("button", { name: "Edit details for Alpha" }).click();
  await expect(page.getByRole("option", { name: "Beta (would create a loop)" })).toBeDisabled();
  await page.getByRole("tab", { name: /Payments/ }).click();
  await page.getByLabel("Share for Kickoff").fill("30");
  await expect(page.getByText("20% still to assign.")).toBeVisible();
  await page.getByRole("button", { name: "Split evenly" }).click();
  await expect(page.getByText("Shares total 100%.")).toBeVisible();
});

test("two tabs editing one proposal do not overwrite each other", async ({ page, context }) => {
  await createDraft(page, "Shared draft");
  const other = await context.newPage();
  await other.goto(page.url());
  await page.getByLabel("Cover introduction").fill("Written in the first tab");
  await expect(page.getByTestId("save-state")).toHaveText("Saved");
  await other.getByLabel("Cover introduction").fill("Written in the second tab");
  await expect(other.getByText("changed in another tab")).toBeVisible();
  // Unsaved work is never dropped quietly.
  await other.getByRole("link", { name: "Settings" }).click();
  const leaving = other.getByRole("dialog", { name: "Leave without saving?" });
  await leaving.getByRole("button", { name: "Keep editing" }).click();
  await expect(other.getByLabel("Cover introduction")).toHaveValue("Written in the second tab");
  await other.getByRole("link", { name: "Settings" }).click();
  await leaving.getByRole("button", { name: "Leave without saving" }).click();
  await expect(other).toHaveURL(/\/settings$/);
  await page.reload();
  await expect(page.getByLabel("Cover introduction")).toHaveValue("Written in the first tab");
});

test("following a link mid-sentence saves first", async ({ page }) => {
  await createDraft(page, "Quick exit");
  const editor = page.url();
  await page.getByLabel("Cover introduction").fill("Typed just before leaving");
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await page.goto(editor);
  await expect(page.getByLabel("Cover introduction")).toHaveValue("Typed just before leaving");
});

test("changes the studio had not published survive an acceptance", async ({ page, context }) => {
  const { path, id } = await publishProposal(page, "Kept changes");
  await page.goto(`/proposals/${id}/edit`);
  await page.getByLabel("Cover introduction").fill("An idea for phase two");
  await expect(page.getByTestId("save-state")).toHaveText("Saved");

  const client = await context.newPage();
  await client.goto(path);
  await client.getByRole("button", { name: "Review and accept" }).first().click();
  await client.getByLabel("Your full name").fill("Rosa Bayani");
  await client.getByRole("checkbox", { name: /I accept/ }).check();
  await client.getByRole("button", { name: "Accept proposal" }).click();
  await expect(client.getByText("The project is confirmed")).toBeVisible();
  await expect(client.getByText("An idea for phase two")).toHaveCount(0);

  await page.goto(`/proposals/${id}`);
  await expect(page.getByRole("heading", { name: "You had unpublished changes" })).toBeVisible();
  await page.getByRole("button", { name: "Continue those changes" }).click();
  await expect(page.getByLabel("Cover introduction")).toHaveValue("An idea for phase two");
});
