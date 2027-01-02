import { test, expect } from "@playwright/test";

// On a slow connection the sign-in page is readable before its own code arrives. Pressing the button then made the browser
// send the form itself: the page reloaded and what was typed was gone. The button waits until it can really sign in.
for (const path of ["/admin/login", "/account/login"]) {
  test(`${path}: the button waits for the page to be ready`, async ({ page }) => {
    test.setTimeout(180_000);
    let release = () => {};
    const held = new Promise<void>((done) => (release = done));
    await page.route(/\/_next\/static\/.*\.js/, async (r) => {
      await held;
      await r.continue();
    });
    await page.goto(path, { timeout: 90_000, waitUntil: "commit" });
    const button = page.locator('form:has(input[type="password"]) button[type="submit"]');
    await expect(button).toBeDisabled({ timeout: 60_000 });
    release();
    await expect(button).toBeEnabled({ timeout: 90_000 });
  });
}
