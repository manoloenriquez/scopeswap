import { expect, test } from "@playwright/test";
import { createDraft } from "./helpers";

test("search, filter, duplicate, archive and delete", async ({ page }) => {
  await createDraft(page, "Zebra crossing");
  await page.goto("/dashboard");
  const rows = page.getByTestId("proposal-row");
  await page.keyboard.press("/");
  await page.getByRole("searchbox").fill("zebra");
  await expect(rows).toHaveCount(1);
  await page.getByRole("button", { name: "Actions for Zebra crossing" }).click();
  await page.getByRole("menuitem", { name: "Duplicate" }).click();
  await expect(rows).toHaveCount(2);

  await page.getByRole("button", { name: "Actions for Zebra crossing (copy)" }).click();
  await page.getByRole("menuitem", { name: "Archive" }).click();
  await expect(rows).toHaveCount(1);
  await page.getByRole("button", { name: /^Archived/ }).click();
  await expect(rows).toHaveCount(1);
  await page.getByRole("button", { name: "Actions for Zebra crossing (copy)" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete proposal" }).click();
  await expect(rows).toHaveCount(0);
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.getByRole("searchbox").fill("no such thing");
  await expect(page.getByText("No proposals match")).toBeVisible();
});

test("accepted proposals offer a revision, not deletion", async ({ page }) => {
  await page.goto("/dashboard");
  await page.getByRole("link", { name: "Habi Republic online store" }).first().click();
  await expect(page.getByTestId("acceptance")).toContainText("Accepted by Tala Magsino");
  await page.getByRole("button", { name: "More actions" }).click();
  await expect(page.getByRole("menuitem", { name: "Archive" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Delete" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "New revision" }).click();
  await expect(page.getByText("Your client keeps seeing the accepted version until you publish.")).toBeVisible();
});

test("private pages are refused to other hosts, public links are not", async ({ request }) => {
  const outside = { "x-forwarded-for": "203.0.113.9" };
  for (const path of ["/dashboard", "/settings"]) {
    const response = await request.get(path, { headers: outside });
    const body = await response.text();
    expect(body).toContain("This workspace is private");
    expect(body).not.toContain("Habi Republic");
  }
  const page = await request.get("/demo", { headers: outside });
  expect(page.status()).toBe(200);
  const html = await page.text();
  expect(html).toContain("Isla Appliances website redesign");
  for (const secret of ["ceiling near", "paolo@isla.example", "internalNotes", "Service booking is the item"]) expect(html).not.toContain(secret);
  expect(page.headers()["referrer-policy"]).toBe("no-referrer");
  expect(page.headers()["x-robots-tag"]).toContain("noindex");
  expect((await request.get("/p/not-a-real-link-not-a-real-link")).status()).toBe(404);
});
