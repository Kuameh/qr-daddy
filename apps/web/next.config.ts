import path from "node:path";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";
import type { NextConfig } from "next";

// Everything the app loads is its own, so the policy only names 'self', plus data: and blob: images
// for logos and PNG downloads. Next writes inline scripts into every page. Allowing them by nonce
// needs proxy.ts, whose Node.js runtime OpenNext only supports experimentally on Cloudflare, so they
// are allowed as a whole; script-src-attr still blocks onerror= and other handlers in injected markup.
const contentSecurityPolicy = [
	"default-src 'self'",
	// React's development build needs eval for its error overlays.
	`script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`,
	"script-src-attr 'none'",
	"style-src 'self' 'unsafe-inline'",
	"img-src 'self' data: blob:",
	"object-src 'none'",
	"base-uri 'none'",
	"form-action 'self'",
	"frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
	{ key: "Content-Security-Policy", value: contentSecurityPolicy },
	{ key: "Strict-Transport-Security", value: "max-age=31536000" },
	{ key: "X-Content-Type-Options", value: "nosniff" },
	// Keeps the sign-in token in /auth/continue's URL from other sites. Not no-referrer: that makes
	// browsers send `Origin: null` with the sign-in form.
	{ key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
	{ key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const config: NextConfig = {
	poweredByHeader: false,
	headers: async () => [{ source: "/:path*", headers: securityHeaders }],
	// The QR and core packages ship TypeScript source, so Next compiles them with the app.
	transpilePackages: ["@qr-daddy/qr", "@qr-daddy/core"],
};

// `next dev` gets the wrangler.jsonc bindings (D1, KV, Email) from a local miniflare. Its state lives
// at the repo root, shared with `wrangler dev` in apps/go, so a code made here resolves there.
initOpenNextCloudflareForDev({ persist: { path: path.resolve(import.meta.dirname, "../../.wrangler/state/v3") } });

export default config;
