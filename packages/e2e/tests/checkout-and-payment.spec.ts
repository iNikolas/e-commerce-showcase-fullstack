import { expect, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { customersTable, productsTable } from "shared/db";
import { closeE2eDb, e2eDb, resetAndSeedDb } from "../helpers/db";

test.beforeEach(async () => {
  await resetAndSeedDb();
});

test("checkout with category coupon, currency guard, failed-to-paid retry, email retry, and full refund", async ({
  page,
}) => {
  await page.goto("/");

  // 1. Select Alice (GB, GBP, 20% VAT)
  await page.getByRole("button", { name: "Alice (GB · GBP)" }).click();
  await expect(
    page.getByRole("main").getByText("Alice Thompson"),
  ).toBeVisible();
  await expect(page.getByText("GB · 20% VAT")).toBeVisible();

  // 2. Add Standing Desk Pro (£450) + UK Smart Power Strip (£35)
  const deskCard = page
    .locator("div.rounded-box")
    .filter({ has: page.getByRole("heading", { name: "Standing Desk Pro" }) });
  await deskCard.getByRole("button", { name: "Add" }).click();

  const plugCard = page.locator("div.rounded-box").filter({
    has: page.getByRole("heading", { name: "UK Smart Power Strip" }),
  });
  await plugCard.getByRole("button", { name: "Add" }).click();

  // 3. Switch to Liam (IE, EUR) -> verify GBP-only item blocks Place Order
  await page.getByRole("button", { name: "Liam (IE · EUR)" }).click();
  await expect(
    page.getByText(
      "Remove items unavailable in EUR before placing this order.",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Place Order" }),
  ).toBeDisabled();

  // 4. Switch back to Alice, apply FURNITURE15 (15% on desk only), verify totals
  // Desk £450 (-£67.50) + Plug £35 = £417.50 taxable + 20% VAT (£83.50) = £501.00
  await page.getByRole("button", { name: "Alice (GB · GBP)" }).click();
  await page.getByRole("button", { name: /FURNITURE15/ }).click();

  const summary = page.locator("aside");
  await expect(summary).toContainText("£485.00");
  await expect(summary).toContainText("-£67.50");
  await expect(summary).toContainText("£83.50");
  await expect(summary).toContainText("£501.00");

  // 5. Place order and confirm redirect to /orders/[id]
  await page.getByRole("button", { name: "Place Order" }).click();
  await expect(page).toHaveURL(/\/orders\/[0-9a-f-]{36}$/);

  // Verify stock was deducted in Postgres
  const [deskAfterCreate] = await e2eDb
    .select()
    .from(productsTable)
    .where(eq(productsTable.id, "prod_desk_1"));
  expect(deskAfterCreate.inStock).toBe(4);

  // 6. Simulate payment failure -> retry remains available
  await page.getByRole("button", { name: "Simulate Payment Failure" }).click();
  await expect(
    page.getByText("The previous payment attempt failed."),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Simulate Payment Success" }),
  ).toBeEnabled();

  // 7. Retry with payment success -> confirmed immediately, email retries to SENT
  await page.getByRole("button", { name: "Simulate Payment Success" }).click();
  await expect(page.getByText("CONFIRMED", { exact: true })).toBeVisible();
  await expect(page.getByText("PAID", { exact: true })).toBeVisible();

  // Live polling picks up BullMQ retry (attempt 1 fails transiently, attempt 2 succeeds after 2s)
  const emailSection = page.locator("section").filter({
    has: page.getByRole("heading", { name: "Email Notifications" }),
  });
  await expect(emailSection.getByText("SENT", { exact: true })).toBeVisible({
    timeout: 12_000,
  });
  await expect(emailSection.getByText("Attempts: 2")).toBeVisible();

  // Verify customer completedOrdersCount incremented in Postgres
  const [alice] = await e2eDb
    .select()
    .from(customersTable)
    .where(eq(customersTable.id, "cust_uk_1"));
  expect(alice.completedOrdersCount).toBe(3);

  // 8. Request full refund -> status flips to REFUNDED and stock returns to 5
  await page.getByRole("button", { name: "Request Full Refund" }).click();
  await expect(
    page.getByText(
      "This order was fully refunded and all item quantities were restored to inventory.",
    ),
  ).toBeVisible();

  const [deskAfterRefund] = await e2eDb
    .select()
    .from(productsTable)
    .where(eq(productsTable.id, "prod_desk_1"));
  expect(deskAfterRefund.inStock).toBe(5);
});
