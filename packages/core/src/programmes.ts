import { fail, ok, type Deps, type Result } from "./deps";
import { isSlug } from "./random";

export interface ProgrammeItem {
  /** How long it takes. Start times are worked out from these, so they can't disagree. */
  minutes: number;
  title: string;
  /** Who leads it. */
  lead: string | null;
  /** Stands out on the page. */
  highlight: boolean;
}

/** An event's order of events, hosted as a page for a dynamic code. */
export interface Programme {
  title: string;
  /** Shown beside the logo at the top of the page. */
  organiser: string | null;
  /** "YYYY-MM-DD", as written on the invitation: no time zone. */
  date: string | null;
  venue: string | null;
  /** "HH:MM", 24-hour, local to the event. */
  startsAt: string;
  items: ProgrammeItem[];
}

export const MAX_PROGRAMME_ITEMS = 60;
export const MAX_PROGRAMME_TITLE_LENGTH = 200;
const MAX_LINE_LENGTH = 200;
const MAX_ITEM_MINUTES = 600;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/** True for a real calendar day written "YYYY-MM-DD" (so not 2027-02-30). */
function isDate(value: string): boolean {
  const date = new Date(`${value}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

/** The programme to store: trimmed, blanks as null, unknown fields dropped. Takes raw request input. */
export function validateProgramme(input: unknown): Result<Programme, "bad_programme"> {
  const bad = (message: string) => fail("bad_programme", message);
  const raw = isRecord(input) ? input : {};

  const title = text(raw.title);
  if (!title) return bad("Give your programme a title.");
  if (title.length > MAX_PROGRAMME_TITLE_LENGTH) {
    return bad(`That title is too long. Keep it under ${MAX_PROGRAMME_TITLE_LENGTH} characters.`);
  }
  const organiser = text(raw.organiser);
  if (organiser.length > MAX_LINE_LENGTH) return bad("That organiser name is too long. Make it shorter.");
  const venue = text(raw.venue);
  if (venue.length > MAX_LINE_LENGTH) return bad("That venue is too long. Make it shorter.");
  const date = text(raw.date);
  if (date && !isDate(date)) return bad("That date doesn't look right. Pick it again.");
  const startsAt = text(raw.startsAt);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(startsAt)) return bad("Choose what time your programme starts.");

  const rawItems = Array.isArray(raw.items) ? raw.items : [];
  if (rawItems.length === 0) return bad("Add at least one item to your programme.");
  if (rawItems.length > MAX_PROGRAMME_ITEMS) return bad(`That's too many items. Keep it to ${MAX_PROGRAMME_ITEMS} or fewer.`);
  const items: ProgrammeItem[] = [];
  for (const [i, value] of rawItems.entries()) {
    const item = isRecord(value) ? value : {};
    const name = text(item.title);
    const lead = text(item.lead);
    if (!name) return bad(`Item ${i + 1} is empty. Add what happens, or remove it.`);
    if (name.length > MAX_LINE_LENGTH || lead.length > MAX_LINE_LENGTH) return bad(`Item ${i + 1} is too long. Make it shorter.`);
    const minutes = item.minutes;
    if (typeof minutes !== "number" || !Number.isInteger(minutes) || minutes < 1 || minutes > MAX_ITEM_MINUTES) {
      return bad(`Item ${i + 1} needs a length, from 1 to ${MAX_ITEM_MINUTES} minutes.`);
    }
    items.push({ minutes, title: name, lead: lead || null, highlight: item.highlight === true });
  }
  return ok({ title, organiser: organiser || null, date: date || null, venue: venue || null, startsAt, items });
}

/** When each item starts, and when the last one ends, in minutes after midnight on the first day. */
export function programmeTimes(programme: Pick<Programme, "startsAt" | "items">): { starts: number[]; end: number } {
  const [hours, minutes] = programme.startsAt.split(":").map(Number);
  let at = hours * 60 + minutes;
  const starts = programme.items.map((item) => {
    const start = at;
    at += item.minutes;
    return start;
  });
  return { starts, end: at };
}

/** The programme behind the user's code, or null when the code isn't theirs, is deleted or has none. */
export async function getProgramme(deps: Deps, userId: string, codeId: string): Promise<Programme | null> {
  const row = await deps.db
    .prepare(
      `SELECT p.content_json FROM programmes p JOIN codes c ON c.id = p.code_id
       WHERE c.id = ? AND c.user_id = ? AND c.deleted_at IS NULL`,
    )
    .bind(codeId, userId)
    .first<{ content_json: string }>();
  return row ? (JSON.parse(row.content_json) as Programme) : null;
}

/** What the public page shows for a slug: the programme and its code's look. Null when there is none. */
export async function getPublicProgramme(
  deps: Deps,
  slug: string,
): Promise<{ programme: Programme; style: unknown; logo: string | null } | null> {
  if (!isSlug(slug)) return null;
  const row = await deps.db
    .prepare(
      `SELECT p.content_json, c.style_json, c.logo FROM programmes p JOIN codes c ON c.id = p.code_id
       WHERE c.slug = ? AND c.deleted_at IS NULL`,
    )
    .bind(slug)
    .first<{ content_json: string; style_json: string | null; logo: string | null }>();
  if (!row) return null;
  return {
    programme: JSON.parse(row.content_json) as Programme,
    style: row.style_json === null ? null : JSON.parse(row.style_json),
    logo: row.logo,
  };
}
