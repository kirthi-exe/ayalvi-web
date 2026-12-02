import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
test("reviewer page and gateway deny signed-out requests", async ({
  page,
  request,
}) => {
  const response = await request.post("/admin/verifications/review", {
    data: { action: "list" },
    headers: { origin: "http://localhost:3100" },
  });
  expect(response.status()).toBe(401);
  expect(await response.text()).not.toContain("signed_url");
  await page.goto("/admin/verifications");
  await expect(page).toHaveURL(/\/admin\/verifications\/login$/);
});
test("reviewer signs in and processes a synthetic queue with keyboard controls", async ({
  page,
  request,
}, testInfo) => {
  await request.post("http://127.0.0.1:3101/testing/reset-reviews");
  if (testInfo.project.name === "desktop")
    await page.setViewportSize({ width: 1440, height: 1080 });
  await page.goto("/admin/verifications/login");
  await page.getByLabel("Email", { exact: true }).fill("reviewer@example.test");
  await page
    .getByLabel("Password", { exact: true })
    .fill("reviewer-fixture-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/verifications\/mfa$/);
  const cookieValues = JSON.stringify(await page.context().cookies());
  expect(cookieValues).not.toContain("fixture-refresh");
  expect(await page.locator("video").count()).toBe(0);
  const context = await page.locator('input[name="context"]').inputValue();
  const denied = await page.request.post("/admin/verifications/review", {
    data: { action: "list" },
    headers: { origin: "http://localhost:3100", "x-reviewer-context": context },
  });
  expect(denied.status()).toBe(403);
  expect((await denied.json()).code).toBe("reviewer_mfa_required");
  await page.getByRole("button", { name: "Start authenticator setup" }).click();
  await expect(
    page.getByRole("img", {
      name: "Scan this QR code with your authenticator app",
    }),
  ).toBeVisible();
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByLabel("Authenticator code", { exact: true }).fill("000000");
  await page
    .getByRole("button", { name: "Verify authenticator", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText(
    "That code could not be verified",
  );
  await page.getByLabel("Authenticator code", { exact: true }).fill("123456");
  await page
    .getByRole("button", { name: "Verify authenticator", exact: true })
    .click();
  await expect(page).toHaveURL(/\/admin\/verifications$/);
  await expect(page.getByText("Anu", { exact: true })).toBeVisible();
  await expect(page.getByText("2 pending")).toBeVisible();
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(await page.locator("video").getAttribute("autoplay")).toBeNull();
  const approveBox = await page
    .getByRole("button", { name: "Approve", exact: true })
    .boundingBox();
  if (testInfo.project.name === "desktop")
    expect(approveBox!.y + approveBox!.height).toBeLessThan(1080);
  await page.keyboard.press("ArrowRight");
  await expect(page.getByAltText("Profile photo 2")).toBeVisible();
  await page.screenshot({
    path: `test-results/reviewer-${testInfo.project.name}.png`,
    fullPage: true,
  });
  await page.keyboard.press("a");
  await expect(page.getByText("Bala", { exact: true })).toBeVisible();
  await page.keyboard.press("r");
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Confirm rejection" }),
  ).toBeDisabled();
  await page
    .getByLabel("Reason", { exact: true })
    .selectOption("video_unclear");
  await page.getByRole("button", { name: "Confirm rejection" }).click();
  await expect(
    page.getByText("No pending reviews", { exact: true }),
  ).toBeVisible();
  const stored = await page.evaluate(() => ({
    local: Object.values(localStorage),
    session: Object.values(sessionStorage),
  }));
  expect(JSON.stringify(stored)).not.toContain("token=");
  const secondTab = await page.context().newPage();
  await secondTab.goto("/admin/verifications");
  await secondTab
    .getByRole("button", { name: "Sign out", exact: true })
    .click();
  await expect(secondTab).toHaveURL(/\/admin\/verifications\/login$/);
  await expect(
    page.getByText("Your session changed in another tab. Sign in again."),
  ).toBeVisible();
  await secondTab.close();
});
