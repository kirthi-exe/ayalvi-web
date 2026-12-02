// Simulated Auth/MFA/Edge contract for loopback browser tests, not genuine Auth coverage.
import { createHmac, randomUUID } from "node:crypto";
const reviews = [1, 2].map((n) => ({
  submission_id: "00000000-0000-4000-8000-00000000000" + n,
  user_id: "hidden-auth-id",
  first_name: n === 1 ? "Anu" : "Bala",
  age: 28,
  city: "Zürich",
  submitted_at: "2026-10-01T10:00:00Z",
}));
const initialReviews = structuredClone(reviews);
const user = {
  id: "00000000-0000-4000-8000-000000000010",
  aud: "authenticated",
  role: "authenticated",
  email: "fixture@example.test",
  app_metadata: { ayalvi_reviewer: true },
  user_metadata: {},
  created_at: "2026-10-01T00:00:00Z",
};
let sessionActive = false,
  factor = null,
  sessionId = randomUUID();
function token(aal) {
  const header = Buffer.from(
    JSON.stringify({ alg: "HS256", typ: "JWT" }),
  ).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({
      sub: user.id,
      role: "authenticated",
      session_id: sessionId,
      aal,
      exp: Math.floor(Date.now() / 1000) + 3600,
    }),
  ).toString("base64url");
  const input = header + "." + payload;
  return (
    input +
    "." +
    createHmac("sha256", "synthetic-only-fixture-key")
      .update(input)
      .digest("base64url")
  );
}
function session(aal) {
  return {
    access_token: token(aal),
    refresh_token: "fixture-refresh-" + aal,
    expires_in: 3600,
    token_type: "bearer",
    user: { ...user, factors: factor ? [factor] : [] },
  };
}
export async function reviewerFixture(req, res) {
  const respond = (data, status = 200) => {
    res.writeHead(status, {
      "content-type": "application/json",
      "cache-control": "no-store",
    });
    res.end(JSON.stringify(data));
  };
  const read = async () => {
    let text = "";
    for await (const chunk of req) text += chunk;
    return JSON.parse(text || "{}");
  };
  if (req.url === "/testing/reset-reviews" && req.method === "POST") {
    reviews.splice(0, reviews.length, ...structuredClone(initialReviews));
    factor = null;
    respond({ ready: true });
    return true;
  }
  if (req.url?.startsWith("/auth/v1/token")) {
    const body = await read();
    if (req.url.includes("refresh_token")) {
      if (!sessionActive) {
        respond({ message: "Denied", error_code: "session_not_found" }, 400);
        return true;
      }
      respond(session(body.refresh_token?.endsWith("aal2") ? "aal2" : "aal1"));
      return true;
    }
    if (
      body.email !== "reviewer@example.test" ||
      body.password !== "reviewer-fixture-password"
    ) {
      respond({ message: "Denied", error_code: "invalid_credentials" }, 400);
      return true;
    }
    sessionActive = true;
    sessionId = randomUUID();
    respond(session("aal1"));
    return true;
  }
  if (req.url === "/auth/v1/.well-known/jwks.json") {
    respond({ keys: [] });
    return true;
  }
  let claims = null;
  try {
    claims = JSON.parse(
      Buffer.from(
        req.headers.authorization?.split(" ")[1].split(".")[1] || "",
        "base64url",
      ).toString(),
    );
  } catch {}
  const active = sessionActive && claims?.session_id === sessionId;
  if (req.url === "/auth/v1/user") {
    if (active) respond({ ...user, factors: factor ? [factor] : [] });
    else respond({ message: "Denied" }, 401);
    return true;
  }
  if (req.url === "/auth/v1/logout?scope=local") {
    sessionActive = false;
    respond({});
    return true;
  }
  if (req.url?.startsWith("/auth/v1/factors")) {
    if (!active) {
      respond({ message: "Denied" }, 401);
      return true;
    }
    if (req.method === "DELETE") {
      factor = null;
      respond({ id: "00000000-0000-4000-8000-000000000020" });
      return true;
    }
    const body = await read();
    if (req.url.endsWith("/challenge")) {
      respond({
        id: "00000000-0000-4000-8000-000000000021",
        type: "totp",
        expires_at: Math.floor(Date.now() / 1000) + 300,
      });
      return true;
    }
    if (req.url.endsWith("/verify")) {
      if (body.code !== "123456") {
        respond(
          { message: "Invalid code", error_code: "mfa_verification_failed" },
          422,
        );
        return true;
      }
      factor.status = "verified";
      respond(session("aal2"));
      return true;
    }
    factor = {
      id: "00000000-0000-4000-8000-000000000020",
      factor_type: "totp",
      friendly_name: "Ayalvi reviewer",
      status: "unverified",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    respond({
      id: factor.id,
      type: "totp",
      totp: {
        secret: "JBSWY3DPEHPK3PXP",
        qr_code:
          '<svg xmlns="http://www.w3.org/2000/svg" width="220" height="220"><rect width="220" height="220" fill="white"/></svg>',
        uri: "otpauth://totp/synthetic",
      },
    });
    return true;
  }
  if (req.url === "/rest/v1/rpc/reviewer_authorize_session") {
    if (!active)
      respond({ code: "PT401", message: "reviewer_session_invalid" }, 401);
    else if (claims.aal !== "aal2")
      respond({ code: "PT403", message: "reviewer_mfa_required" }, 403);
    else respond(true);
    return true;
  }
  if (req.url?.startsWith("/storage/v1/object/sign/profile-photos/")) {
    res.writeHead(200, {
      "content-type": "image/png",
      "cache-control": "no-store",
    });
    res.end(
      Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWQ0AAAAASUVORK5CYII=",
        "base64",
      ),
    );
    return true;
  }
  if (req.url === "/functions/v1/review-profile-verification") {
    if (!active || claims.aal !== "aal2") {
      respond({ code: "reviewer_mfa_required" }, 403);
      return true;
    }
    const body = await read();
    if (body.action === "list") {
      respond({ reviews });
      return true;
    }
    const index = reviews.findIndex(
      (r) => r.submission_id === body.submission_id,
    );
    if (index < 0) {
      respond({ message: "Stale" }, 409);
      return true;
    }
    if (body.action === "get") {
      respond({
        ...reviews[index],
        video_signed_url:
          "http://127.0.0.1:3101/storage/v1/object/sign/profile-verification-videos/fixture.mp4?token=test",
        profile_photo_signed_urls: [
          "http://127.0.0.1:3101/storage/v1/object/sign/profile-photos/one.png?token=test",
          "http://127.0.0.1:3101/storage/v1/object/sign/profile-photos/two.png?token=test",
        ],
        expires_in_seconds: 300,
      });
      return true;
    }
    reviews.splice(index, 1);
    respond({ finalized: true });
    return true;
  }
  return false;
}
