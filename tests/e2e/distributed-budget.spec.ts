import { test, expect } from "@playwright/test";

async function fill(page: import("@playwright/test").Page) {
  await page.goto("/#early-access");
  await page
    .getByLabel("Email address")
    .fill("synthetic-retry@example.invalid");
  await page.getByLabel("City / Region").fill("Local synthetic");
  await page.getByLabel("Gender", { exact: true }).selectOption("Woman");
  await page.getByLabel("Dating preference").selectOption("Men");
  await page.getByLabel("I confirm that I am 18 or older.").check();
}
test("registration shows accessible retry and prevents repeated network attempts", async ({
  page,
}) => {
  let requests = 0;
  await page.route("**/api/waitlist", (route) => {
    requests++;
    return route.fulfill({
      status: 429,
      headers: { "Retry-After": "60", "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Please wait before trying again." }),
    });
  });
  await fill(page);
  const button = page.getByRole("button", { name: /Join the Ayalvi Waitlist/ });
  await button.click();
  await expect(page.getByRole("status")).toHaveText(
    "Please wait 60 seconds before trying again.",
  );
  await button.click();
  expect(requests).toBe(1);
  await expect(button).toBeEnabled();
});
test("backend pause replaces the form with a neutral live status", async ({
  page,
}) => {
  await page.route("**/api/waitlist", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ code: "registration_paused" }),
    }),
  );
  await fill(page);
  await page.getByRole("button", { name: /Join the Ayalvi Waitlist/ }).click();
  await expect(page.getByRole("status")).toContainText(
    "Early Access registration is currently paused.",
  );
  await expect(
    page.getByRole("textbox", { name: "Email address" }),
  ).toHaveCount(0);
});
