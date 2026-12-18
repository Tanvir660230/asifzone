import { test, expect, type Page } from "@playwright/test";

// ERP v2 wave 3: Home shows the work of the person holding the phone — Everything, Calls, Packing or Money — and remembers
// the choice on that device. Read-only: it only opens Home and switches the view.

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";
const NAV = { timeout: 90_000, waitUntil: "domcontentloaded" as const };
const SHOTS = process.env.ADMIN_SHOTS;

async function login(page: Page) {
  await page.goto("/admin/login", NAV);
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(adminPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard/, NAV);
}

test("Home switches between everything, calls, packing and money, and remembers it", async ({ page }, info) => {
  test.setTimeout(180_000);
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message.split("\n")[0]!));
  await login(page);

  const switcher = page.getByRole("group", { name: "Show work for" });
  await expect(switcher).toBeVisible({ timeout: 30_000 });
  const step = (id: string) => page.getByTestId(`work-step-${id}`);

  // The owner sees everything: the whole work line, then the figures.
  await page.getByTestId("home-focus-all").click();
  await expect(step("confirm")).toBeVisible();
  await expect(step("returns")).toBeVisible();
  await expect(page.getByRole("region", { name: "Today", exact: true })).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-home-all.png`, fullPage: true });

  // A caller: only the call step, and their other call lists.
  await page.getByTestId("home-focus-calls").click();
  await expect(step("confirm")).toBeVisible();
  await expect(step("pack")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Missed calls/ })).toBeVisible();
  await expect(page.getByRole("region", { name: "Today", exact: true })).toHaveCount(0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-home-calls.png`, fullPage: true });

  // A packer: book, pack, hand over, returns.
  await page.getByTestId("home-focus-packing").click();
  await expect(step("pack")).toBeVisible();
  await expect(step("confirm")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Dispatch scan/ })).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-home-packing.png`, fullPage: true });

  // The choice stays on this device.
  await page.reload(NAV);
  await expect(page.getByTestId("home-focus-packing")).toHaveAttribute("aria-pressed", "true", { timeout: 30_000 });
  await expect(step("pack")).toBeVisible();

  // Money: no order work line.
  await page.getByTestId("home-focus-money").click();
  await expect(step("pack")).toHaveCount(0);
  await expect(step("confirm")).toHaveCount(0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-home-money.png`, fullPage: true });

  // Leave the device as it was found.
  await page.getByTestId("home-focus-all").click();
  expect(crashes, crashes.join(" | ")).toEqual([]);
});
