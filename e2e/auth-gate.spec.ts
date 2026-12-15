import { expect, test, type Page } from "@playwright/test";

/**
 * E2E smoke tests for the authentication gate (US-1 AC2, #27 CI stage).
 *
 * They need no Google sign-in and no seeded data, so they prove the built app
 * starts and enforces sign-in in a real browser. The full user flow is #28's.
 */

/**
 * The sign-in page streams its form inside <Suspense>, so while it loads the DOM
 * briefly holds the disabled fallback form and React's hidden streamed copy,
 * all with the same hidden `callbackUrl` input. Scope to the page's <main> and
 * to the form whose button is enabled (the real, resolved form), and require
 * that it is the only sign-in form there, so no other form goes unchecked.
 */
async function expectSignInCallbackUrl(page: Page, expected: string) {
  const main = page.getByRole("main");
  const form = main.locator("form").filter({
    has: page.getByRole("button", { name: "Continue with Google", disabled: false }),
  });

  await expect(form).toHaveCount(1);
  await expect(main.locator("form")).toHaveCount(1);
  await expect(form.locator('input[name="callbackUrl"]')).toHaveValue(expected);
}

test("an unauthenticated visitor is sent to sign-in with the return path kept", async ({ page }) => {
  await page.goto("/communities");

  await expect(page).toHaveURL(/\/sign-in\?callbackUrl=%2Fcommunities$/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeEnabled();
  await expectSignInCallbackUrl(page, "/communities");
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

  await expectSignInCallbackUrl(page, "/communities");
});
