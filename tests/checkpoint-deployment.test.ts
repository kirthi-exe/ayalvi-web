// @vitest-environment node
import { it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
it("the privacy checkpoint cannot start a Vercel Git deployment", () => {
  const config = JSON.parse(readFileSync("vercel.json", "utf8"));
  expect(config.git.deploymentEnabled).toBe(false);
  expect(existsSync(".github/workflows")).toBe(false);
});
