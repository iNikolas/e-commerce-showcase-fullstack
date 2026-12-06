import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { eq } from "drizzle-orm";
import { productsTable } from "shared/db";
import { e2eDb, resetAndSeedDb } from "../helpers/db";

async function expectNoHorizontalOverflow(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(() => {
        const overflowPx = Math.max(
          0,
          document.documentElement.scrollWidth - window.innerWidth,
        );
        const offenders =
          overflowPx > 0
            ? Array.from(document.querySelectorAll("*"))
                .filter(
                  (el) =>
                    el.getBoundingClientRect().right > window.innerWidth + 1,
                )
                .slice(0, 5)
                .map((el) => ({
                  tag: el.tagName.toLowerCase(),
                  right: Math.round(el.getBoundingClientRect().right),
                  text: el.textContent?.trim().slice(0, 35) ?? "",
                }))
            : [];
        return { overflowPx, offenders };
      }),
    )
    .toEqual({ overflowPx: 0, offenders: [] });
}

test.beforeEach(async () => {
  await resetAndSeedDb();
});

test("handles unknown customer lookup, out-of-stock guard, backorder checkout, and coupon mismatch recovery", async ({
  page,
}) => {
  await page.goto("/");

  // 1. Unknown customer lookup shows error alert and keeps Place Order disabled
  await page
    .getByPlaceholder("Enter customer email (e.g. alice@example.co.uk)")
    .fill("nonexistent@example.com");
  await page.getByRole("button", { name: "Lookup" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    'Customer with email "nonexistent@example.com" not found',
  );
  await expect(
    page.getByRole("button", { name: "Place Order" }),
  ).toBeDisabled();

  // 2. Select Alice and verify out-of-stock uncategorized item cannot be added,
  // while backorderable chair (0 in stock) can be added and increased
  await page.getByRole("button", { name: "Alice (GB · GBP)" }).click();

  const notebookCard = page.locator("div.rounded-box").filter({
    has: page.getByRole("heading", { name: "Hardcover Dot Notebook" }),
  });
  await expect(notebookCard.getByText("Out of stock")).toBeVisible();
  await expect(
    notebookCard.getByRole("button", { name: "Add" }),
  ).toBeDisabled();

  const chairCard = page.locator("div.rounded-box").filter({
    has: page.getByRole("heading", { name: "Ergonomic Mesh Chair" }),
  });
  await expect(chairCard.getByText("Backorderable (0 in stock)")).toBeVisible();
  await chairCard.getByRole("button", { name: "Add" }).click();
  await chairCard
    .getByRole("button", { name: "Increase Ergonomic Mesh Chair" })
    .click();

  // 3. Expired coupon OLD10 is disabled; apply valid FURNITURE15, then swap cart to electronics
  await expect(page.getByRole("button", { name: /OLD10/ })).toBeDisabled();

  await chairCard
    .getByRole("button", { name: "Decrease Ergonomic Mesh Chair" })
    .click();
  await chairCard
    .getByRole("button", { name: "Decrease Ergonomic Mesh Chair" })
    .click();

  const plugCard = page.locator("div.rounded-box").filter({
    has: page.getByRole("heading", { name: "UK Smart Power Strip" }),
  });
  await plugCard.getByRole("button", { name: "Add" }).click();
  await page.getByRole("button", { name: /FURNITURE15/ }).click();

  await expect(
    page.getByText(
      'Coupon "FURNITURE15" is not eligible for any items in this order',
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Place Order" }),
  ).toBeDisabled();

  // Recover via "Remove coupon", switch back to backorderable chair, and submit order
  await page.getByRole("button", { name: "Remove coupon" }).click();
  await plugCard
    .getByRole("button", { name: "Decrease UK Smart Power Strip" })
    .click();
  await chairCard.getByRole("button", { name: "Add" }).click();

  await expect(page.getByRole("button", { name: "Place Order" })).toBeEnabled();
  await page.getByRole("button", { name: "Place Order" }).click();
  await expect(page).toHaveURL(/\/orders\/[0-9a-f-]{36}$/);

  const [chairAfterOrder] = await e2eDb
    .select()
    .from(productsTable)
    .where(eq(productsTable.id, "prod_chair_1"));
  expect(chairAfterOrder.inStock).toBe(-1);
});

test("maintains usable checkout and order detail layout on a mobile viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");

  await page.getByRole("button", { name: "Liam (IE · EUR)" }).click();
  const monitorCard = page.locator("div.rounded-box").filter({
    has: page.getByRole("heading", { name: "27-inch 4K IPS Monitor" }),
  });
  await monitorCard.getByRole("button", { name: "Add" }).click();

  await expectNoHorizontalOverflow(page);

  const placeOrderBtn = page.getByRole("button", { name: "Place Order" });
  await placeOrderBtn.scrollIntoViewIfNeeded();
  await expect(placeOrderBtn).toBeVisible();
  await placeOrderBtn.click();

  await expect(page).toHaveURL(/\/orders\/[0-9a-f-]{36}$/);
  await expect(
    page.getByRole("button", { name: "Simulate Payment Success" }),
  ).toBeVisible();

  await expectNoHorizontalOverflow(page);
});
