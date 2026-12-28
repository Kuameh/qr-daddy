import { APP_ORIGIN } from "@qr-daddy/core";

/**
 * True when the request came to this machine: `next dev` or a local `wrangler dev` preview.
 * The host alone can't say: OpenNext takes it from X-Forwarded-Host, which anyone can send. Cloudflare
 * puts CF-Ray on every request that reaches the live site.
 */
export function isLocalRequest(request: Request): boolean {
	if (request.headers.has("CF-Ray")) return false;
	const { hostname } = new URL(request.url);
	return hostname === "localhost" || hostname === "127.0.0.1";
}

/**
 * Where links in emails point. Local runs link back to themselves; everywhere else uses the
 * real app origin, so a forged Host header can't send sign-in links to another site.
 */
export function linkOrigin(request: Request): string {
	return isLocalRequest(request) ? new URL(request.url).origin : APP_ORIGIN;
}

/**
 * False when a browser says another site sent this request. SameSite=Lax isn't enough: it lets other
 * *.ashiangmor.com sites through, and doesn't stop a sign-in or sign-out form posted from elsewhere.
 * Requests with neither header don't come from a browser, so they carry nobody's cookies.
 */
export function isFromOurPages(request: Request): boolean {
	const site = request.headers.get("Sec-Fetch-Site");
	if (site) return site === "same-origin" || site === "none";
	const origin = request.headers.get("Origin");
	return !origin || URL.parse(origin)?.host === new URL(request.url).host;
}
