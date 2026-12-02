import { StrictMode } from "react";
import {
  render,
  screen,
  fireEvent,
  act,
  waitFor,
} from "@testing-library/react";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { ReviewerSessionGate } from "@/components/reviewer/session-gate";
beforeEach(() => {
  vi.stubGlobal(
    "BroadcastChannel",
    class {
      close = vi.fn();
      postMessage = vi.fn();
    },
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it("a stale refresh completion cannot navigate a replacement session", async () => {
  let resolve!: (r: Response) => void;
  vi.stubGlobal(
    "fetch",
    vi.fn(
      () =>
        new Promise<Response>((r) => {
          resolve = r;
        }),
    ),
  );
  render(
    <StrictMode>
      <ReviewerSessionGate context="fixture" />
    </StrictMode>,
  );
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  fireEvent(window, new Event("ayalvi-reviewer-invalidate"));
  await act(async () => resolve(Response.json({ next: "review" })));
  expect(screen.getByRole("status")).toHaveTextContent(
    "Your session changed. Return to sign in.",
  );
  expect(screen.getByRole("button", { name: "Try again" })).toBeDisabled();
});
it("an authorization outage permits retry without granting reviewer access", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json(
        { code: "reviewer_authorization_unavailable" },
        { status: 503 },
      ),
    ),
  );
  render(<ReviewerSessionGate context="fixture" />);
  await screen.findByText(
    "Your session could not be refreshed. Try again or sign in again.",
  );
  expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
});
