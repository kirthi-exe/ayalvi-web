import "server-only";
import { createCipheriv, createHash, randomBytes } from "node:crypto";
export type Purpose = "unsubscribe" | "delete";
// AES-GCM wire contract shared with the backend worker; no raw token enters SQL.
export function protectedProof(purpose: Purpose) {
  try {
    const id = process.env.WAITLIST_EMAIL_TOKEN_KEY_ID ?? "";
    const keys = JSON.parse(process.env.WAITLIST_EMAIL_TOKEN_KEYS_JSON ?? "{}");
    if (
      !/^[A-Za-z0-9_-]{1,32}$/.test(id) ||
      !keys ||
      typeof keys !== "object" ||
      Array.isArray(keys) ||
      Object.keys(keys).length < 1 ||
      Object.keys(keys).length > 3
    )
      throw Error();
    for (const [keyId, value] of Object.entries(keys)) {
      if (
        !/^[A-Za-z0-9_-]{1,32}$/.test(keyId) ||
        typeof value !== "string" ||
        !/^[A-Za-z0-9_-]{43}$/.test(value) ||
        Buffer.from(value, "base64url").toString("base64url") !== value
      )
        throw Error();
    }
    if (!Object.hasOwn(keys, id)) throw Error();
    const key = Buffer.from(keys[id], "base64url");
    if (key.length !== 32) throw Error();
    const token = randomBytes(32).toString("base64url");
    const token_hash = createHash("sha256").update(token).digest("hex");
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(Buffer.from(`ayalvi-mail-proof:v1:${purpose}:${token_hash}`));
    const ciphertext = Buffer.concat([
      cipher.update(token, "utf8"),
      cipher.final(),
      cipher.getAuthTag(),
    ]);
    return {
      token_hash,
      token_envelope: `v1.${iv.toString("base64url")}.${ciphertext.toString("base64url")}`,
      key_id: id,
    };
  } catch {
    throw Error("Privacy workflow unavailable");
  }
}
