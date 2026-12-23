import { expect, test } from "@playwright/test";

/** Settings are shared by the whole workspace, so this file is the only one that changes them. */
test("settings validate, persist and accept a logo", async ({ page }) => {
  await page.goto("/settings");
  await page.getByLabel("Email").fill("not-an-email");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Enter a valid email address")).toBeVisible();
  await page.getByLabel("Email").fill("mara@habagat.example");
  await page.getByLabel("Role").fill("Principal designer");
  await page.getByLabel("Logo file").setInputFiles({ name: "notes.png", mimeType: "image/png", buffer: Buffer.from("not an image") });
  await expect(page.getByText("That file couldn't be read as an image.")).toBeVisible();
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  await page.getByLabel("Logo file").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: png });
  await expect(page.getByRole("img", { name: "Habagat Studio logo" })).toBeVisible();
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Settings saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Role")).toHaveValue("Principal designer");
  await expect(page.getByRole("img", { name: "Habagat Studio logo" })).toBeVisible();
  await page.getByRole("button", { name: "Remove" }).click();
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Settings saved.")).toBeVisible();
});
