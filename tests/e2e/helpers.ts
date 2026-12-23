import { expect, type Page } from "@playwright/test";

/** Creates and publishes a small proposal of its own, so tests never share state. */
export async function publishProposal(page: Page, title: string): Promise<{ path: string; id: string }> {
  await createDraft(page, title);
  await page.getByRole("tab", { name: /Scope/ }).click();
  await addDeliverable(page, "Website design", "100,000", "40", "required");
  await addDeliverable(page, "Product catalog", "60,000", "30", "suggested");
  await addDeliverable(page, "Online checkout", "80,000", "30", "optional");
  await page.getByRole("button", { name: "Edit details for Online checkout" }).click();
  await page.getByLabel("Needs", { exact: true }).selectOption({ label: "Product catalog" });
  await expect(page.getByTestId("save-state")).toHaveText("Saved");
  const path = await publish(page, 1);
  return { path, id: page.url().match(/proposals\/([^/]+)/)![1]! };
}

export async function createDraft(page: Page, title: string) {
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "New proposal" }).click();
  await page.getByLabel("Project title").fill(title);
  await page.getByLabel("Client", { exact: true }).fill("Bayani Foods");
  await page.getByRole("button", { name: "Create proposal" }).click();
  await expect(page).toHaveURL(/\/proposals\/[^/]+\/edit$/);
}

export async function addDeliverable(page: Page, title: string, price: string, hours: string, inclusion: "required" | "suggested" | "optional") {
  await page.getByRole("button", { name: /Add deliverable/ }).first().click();
  const row = page.getByTestId("deliverable-row").last();
  await row.getByLabel("Deliverable title").fill(title);
  await row.getByLabel(/^Price of/).fill(price);
  await row.getByLabel(/^Effort for/).fill(hours);
  await row.getByLabel(/^Inclusion of/).selectOption(inclusion);
}

export async function publish(page: Page, version: number): Promise<string> {
  await page.getByRole("button", { name: "Publish", exact: true }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(dialog.getByText(`Version ${version} is live`)).toBeVisible();
  const path = await dialog.getByTestId("share-path").inputValue();
  await dialog.getByRole("button", { name: "Close" }).click();
  return path;
}

export const total = (page: Page) => page.getByTestId("total").locator(".sr-only");
export const toggleItem = (page: Page, name: string) => page.getByRole("main").getByRole("checkbox", { name: new RegExp(`^${name}`) }).click();
