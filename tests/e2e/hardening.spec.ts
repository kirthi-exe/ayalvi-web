import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("actual waitlist route normalizes, accepts duplicates neutrally and rejects invalid input", async ({
  request,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "desktop",
    "Shared loopback fixture; run once.",
  );
  const payload = {
    email: `synthetic-${Date.now()}@example.test`,
    city_region: "Berlin",
    gender: "Woman",
    interested_in: "Men",
    is_18_plus: true,
    website: "",
  };
  const headers = { origin: "http://localhost:3100" };
  const before = await (
    await request.get("http://127.0.0.1:3101/testing/waitlist-count")
  ).json();
  const bodies = [];
  for (const email of [
    payload.email,
    payload.email,
    ` ${payload.email.toUpperCase()} `,
  ]) {
    const response = await request.post("/api/waitlist", {
      headers,
      data: { ...payload, email },
    });
    expect(response.status()).toBe(200);
    bodies.push(await response.json());
  }
  expect(bodies).toEqual([
    { success: true },
    { success: true },
    { success: true },
  ]);
  for (const change of [
    { email: "bad" },
    { is_18_plus: false },
    { is_18_plus: undefined },
    { gender: "invalid" },
    { interested_in: "invalid" },
    { website: "bot" },
    { status: "priority" },
  ]) {
    const response = await request.post("/api/waitlist", {
      headers,
      data: { ...payload, ...change },
    });
    expect(response.status()).toBe(400);
    expect(await response.text()).not.toMatch(
      /constraint|stack|supabase|sb_secret/i,
    );
  }
  expect(
    (
      await request.post("/api/waitlist", {
        headers: { ...headers, "content-type": "application/json" },
        data: "{",
      })
    ).status(),
  ).toBe(400);
  expect(
    (
      await request.post("/api/waitlist", {
        headers,
        data: { email: "x".repeat(5000) },
      })
    ).status(),
  ).toBe(413);
  const after = await (
    await request.get("http://127.0.0.1:3101/testing/waitlist-count")
  ).json();
  expect(after.count).toBe(before.count + 1);
});

test("actual HTTP headers protect public and sensitive responses", async ({
  request,
}) => {
  const response = await request.get("/");
  expect(response.headers()["content-security-policy"]).toContain(
    "frame-ancestors 'none'",
  );
  expect(response.headers()["strict-transport-security"]).toBe(
    "max-age=31536000",
  );
  expect(response.headers()["x-content-type-options"]).toBe("nosniff");
  expect(response.headers()["permissions-policy"]).toContain("camera=()");
  const login = await request.get("/admin/verifications/login");
  const policy = login.headers()["content-security-policy"];
  expect(policy).toContain("'strict-dynamic'");
  expect(policy.split("script-src ")[1].split(";")[0]).not.toContain(
    "unsafe-inline",
  );
  const nonce = /'nonce-([^']+)'/.exec(policy)![1];
  expect(await login.text()).toContain(`nonce="${nonce}"`);
  expect(login.headers()["cache-control"]).toContain("no-store");
  expect(login.headers()["referrer-policy"]).toBe("same-origin");
  expect(login.headers()["x-robots-tag"]).toContain("noindex");
  const denied = await request.post("/admin/verifications/review", {
    data: { action: "list" },
    headers: { origin: "http://localhost:3100" },
  });
  expect(denied.status()).toBe(401);
  expect(denied.headers()["cache-control"]).toContain("no-store");
  expect(denied.headers()["access-control-allow-origin"]).toBeUndefined();
  for (const path of ["/.env", "/.git/config", "/next.config.ts"])
    expect((await request.get(path)).status()).toBe(404);
});

test("collection is closed in the page and actual API without approved information", async ({
  page,
  request,
}) => {
  await page.goto("http://localhost:3102/#early-access");
  await expect(
    page.getByText("Early Access registration is currently paused."),
  ).toBeVisible();
  await expect(page.getByLabel("Email address")).toHaveCount(0);
  const response = await request.post("http://localhost:3102/api/waitlist", {
    data: { email: "synthetic@example.test" },
  });
  expect(response.status()).toBe(503);
  expect(await response.text()).not.toMatch(
    /supabase|secret|stack|constraint/i,
  );
});

test("public journeys have no detected WCAG A/AA axe violations", async ({
  page,
}, testInfo) => {
  for (const path of [
    "/",
    "/waitlist/privacy",
    "/privacy",
    "/terms",
    "/legal",
    "/community-guidelines",
    "/contact",
    "/admin/verifications/login",
  ]) {
    await page.goto(path);
    const result = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    await testInfo.attach(`accessibility-${path.replaceAll("/", "_")}`, {
      body: JSON.stringify(result.violations),
      contentType: "application/json",
    });
    expect(result.violations, path).toEqual([]);
  }
});

test("keyboard focus, text scaling and reduced motion remain usable", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: "Skip to content" }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(
    await page.evaluate(
      () => getComputedStyle(document.documentElement).scrollBehavior,
    ),
  ).toBe("auto");
});

test("local performance baseline", async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    const metrics = { lcp: 0, cls: 0 };
    Object.assign(window, { labMetrics: metrics });
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) metrics.lcp = e.startTime;
    }).observe({ type: "largest-contentful-paint", buffered: true });
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        const item = e as PerformanceEntry & {
          hadRecentInput: boolean;
          value: number;
        };
        if (!item.hadRecentInput) metrics.cls += item.value;
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1000);
  const metrics = await page.evaluate(() => {
    const navigation = performance.getEntriesByType(
      "navigation",
    )[0] as PerformanceNavigationTiming;
    return {
      ...(window as unknown as { labMetrics: object }).labMetrics,
      ttfb: navigation.responseStart - navigation.requestStart,
      domContentLoaded: navigation.domContentLoadedEventEnd,
      javascriptBytes: performance
        .getEntriesByType("resource")
        .filter((e) => e.name.includes(".js"))
        .reduce(
          (sum, e) => sum + (e as PerformanceResourceTiming).encodedBodySize,
          0,
        ),
    };
  });
  console.log(`LOCAL_LAB ${testInfo.project.name} ${JSON.stringify(metrics)}`);
  await testInfo.attach("local-lab.json", {
    body: JSON.stringify(metrics),
    contentType: "application/json",
  });
});
