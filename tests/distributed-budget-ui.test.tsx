import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { WaitlistForm } from "@/components/waitlist/form";
import Privacy from "@/app/waitlist/privacy/page";
import { reviewerRequest } from "@/components/reviewer/session-client";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("announces a backend pause and removes the registration controls", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue(
        Response.json({ code: "registration_paused" }, { status: 503 }),
      ),
  );
  render(<WaitlistForm collectionEnabled />);
  fireEvent.submit(screen.getByRole("form"));
  expect(
    await screen.findByRole("heading", {
      name: "Early Access registration is currently paused.",
    }),
  ).toBeVisible();
  expect(screen.getByRole("status")).toHaveAttribute("aria-live", "polite");
  expect(screen.queryByRole("form")).toBeNull();
});
it("announces registration retry and blocks repeated network submissions until backoff expires", async () => {
  const fetcher = vi
    .fn()
    .mockImplementation(async () =>
      Response.json({}, { status: 429, headers: { "Retry-After": "20" } }),
    );
  vi.stubGlobal("fetch", fetcher);
  render(<WaitlistForm collectionEnabled />);
  fireEvent.submit(screen.getByRole("form"));
  await screen.findByText("Please wait 20 seconds before trying again.");
  fireEvent.submit(screen.getByRole("form"));
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button")).toBeEnabled();
});
it("honours independent mailbox retry without discarding the user's request", async () => {
  const fetcher = vi
    .fn()
    .mockImplementation(async () =>
      Response.json({}, { status: 429, headers: { "Retry-After": "30" } }),
    );
  vi.stubGlobal("fetch", fetcher);
  render(<Privacy />);
  fireEvent.change(screen.getByRole("textbox", { name: "Email" }), {
    target: { value: "synthetic@example.invalid" },
  });
  fireEvent.submit(
    screen
      .getByRole("button", { name: "Request confirmation" })
      .closest("form")!,
  );
  await screen.findByText("Please wait 30 seconds before trying again.");
  fireEvent.submit(
    screen
      .getByRole("button", { name: "Request confirmation" })
      .closest("form")!,
  );
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("textbox", { name: "Email" })).toHaveValue(
    "synthetic@example.invalid",
  );
});
it("reviewer 429 never triggers automatic refresh, decision retry or session invalidation", async () => {
  const fetcher = vi
    .fn()
    .mockImplementation(async () =>
      Response.json(
        { code: "rate_limited" },
        { status: 429, headers: { "Retry-After": "40" } },
      ),
    );
  vi.stubGlobal("fetch", fetcher);
  const path = "/admin/verifications/review",
    action = {
      action: "approve",
      submission_id: "00000000-0000-4000-8000-000000000001",
    };
  await expect(
    reviewerRequest(path, action, "synthetic-context"),
  ).rejects.toMatchObject({ status: 429, retryAfter: 40 });
  await expect(
    reviewerRequest(path, action, "synthetic-context"),
  ).rejects.toMatchObject({ status: 429 });
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
});
