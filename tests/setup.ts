import "@testing-library/jest-dom/vitest";
import { afterEach, vi } from "vitest";
vi.mock("server-only", () => ({}));
process.env.WEBSITE_RATE_LIMIT_HMAC_KEY = Buffer.alloc(32, 7).toString(
  "base64url",
);
import { cleanup } from "@testing-library/react";
afterEach(cleanup);
