import type { Failure } from "@qr-daddy/core";
import { isFromOurPages } from "./origin";

// Route handlers answer failures with `{ message, details? }`. `message` is plain copy the
// client shows as-is; `details` is an optional second sentence.

export const OUTAGE_MESSAGE = "Something went wrong on our side. Try again in a minute.";
export const SIGNED_OUT_MESSAGE = "You've been signed out. Sign in again to keep going.";

export function apiError(status: number, message: string, details?: string): Response {
	return Response.json(details ? { message, details } : { message }, { status });
}

const STATUS: Record<string, number> = { not_found: 404, rate_limited: 429 };

/** A core failure (user-fixable, plain message) as a response: 404, 429 or 400. */
export function failureResponse(failure: Failure<string>): Response {
	return apiError(STATUS[failure.code] ?? 400, failure.message);
}

/** Longest JSON body we read, in characters: room for the largest logo (200,000) and programme together. */
const MAX_BODY_LENGTH = 400_000;

class BodyTooLongError extends Error {}

/**
 * Runs a handler for a request from our own pages and turns anything it throws (D1, KV or email outages) into a plain 500.
 * The error is logged for us; the user gets a sentence they can act on.
 */
export async function handle(request: Request, run: () => Promise<Response>): Promise<Response> {
	if (!isFromOurPages(request)) return apiError(403, "We couldn't do that from this page. Open QR Daddy and try again.");
	try {
		return await run();
	} catch (error) {
		if (error instanceof BodyTooLongError) return apiError(413, "That's too much to save at once. Make it shorter and try again.");
		console.error(error);
		return apiError(500, OUTAGE_MESSAGE);
	}
}

/** The request's JSON body as an object, or null when it isn't one. */
export async function jsonBody(request: Request): Promise<Record<string, unknown> | null> {
	const text = await request.text();
	if (text.length > MAX_BODY_LENGTH) throw new BodyTooLongError();
	const body = parseJson(text);
	return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
}

function parseJson(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return null;
	}
}
