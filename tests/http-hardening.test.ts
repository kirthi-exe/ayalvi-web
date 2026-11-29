// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";
import { readBoundedBody } from "@/lib/security/body";
import { backendFetch } from "@/lib/supabase/transport";
import { createLoginLimiter } from "@/lib/admin/rate-limit";
import { safeSiteOrigin } from "@/lib/constants/site";
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
it("uses a fresh nonce, overrides caller-supplied nonces, and forbids external scripts", () => {
  vi.stubEnv("REVIEW_SUPABASE_URL", "https://synthetic.example");
  const request = new NextRequest("https://web.test/admin/verifications", {
    headers: {
      "x-nonce": "attacker",
      "content-security-policy": "default-src *",
    },
  });
  const first = proxy(request),
    second = proxy(request);
  const csp = first.headers.get("content-security-policy")!;
  expect(csp).toContain("'strict-dynamic'");
  expect(csp).toContain("media-src 'self' https://synthetic.example");
  expect(csp).not.toContain("attacker");
  expect(csp).not.toContain("'unsafe-inline'; script");
  expect(first.headers.get("x-middleware-request-x-nonce")).not.toBe(
    "attacker",
  );
  expect(csp).not.toBe(second.headers.get("content-security-policy"));
  expect(first.headers.get("cache-control")).toContain("no-store");
});
it("bounds actual streamed bytes and rejects invalid UTF-8", async () => {
  expect(
    (
      await readBoundedBody(
        new Request("https://web.test", {
          method: "POST",
          body: "é".repeat(10),
        }),
        10,
      )
    ).status,
  ).toBe(413);
  expect(
    (
      await readBoundedBody(
        new Request("https://web.test", {
          method: "POST",
          body: new Uint8Array([255]),
        }),
        10,
      )
    ).status,
  ).toBe(400);
});
it("a stalled upload is cancelled instead of occupying a worker indefinitely", async () => {
  vi.useFakeTimers();
  const cancel = vi.fn();
  const stream = new ReadableStream({ cancel });
  const pending = readBoundedBody(
    new Request("https://web.test", {
      method: "POST",
      body: stream,
      duplex: "half",
    } as RequestInit & { duplex: string }),
    4096,
  );
  await vi.advanceTimersByTimeAsync(10001);
  expect((await pending).status).toBe(408);
  expect(cancel).toHaveBeenCalled();
});
it("backend transport forbids redirect-following, caching and unbounded waits", async () => {
  const fetch = vi.fn().mockResolvedValue(new Response());
  vi.stubGlobal("fetch", fetch);
  await backendFetch("https://synthetic.example", {});
  expect(fetch).toHaveBeenCalledWith(
    "https://synthetic.example",
    expect.objectContaining({
      redirect: "error",
      cache: "no-store",
      signal: expect.any(AbortSignal),
    }),
  );
});
it("a spoofed forwarded IP cannot rotate the platform budget", () => {
  vi.stubEnv("VERCEL", "1");
  const allow = createLoginLimiter();
  for (let i = 0; i < 5; i++)
    expect(
      allow(
        new Headers({
          "x-forwarded-for": String(i),
          "x-vercel-forwarded-for": "203.0.113.1",
        }),
      ),
    ).toBe(true);
  expect(
    allow(
      new Headers({
        "x-forwarded-for": "new",
        "x-vercel-forwarded-for": "203.0.113.1",
      }),
    ),
  ).toBe(false);
});
it.each([
  "https://user:private@example.test",
  "javascript:alert(1)",
  "http://example.test",
  "https://example.test/?private=1",
])("rejects unsafe public canonical configuration %s", (url) => {
  expect(() => safeSiteOrigin(url)).toThrow(
    "Invalid public site configuration",
  );
});
