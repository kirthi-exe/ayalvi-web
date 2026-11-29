import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { waitlistCollectionEnabled } from "@/lib/legal/collection";
import { WaitlistForm } from "@/components/waitlist/form";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/supabase/waitlist", () => ({ insertEntry: vi.fn() }));
import { insertEntry } from "@/lib/supabase/waitlist";
import { POST } from "@/app/api/waitlist/route";
const legal = JSON.parse(
  readFileSync("tests/fixtures/legal_information.synthetic.json", "utf8"),
);
afterEach(() => vi.unstubAllEnvs());
it.each([undefined, "", "false", "TRUE"])(
  "collection is closed for switch %s even with approved notices",
  (value) => {
    vi.stubEnv("WAITLIST_COLLECTION_ENABLED", value);
    vi.stubEnv("AYALVI_LEGAL_INFORMATION_JSON", JSON.stringify(legal));
    expect(waitlistCollectionEnabled()).toBe(false);
  },
);
it.each([
  undefined,
  "{}",
  "broken",
  JSON.stringify({ ...legal, publicationApproved: false }),
  JSON.stringify({ ...legal, operationalReviewApproved: false }),
])(
  "direct requests cannot collect without approved information (%#)",
  async (configuration) => {
    vi.stubEnv("WAITLIST_COLLECTION_ENABLED", "true");
    vi.stubEnv("AYALVI_LEGAL_INFORMATION_JSON", configuration);
    const request = new Request("https://website.test/api/waitlist", {
      method: "POST",
      body: "{}",
    });
    const response = await POST(request);
    expect(response.status).toBe(503);
    expect(await response.text()).toContain("currently paused");
    expect(insertEntry).not.toHaveBeenCalled();
  },
);
it("requires both independently approved configuration and an explicit collection switch", () => {
  vi.stubEnv("WAITLIST_COLLECTION_ENABLED", "true");
  vi.stubEnv("AYALVI_LEGAL_INFORMATION_JSON", JSON.stringify(legal));
  expect(waitlistCollectionEnabled()).toBe(true);
});
it("the closed form collects no inputs", () => {
  render(<WaitlistForm />);
  expect(screen.getByText(/registration is currently paused/)).toBeVisible();
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});
