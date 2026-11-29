// Public pages retain static-compatible Next hydration; sensitive pages use a
// per-response nonce through proxy.ts. No external script/font provider exists.
export function contentSecurityPolicy(nonce?: string, mediaOrigin?: string) {
  return [
    "default-src 'self'",
    `script-src 'self' ${nonce ? `'nonce-${nonce}' 'strict-dynamic'` : "'unsafe-inline'"}${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`,
    "script-src-attr 'none'",
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data:${mediaOrigin ? ` ${mediaOrigin}` : ""}`,
    `media-src 'self'${mediaOrigin ? ` ${mediaOrigin}` : ""}`,
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
  ].join("; ");
}
