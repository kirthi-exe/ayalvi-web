import { reviewerFixture } from "./reviewer-fixture.mjs";
// Existing loopback browser fixture. Reviewer Auth is mocked; waitlist SQL is real.
import { createServer } from "node:http";
import postgres from "postgres";
import { createHash } from "node:crypto";
const value = process.env.WEBSITE_ADMIN_DATABASE_URL ?? "";
const url = new URL(value);
if (
  url.hostname !== "localhost" ||
  url.port !== "55422" ||
  url.username !== "ayalvi_web_admin" ||
  url.pathname !== "/postgres" ||
  url.search ||
  url.hash
)
  throw Error("Require existing isolated local SQL fixture");
const db = postgres(value, {
  max: 1,
  prepare: false,
  max_pipeline: 1,
  query_timeout: 10,
  ssl: {
    rejectUnauthorized: true,
    ca: process.env.WEBSITE_DATABASE_CA_PEM,
    servername: "localhost",
  },
  onnotice: () => {},
});
const subject = createHash("sha256")
  .update("synthetic-browser-count")
  .digest("hex");
createServer(async (req, res) => {
  try {
    if (await reviewerFixture(req, res)) return;
    if (req.url === "/health") {
      res.writeHead(200);
      res.end("ok");
      return;
    }
    if (req.url === "/testing/waitlist-count") {
      const result = (
        await db`select website_private.dashboard('{}'::jsonb,${subject}) as result`
      )[0].result;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ count: result.overview.total }));
      return;
    }
    res.writeHead(404);
    res.end();
  } catch {
    res.writeHead(503);
    res.end();
  }
}).listen(3101, "127.0.0.1");
