import type { Programme } from "@qr-daddy/core";
import { formatDay } from "@/lib/format";

export { programmeTimes } from "@qr-daddy/core";

/** The hosted page on this site; `programmeUrl` in core is the same page's full address. */
export const programmePath = (slug: string) => `/p/${slug}`;

/** "10:05 AM" for 605 minutes after midnight. Times past midnight wrap round. */
export function clockTime(minutes: number): string {
	const hours = Math.floor(minutes / 60) % 24;
	return `${hours % 12 || 12}:${String(minutes % 60).padStart(2, "0")} ${hours < 12 ? "AM" : "PM"}`;
}

/** "Fri 15 Jan 2027" for "2027-01-15". */
export const programmeDate = (isoDate: string) => `${formatDay(isoDate)} ${isoDate.slice(0, 4)}`;

export const EMPTY_PROGRAMME: Programme = {
	title: "",
	organiser: null,
	date: null,
	venue: null,
	startsAt: "10:00",
	items: [],
};
