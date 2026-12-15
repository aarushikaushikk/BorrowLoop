import { expect, test } from "@playwright/test";

/**
 * E2E smoke tests for the authentication gate (US-1 AC2, #27 CI stage).
 *
 * They need no Google sign-in and no seeded data, so they prove the built app
 * starts and enforces sign-in in a real browser. The full user flow is #28's.
 */

test("an unauthenticated visitor is sent to sign-in with the return path kept", async ({ page }) => {
  await page.goto("/communities");

  await expect(page).toHaveURL(/\/sign-in\?callbackUrl=%2Fcommunities$/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeEnabled();
  await expect(page.locator('input[name="callbackUrl"]')).toHaveValue("/communities");
});

test("a forged session cookie doesn't open a community page", async ({ context, page }) => {
  await context.addCookies([
    { name: "authjs.session-token", value: "forged-not-a-real-session", url: "http://localhost:3100" },
  ]);

  await page.goto("/c/e2e-community/admin");

  await expect(page).toHaveURL(/\/sign-in\?callbackUrl=/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("sign-in ignores an off-site callbackUrl", async ({ page }) => {
  await page.goto("/sign-in?callbackUrl=https%3A%2F%2Fevil.example%2Fsteal");

  await expect(page.locator('input[name="callbackUrl"]')).toHaveValue("/communities");
});
