import { expect, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { customersTable, productsTable } from "shared/db";
import { closeE2eDb, e2eDb, resetAndSeedDb } from "../helpers/db";

test.beforeEach(async () => {
  await resetAndSeedDb();
});

test("unpaid order expires via BullMQ worker, restores stock, and appears on /orders", async ({
  page,
}) => {
  await page.goto("/");

  // Select Liam (IE, EUR, 23% VAT) and add Standing Desk Pro (€520 + 23% VAT = €639.60)
  await page.getByRole("button", { name: "Liam (IE · EUR)" }).click();
  const deskCard = page
    .locator("div.rounded-box")
    .filter({ has: page.getByRole("heading", { name: "Standing Desk Pro" }) });
  await deskCard.getByRole("button", { name: "Add" }).click();

  await expect(page.locator("aside")).toContainText("€639.60");
  await page.getByRole("button", { name: "Place Order" }).click();
  await expect(page).toHaveURL(/\/orders\/[0-9a-f-]{36}$/);

  // Confirm initial stock reservation
  const [deskReserved] = await e2eDb
    .select()
    .from(productsTable)
    .where(eq(productsTable.id, "prod_desk_1"));
  expect(deskReserved.inStock).toBe(4);

  // Wait for 6s delayed BullMQ expiration job + UI polling to update automatically
  await expect(
    page.getByText("This order expired after its payment window elapsed."),
  ).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("CANCELLED", { exact: true })).toBeVisible();
  await expect(page.getByText("EXPIRED", { exact: true })).toBeVisible();

  // Verify stock restored and abandonedOrdersCount incremented in Postgres
  const [deskRestored] = await e2eDb
    .select()
    .from(productsTable)
    .where(eq(productsTable.id, "prod_desk_1"));
  expect(deskRestored.inStock).toBe(5);

  const [liam] = await e2eDb
    .select()
    .from(customersTable)
    .where(eq(customersTable.id, "cust_ie_1"));
  expect(liam.abandonedOrdersCount).toBe(2);

  // Verify the order appears in the /orders overview table
  await page.getByRole("link", { name: "All Orders" }).click();
  await expect(page).toHaveURL("/orders");

  const row = page.locator("tbody tr").first();
  await expect(row).toContainText("Liam O'Connor");
  await expect(row).toContainText("CANCELLED");
  await expect(row).toContainText("EXPIRED");
  await expect(row).toContainText("€639.60");
});
