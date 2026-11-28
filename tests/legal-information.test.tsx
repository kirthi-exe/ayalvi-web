import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { afterEach, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import {
  documentIds,
  parseLegalInformation,
  safeLegalUrl,
} from "@/lib/legal/information";
import { LegalDocument } from "@/components/layout/legal-document";
import Contact from "@/app/contact/page";
import { Footer } from "@/components/layout/site";
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
const fixture = () =>
  JSON.parse(
    readFileSync("tests/fixtures/legal_information.synthetic.json", "utf8"),
  );
afterEach(() => vi.unstubAllEnvs());

it("the explicit release check fails closed and never prints configured contacts", () => {
  for (const [input, status] of [
    ["", 1],
    [JSON.stringify(fixture()), 0],
  ] as const) {
    const result = spawnSync(
      process.execPath,
      ["scripts/check-legal-release.mjs"],
      {
        env: { ...process.env, AYALVI_LEGAL_INFORMATION_JSON: input },
        encoding: "utf8",
        timeout: 10000,
      },
    );
    expect(result.status).toBe(status);
    expect(result.stdout + result.stderr).not.toContain("example.test");
    expect(result.stdout + result.stderr).not.toContain("Synthetic Operator");
  }
});

it("validates the complete synthetic v1 contract", () => {
  const result = parseLegalInformation(JSON.stringify(fixture()));
  expect(result.issues).toEqual([]);
  expect(result.information?.schemaVersion).toBe(1);
});
it("fails closed without publishing drafts or partial notices", () => {
  for (const source of [undefined, "", "null", "[]", "{}", "{bad"])
    expect(parseLegalInformation(source).information).toBeNull();
  for (const field of ["publicationApproved", "operationalReviewApproved"]) {
    const data = fixture();
    data[field] = false;
    expect(parseLegalInformation(JSON.stringify(data)).information).toBeNull();
  }
  const data = fixture();
  data.documents.privacy.sections.pop();
  data.effectiveDate = "2026-02-31";
  const result = parseLegalInformation(JSON.stringify(data));
  expect(result.issues).toContain("documents.privacy.complaints");
  expect(result.issues).toContain("effectiveDate");
});
it("rejects unsafe legal URLs and contact header injection", () => {
  for (const url of [
    "http://example.test",
    "https://u:p@example.test",
    "https://example.test?token=x",
    "https://example.test#state",
    "https://127.0.0.1",
    "https://localhost",
    "javascript:alert(1)",
    "https://example.test:444",
  ])
    expect(safeLegalUrl(url)).toBe(false);
  const data = fixture();
  data.contacts.privacy = "privacy@example.test\r\nBcc: other@example.test";
  expect(parseLegalInformation(JSON.stringify(data)).issues).toContain(
    "contacts.privacy",
  );
});
it("withholds all legal documents and unapproved contact information", () => {
  vi.stubEnv("AYALVI_LEGAL_INFORMATION_JSON", "");
  vi.stubEnv("NEXT_PUBLIC_CONTACT_EMAIL", "unapproved@example.test");
  for (const id of documentIds)
    expect(() => LegalDocument({ id, title: id })).toThrow("NOT_FOUND");
  expect(() => Contact()).toThrow("NOT_FOUND");
});
it("renders approved notice content as text, not executable HTML", () => {
  const data = fixture();
  data.documents.privacy.sections[0].body = "<script>unexpected()</script>";
  vi.stubEnv("AYALVI_LEGAL_INFORMATION_JSON", JSON.stringify(data));
  const { container } = render(
    LegalDocument({ id: "privacy", title: "Privacy Policy" }),
  );
  expect(
    screen.getByRole("heading", { name: "Privacy Policy" }),
  ).toBeInTheDocument();
  expect(screen.getByText("Synthetic Operator")).toBeInTheDocument();
  expect(screen.getByText("<script>unexpected()</script>")).toBeInTheDocument();
  expect(container.querySelector("script")).toBeNull();
  expect(screen.getByRole("link", { name: "Privacy contact" })).toHaveAttribute(
    "href",
    "mailto:privacy@example.test",
  );
});
it("role contacts and footer legal links use the same configuration", () => {
  vi.stubEnv("AYALVI_LEGAL_INFORMATION_JSON", JSON.stringify(fixture()));
  render(Contact());
  for (const [label, role] of [
    ["Support", "support"],
    ["Privacy requests", "privacy"],
    ["Safety concerns", "safety"],
  ])
    expect(screen.getByRole("link", { name: label })).toHaveAttribute(
      "href",
      `mailto:${role}@example.test`,
    );
  render(<Footer />);
  expect(screen.getByRole("link", { name: "Legal Notice" })).toHaveAttribute(
    "href",
    "/legal",
  );
});
