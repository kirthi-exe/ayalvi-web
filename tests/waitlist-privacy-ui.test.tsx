import { StrictMode } from "react";
import { it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import Page from "@/app/waitlist/privacy/page";
it("mailbox link is scrubbed and never changes registration before explicit confirmation", async () => {
  const token = "x".repeat(43);
  history.replaceState(
    null,
    "",
    "/waitlist/privacy#token=" + token + "&purpose=delete",
  );
  const fetcher = vi.fn(async () => new Response("{}"));
  vi.stubGlobal("fetch", fetcher);
  try {
    render(
      <StrictMode>
        <Page />
      </StrictMode>,
    );
    await screen.findByRole("button", { name: "Confirm deletion" });
    expect(location.hash).toBe("");
    expect(fetcher).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirm deletion" }));
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    const [url, options] = fetcher.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("/api/waitlist/privacy");
    expect(options.method).toBe("POST");
    expect(JSON.parse(options.body as string)).toEqual({
      action: "confirm",
      purpose: "delete",
      token,
    });
    await screen.findByText(
      "Request received. Valid, unexpired requests have been applied.",
    );
    expect(screen.queryByText(token)).toBeNull();
  } finally {
    vi.unstubAllGlobals();
    history.replaceState(null, "", "/");
  }
});
