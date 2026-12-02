import { StrictMode } from "react";
import {
  render,
  screen,
  fireEvent,
  act,
  waitFor,
} from "@testing-library/react";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { ReviewerMfa } from "@/components/reviewer/mfa";

beforeEach(() => {
  vi.stubGlobal(
    "BroadcastChannel",
    class {
      postMessage = vi.fn();
      close = vi.fn();
    },
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      if (body.action === "enroll")
        return Response.json({
          next: "mfa",
          qr: "data:image/svg+xml;base64,PHN2Zy8+",
          secret: "SYNTHETICSETUPKEY",
        });
      if (body.action === "verify")
        return Response.json(
          {
            code: "reviewer_mfa_code_invalid",
            message:
              "That code could not be verified. Try a current code from your authenticator.",
          },
          { status: 400 },
        );
      return Response.json({ next: "mfa", factors: [], pending: false });
    }),
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
async function setup() {
  render(
    <StrictMode>
      <ReviewerMfa context="synthetic-view" />
    </StrictMode>,
  );
  await screen.findByRole("button", { name: "Start authenticator setup" });
}
it("checks status once in StrictMode without exposing setup details initially", async () => {
  await setup();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("img")).toBeNull();
  expect(screen.getByText("Lost access to your authenticator?")).toBeVisible();
});
it("enrolls with labeled numeric code entry and clears setup on hide while preserving verification", async () => {
  await setup();
  fireEvent.click(
    screen.getByRole("button", { name: "Start authenticator setup" }),
  );
  const code = await screen.findByLabelText("Authenticator code");
  expect(code).toHaveFocus();
  expect(code).toHaveAttribute("autocomplete", "one-time-code");
  expect(screen.getByRole("img")).toHaveAttribute(
    "src",
    "data:image/svg+xml;base64,PHN2Zy8+",
  );
  const storage = vi.spyOn(Storage.prototype, "setItem");
  fireEvent.change(code, { target: { value: "12a3456" } });
  expect(code).toHaveValue("123456");
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  fireEvent(document, new Event("visibilitychange"));
  expect(screen.queryByRole("img")).toBeNull();
  expect(screen.queryByText("SYNTHETICSETUPKEY")).toBeNull();
  expect(screen.getByLabelText("Authenticator code")).toHaveValue("");
  expect(
    screen.getByRole("button", { name: "Verify authenticator" }),
  ).toBeDisabled();
  expect(storage).not.toHaveBeenCalled();
});
it("shows an actionable invalid-code error without codes or provider details", async () => {
  vi.mocked(fetch).mockResolvedValueOnce(
    Response.json({
      next: "mfa",
      factors: [{ choice: "0", label: "Authenticator 1" }],
    }),
  );
  render(<ReviewerMfa context="synthetic-view" />);
  const code = await screen.findByLabelText("Authenticator code");
  fireEvent.change(code, { target: { value: "000000" } });
  fireEvent.submit(screen.getByRole("form", { name: "Verify authenticator" }));
  await screen.findByText(
    "That code could not be verified. Try a current code from your authenticator.",
  );
  expect(code).toHaveValue("");
  expect(code).toHaveFocus();
  expect(code).toHaveAttribute(
    "aria-describedby",
    "review-code-help review-mfa-notice",
  );
  expect(document.body.textContent).not.toContain("000000");
});
it("resumes an interrupted setup without redisplaying its secret", async () => {
  vi.mocked(fetch).mockResolvedValueOnce(
    Response.json({ next: "mfa", factors: [], pending: true }),
  );
  render(<ReviewerMfa context="synthetic-view" />);
  expect(await screen.findByLabelText("Authenticator code")).toBeVisible();
  expect(screen.queryByRole("img")).toBeNull();
  expect(
    screen.getByRole("button", { name: "Restart authenticator setup" }),
  ).toBeVisible();
});
it("clears and refuses stale setup responses after account invalidation", async () => {
  await setup();
  let resolve!: (r: Response) => void;
  vi.mocked(fetch).mockImplementationOnce(
    () =>
      new Promise<Response>((r) => {
        resolve = r;
      }),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Start authenticator setup" }),
  );
  await waitFor(() => expect(resolve).toBeTypeOf("function"));
  fireEvent(window, new Event("ayalvi-reviewer-invalidate"));
  await act(async () =>
    resolve(
      Response.json({
        next: "mfa",
        qr: "private-qr",
        secret: "PRIVATESETUPKEY",
      }),
    ),
  );
  expect(screen.queryByRole("img")).toBeNull();
  expect(document.body.textContent).not.toContain("PRIVATESETUPKEY");
  expect(screen.getByRole("link", { name: "Return to sign in" })).toBeVisible();
});
it("authorization failure clears setup and disables all verification", async () => {
  await setup();
  vi.mocked(fetch).mockResolvedValueOnce(
    Response.json(
      {
        code: "reviewer_access_required",
        message: "Reviewer access is no longer available.",
      },
      { status: 403 },
    ),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Start authenticator setup" }),
  );
  await screen.findByRole("link", { name: "Return to sign in" });
  expect(screen.queryByLabelText("Authenticator code")).toBeNull();
});
it("network failures allow retry without exposing an exception", async () => {
  await setup();
  vi.mocked(fetch).mockRejectedValueOnce(Error("private-provider-detail"));
  fireEvent.click(
    screen.getByRole("button", { name: "Start authenticator setup" }),
  );
  await screen.findByText("The connection was interrupted. Try again.");
  expect(
    screen.getByRole("button", { name: "Start authenticator setup" }),
  ).toBeEnabled();
  expect(document.body.textContent).not.toContain("private-provider-detail");
});
