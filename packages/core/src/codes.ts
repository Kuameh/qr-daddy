import { DataTooLongError, encode } from "@qr-daddy/qr";
import { clock, DAY_MS, fail, ok, type Deps, type Failure, type Result } from "./deps";
import { validateProgramme } from "./programmes";
import { isSlug, randomSlug } from "./random";

export const SHORT_LINK_ORIGIN = "https://q.ashiangmor.com";
export const APP_ORIGIN = "https://qr.ashiangmor.com";

/** Where we host the programme behind a dynamic code: the code's own slug, on the app. */
export const programmeUrl = (slug: string) => `${APP_ORIGIN}/p/${slug}`;

const MAX_DESTINATION_LENGTH = 2048;
/** Roughly what one QR code holds; the generator stops well before this. */
/** Longest name a code can have. The web app trims generated names to this too. */
export const MAX_TITLE_LENGTH = 120;
const MAX_STYLE_LENGTH = 10_000;
/**
 * Longest logo, in characters of its data URL: about 146 KB of image once decoded (the message
 * says 140 KB to stay under it). The browser shrinks the saved copy to 512 px first, which keeps
 * nearly all logos far below this.
 */
export const MAX_LOGO_LENGTH = 200_000;
/** Live codes one person can keep. With full-size logos that is about 40 MB of the shared database. */
export const MAX_CODES_PER_USER = 200;
// The logo ends up inside SVG markup, so only plain base64 raster images get through.
const LOGO_PATTERN = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const SLUG_ATTEMPTS = 5;

export type CodeKind = "dynamic" | "static";
/** What a code holds. Dynamic codes are always links. */
export type ContentType = "link" | "wifi" | "contact" | "sms" | "email";
const CONTENT_TYPES: readonly ContentType[] = ["link", "wifi", "contact", "sms", "email"];

interface CodeFields {
  id: string;
  /**
   * Dynamic: the link the short link sends people to.
   * Static: the exact text the QR code encodes (a link, a WIFI: string, a vCard…).
   */
  destination: string;
  title: string | null;
  /** Whatever JSON the app saved; this package doesn't interpret it. */
  style: unknown;
  createdAt: number;
  updatedAt: number;
}

type DynamicFields = {
  kind: "dynamic";
  contentType: "link";
  slug: string;
  /** What the QR code encodes: `https://q.ashiangmor.com/<slug>`. */
  shortUrl: string;
};

type StaticFields = { kind: "static"; contentType: ContentType; slug: null; shortUrl: null };

interface LogoField {
  /** The logo in the middle of the code as a data URL (PNG, JPEG or WebP), or null for none. */
  logo: string | null;
}

export type DynamicCode = CodeFields & DynamicFields & LogoField;
export type StaticCode = CodeFields & StaticFields & LogoField;
export type Code = DynamicCode | StaticCode;

/**
 * A code in the list. The logo itself isn't loaded (it can be 200,000 characters), only whether
 * there is one, so the thumbnail can encode with the same error correction as the print.
 * Static codes have no scans, so their counts are always zero.
 */
export type CodeWithStats = CodeFields & (DynamicFields | StaticFields) & {
  hasLogo: boolean;
  totalScans: number;
  /** Scans in the 7 days up to now (rolling, not calendar days). */
  scansLast7Days: number;
  /** Scans per UTC day for the last 7 days, oldest first, today last. For sparklines. */
  dailyScans: number[];
  /** Epoch ms of the latest scan, or null when it has never been scanned. */
  lastScannedAt: number | null;
};

export interface CodeInput {
  /** Defaults to "dynamic". */
  kind?: CodeKind;
  /** Required for static codes; dynamic codes are always "link". */
  contentType?: ContentType;
  /** Required unless `programme` is given: a programme code points to the page we host for it. */
  destination?: string;
  /**
   * An event programme to host (see validateProgramme, which checks it). Dynamic codes only.
   * Its title names the code when `title` is blank.
   */
  programme?: unknown;
  /** Blank or null means no title. */
  title?: string | null;
  /** Any JSON-serialisable value; null means none. */
  style?: unknown;
  /** A data URL (see `validateLogo`). Blank or null means no logo. */
  logo?: string | null;
}

/** Omitted fields are left as they are. A static code's destination can't change. A new `programme` renames the code to its title unless `title` is given too. */
export type CodePatch = Partial<Pick<CodeInput, "destination" | "title" | "style" | "logo" | "programme">>;

export type CodeInputFailure =
  | "bad_destination"
  | "bad_content_type"
  | "title_too_long"
  | "style_too_large"
  | "bad_logo"
  | "fixed_content"
  | "bad_programme"
  | "too_many_codes";

/** The KV value stored under each slug. */
export interface LinkTarget {
  codeId: string;
  destination: string;
}

interface CodeRow {
  id: string;
  kind: CodeKind;
  content_type: ContentType;
  slug: string | null;
  destination: string;
  title: string | null;
  style_json: string | null;
  created_at: number;
  updated_at: number;
}

type LogoRow = CodeRow & { logo: string | null };

// Every column but the logo, which only single-code reads load.
const SUMMARY_COLUMNS = "id, kind, content_type, slug, destination, title, style_json, created_at, updated_at";
const CODE_COLUMNS = `${SUMMARY_COLUMNS}, logo`;

function toCode(row: LogoRow): Code {
  return { ...toSummary(row), logo: row.logo };
}

function toSummary(row: CodeRow): CodeFields & (DynamicFields | StaticFields) {
  const fields: CodeFields = {
    id: row.id,
    destination: row.destination,
    title: row.title,
    style: row.style_json === null ? null : JSON.parse(row.style_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
  if (row.kind === "static") return { ...fields, kind: "static", contentType: row.content_type, slug: null, shortUrl: null };
  const slug = row.slug!;
  return { ...fields, kind: "dynamic", contentType: "link", slug, shortUrl: `${SHORT_LINK_ORIGIN}/${slug}` };
}

/** The trimmed destination when it's an http(s) link of at most 2048 characters. */
export function validateDestination(destination: string): Result<string, "bad_destination"> {
  const trimmed = destination.trim();
  if (trimmed.length > MAX_DESTINATION_LENGTH) {
    return fail("bad_destination", "That link is too long. Use one under 2,048 characters.");
  }
  const url = URL.parse(trimmed);
  if (!url || (url.protocol !== "https:" && url.protocol !== "http:") || !url.hostname) {
    return fail("bad_destination", "That link doesn't work. Check it starts with https://");
  }
  return ok(trimmed);
}

/**
 * A static code's content, stored exactly as the QR code encodes it (no trimming). It must fit in a
 * QR code at the error correction Your codes renders with (higher with a logo), so a saved code can
 * always be drawn.
 */
function validateStaticContent(content: string, withLogo: boolean): Result<string, "bad_destination"> {
  if (!content.trim()) return fail("bad_destination", "There's nothing in this code yet. Add what it should hold.");
  try {
    encode(content, { withLogo });
  } catch (err) {
    if (err instanceof DataTooLongError) {
      return fail(
        "bad_destination",
        withLogo
          ? "That's too much to fit in one QR code with a logo. Make it shorter or remove the logo."
          : "That's too much to fit in one QR code. Make it shorter.",
      );
    }
    throw err;
  }
  return ok(content);
}

/**
 * The logo to store, or null for none (null, undefined and "" all mean none). It must be a base64
 * PNG, JPEG or WebP data URL of at most {@link MAX_LOGO_LENGTH} characters.
 */
export function validateLogo(logo: string | null | undefined): Result<string | null, "bad_logo"> {
  if (!logo) return ok(null);
  if (logo.length > MAX_LOGO_LENGTH || !LOGO_PATTERN.test(logo)) {
    return fail("bad_logo", "We can't keep that logo. Use a PNG, JPG or WebP image under 140 KB.");
  }
  return ok(logo);
}

function validateTitle(title: string | null | undefined): Result<string | null, "title_too_long"> {
  const trimmed = title?.trim() || null;
  if (trimmed && trimmed.length > MAX_TITLE_LENGTH) {
    return fail("title_too_long", `That name is too long. Keep it under ${MAX_TITLE_LENGTH} characters.`);
  }
  return ok(trimmed);
}

function serializeStyle(style: unknown): Result<string | null, "style_too_large"> {
  const json = style === undefined || style === null ? null : JSON.stringify(style);
  if (json && json.length > MAX_STYLE_LENGTH) {
    return fail("style_too_large", "That design has too many settings to save. Remove some and try again.");
  }
  return ok(json);
}

/** SQL that is true while the user can add a code. Part of the insert itself, so parallel requests can't pass it together. */
const belowCodeLimit = (userId: string) =>
  `(SELECT COUNT(*) FROM codes WHERE user_id = ${userId} AND deleted_at IS NULL) < ${MAX_CODES_PER_USER}`;

/**
 * Saves a code for the user, up to {@link MAX_CODES_PER_USER} live ones. `userId` must come from the session.
 *
 * Dynamic (the default): gets a fresh 6-character slug and is published to KV so it scans straight away.
 * Static: stores the exact QR text, with no slug and nothing in KV. Saving the same content again
 * returns the user's existing code with the new style (an upsert on the partial unique index
 * `codes_user_static_destination`), so repeat downloads never add a second row.
 */
export function createCode(
  deps: Deps,
  userId: string,
  input: CodeInput & { kind?: "dynamic" },
): Promise<Result<DynamicCode, CodeInputFailure>>;
export function createCode(deps: Deps, userId: string, input: CodeInput): Promise<Result<Code, CodeInputFailure>>;
export async function createCode(
  deps: Deps,
  userId: string,
  input: CodeInput,
): Promise<Result<Code, CodeInputFailure>> {
  const kind = input.kind ?? "dynamic";
  const contentType = input.contentType ?? "link";
  if (!CONTENT_TYPES.includes(contentType) || (kind === "dynamic" && contentType !== "link")) {
    return fail("bad_content_type", "We couldn't tell what this code holds. Reload the page and try again.");
  }
  const logo = validateLogo(input.logo);
  if (!logo.ok) return logo;
  const programme = kind === "dynamic" && input.programme !== undefined ? validateProgramme(input.programme) : null;
  if (programme && !programme.ok) return programme;
  // A programme's destination is its own page, known once the slug is.
  const content = input.destination ?? "";
  const destination = programme
    ? ok("")
    : kind === "static" ? validateStaticContent(content, logo.value !== null) : validateDestination(content);
  if (!destination.ok) return destination;
  const title = validateTitle(input.title?.trim() || programme?.value.title.slice(0, MAX_TITLE_LENGTH));
  if (!title.ok) return title;
  const style = serializeStyle(input.style);
  if (!style.ok) return style;

  const now = clock(deps);
  const id = crypto.randomUUID();
  if (kind === "static") {
    // A title the user has since changed is kept; the style and logo are the ones just downloaded
    // (no logo clears a saved one).
    const row = await deps.db
      .prepare(
        `INSERT INTO codes (id, user_id, kind, content_type, slug, destination, title, style_json, logo, created_at, updated_at)
         SELECT ?1, ?2, 'static', ?3, NULL, ?4, ?5, ?6, ?7, ?8, ?8
         WHERE ${belowCodeLimit("?2")}
           OR EXISTS (SELECT 1 FROM codes WHERE user_id = ?2 AND destination = ?4 AND kind = 'static' AND deleted_at IS NULL)
         ON CONFLICT (user_id, destination) WHERE kind = 'static' AND deleted_at IS NULL
         DO UPDATE SET style_json = excluded.style_json, logo = excluded.logo,
           title = COALESCE(codes.title, excluded.title), updated_at = excluded.updated_at
         RETURNING ${CODE_COLUMNS}`,
      )
      .bind(id, userId, contentType, destination.value, title.value, style.value, logo.value, now)
      .first<LogoRow>();
    return row ? ok(toCode(row)) : tooManyCodes();
  }

  for (let attempt = 0; attempt < SLUG_ATTEMPTS; attempt++) {
    const slug = (deps.newSlug ?? randomSlug)();
    const pointsTo = programme ? programmeUrl(slug) : destination.value;
    const statements = [
      deps.db
        .prepare(
          `INSERT INTO codes (id, user_id, slug, destination, title, style_json, logo, created_at, updated_at)
           SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8 WHERE ${belowCodeLimit("?2")}
           ON CONFLICT (slug) DO NOTHING RETURNING ${CODE_COLUMNS}`,
        )
        .bind(id, userId, slug, pointsTo, title.value, style.value, logo.value, now),
    ];
    if (programme) {
      // Same transaction, and nothing to insert when the slug was taken or the person is at the limit.
      statements.push(
        deps.db
          .prepare("INSERT INTO programmes (code_id, content_json) SELECT id, ? FROM codes WHERE id = ?")
          .bind(JSON.stringify(programme.value), id),
      );
    }
    const [inserted] = await deps.db.batch<LogoRow>(statements);
    const row = inserted.results[0];
    if (row) {
      await cacheLink(deps, slug, { codeId: id, destination: pointsTo });
      return ok(toCode(row));
    }
    const room = await deps.db.prepare(`SELECT ${belowCodeLimit("?1")} AS room`).bind(userId).first<number>("room");
    if (!room) return tooManyCodes();
  }
  throw new Error(`No free slug after ${SLUG_ATTEMPTS} attempts`);
}

/**
 * Updates the user's code. A new destination is written through to KV so scans follow it at once.
 * A static code's content is the code itself, so changing its destination fails with `fixed_content`.
 */
export async function updateCode(
  deps: Deps,
  userId: string,
  codeId: string,
  patch: CodePatch,
): Promise<Result<Code, CodeInputFailure | "not_found">> {
  const sets: string[] = [];
  const values: unknown[] = [];
  if (patch.destination !== undefined) {
    const destination = validateDestination(patch.destination);
    if (!destination.ok) {
      // A static code's content can't change at all; say that rather than "enter a link".
      return (await kindAndContent(deps, userId, codeId))?.kind === "static" ? fixedContent() : destination;
    }
    sets.push("destination = ?");
    values.push(destination.value);
  }
  const programme = patch.programme !== undefined ? validateProgramme(patch.programme) : null;
  if (programme && !programme.ok) return programme;
  const newTitle = patch.title ?? programme?.value.title.slice(0, MAX_TITLE_LENGTH) ?? patch.title;
  if (newTitle !== undefined) {
    const title = validateTitle(newTitle);
    if (!title.ok) return title;
    sets.push("title = ?");
    values.push(title.value);
  }
  if (patch.style !== undefined) {
    const style = serializeStyle(patch.style);
    if (!style.ok) return style;
    sets.push("style_json = ?");
    values.push(style.value);
  }
  if (patch.logo !== undefined) {
    const logo = validateLogo(patch.logo);
    if (!logo.ok) return logo;
    if (logo.value !== null) {
      // A logo raises the error correction, so a static code's content must still fit with it.
      const current = await kindAndContent(deps, userId, codeId);
      if (!current) return notFound();
      if (current.kind === "static") {
        const fits = validateStaticContent(current.destination, true);
        if (!fits.ok) return fits;
      }
    }
    sets.push("logo = ?");
    values.push(logo.value);
  }
  sets.push("updated_at = ?");
  values.push(clock(deps));
  const onlyDynamic = patch.destination !== undefined ? " AND kind = 'dynamic'" : "";
  // A programme can only replace one: a plain link or static code has no page to put it on.
  const onlyProgramme = programme ? " AND EXISTS (SELECT 1 FROM programmes p WHERE p.code_id = codes.id)" : "";

  const statements = [
    deps.db
      .prepare(
        `UPDATE codes SET ${sets.join(", ")} WHERE id = ? AND user_id = ? AND deleted_at IS NULL${onlyDynamic}${onlyProgramme} RETURNING ${CODE_COLUMNS}`,
      )
      .bind(...values, codeId, userId),
  ];
  if (programme) {
    statements.push(
      deps.db
        .prepare(
          `UPDATE programmes SET content_json = ?
           WHERE code_id = (SELECT id FROM codes WHERE id = ? AND user_id = ? AND deleted_at IS NULL)`,
        )
        .bind(JSON.stringify(programme.value), codeId, userId),
    );
  }
  const [updated] = await deps.db.batch<LogoRow>(statements);
  const row = updated.results[0];
  if (!row) {
    // Nothing changed either way; this read only picks the message.
    if (onlyDynamic && (await kindAndContent(deps, userId, codeId))?.kind === "static") return fixedContent();
    return notFound();
  }
  if (patch.destination !== undefined && row.slug !== null) {
    await putLink(deps, row.slug, { codeId: row.id, destination: row.destination });
  }
  return ok(toCode(row));
}

/**
 * The user's live codes of both kinds, newest first, with scan counts (zero for static codes).
 * Logos aren't loaded, only `hasLogo`; `getCode` has the logo.
 */
export async function listCodes(deps: Deps, userId: string): Promise<CodeWithStats[]> {
  const now = clock(deps);
  const firstDay = now - (now % DAY_MS) - 6 * DAY_MS;
  const [codes, daily] = await deps.db.batch([
    deps.db
      .prepare(
        `SELECT ${SUMMARY_COLUMNS}, logo IS NOT NULL AS has_logo,
           (SELECT COUNT(*) FROM scans s WHERE s.code_id = c.id) AS total_scans,
           (SELECT COUNT(*) FROM scans s WHERE s.code_id = c.id AND s.scanned_at >= ?2) AS recent_scans,
           (SELECT MAX(s.scanned_at) FROM scans s WHERE s.code_id = c.id) AS last_scanned_at
         FROM codes c WHERE c.user_id = ?1 AND c.deleted_at IS NULL ORDER BY c.created_at DESC`,
      )
      .bind(userId, now - 7 * DAY_MS),
    deps.db
      .prepare(
        `SELECT s.code_id AS code_id, CAST((s.scanned_at - ?2) / ${DAY_MS} AS INTEGER) AS day, COUNT(*) AS scans
         FROM scans s JOIN codes c ON c.id = s.code_id
         WHERE c.user_id = ?1 AND c.deleted_at IS NULL AND s.scanned_at >= ?2 GROUP BY 1, 2`,
      )
      .bind(userId, firstDay),
  ]);

  const perCode = new Map<string, number[]>();
  for (const row of daily.results as { code_id: string; day: number; scans: number }[]) {
    const days = perCode.get(row.code_id) ?? Array<number>(7).fill(0);
    days[row.day] = row.scans;
    perCode.set(row.code_id, days);
  }
  type ListRow = CodeRow & { has_logo: number; total_scans: number; recent_scans: number; last_scanned_at: number | null };
  return (codes.results as ListRow[]).map(
    (row) => ({
      ...toSummary(row),
      hasLogo: row.has_logo === 1,
      totalScans: row.total_scans,
      scansLast7Days: row.recent_scans,
      dailyScans: perCode.get(row.id) ?? Array<number>(7).fill(0),
      lastScannedAt: row.last_scanned_at,
    }),
  );
}

/** A live code's kind and content, without its logo: what updateCode needs for its checks. */
function kindAndContent(deps: Deps, userId: string, codeId: string): Promise<Pick<CodeRow, "kind" | "destination"> | null> {
  return deps.db
    .prepare("SELECT kind, destination FROM codes WHERE id = ? AND user_id = ? AND deleted_at IS NULL")
    .bind(codeId, userId)
    .first<Pick<CodeRow, "kind" | "destination">>();
}

/** The user's code, or null when it doesn't exist, is deleted or belongs to someone else. */
export async function getCode(deps: Deps, userId: string, codeId: string): Promise<Code | null> {
  const row = await deps.db
    .prepare(`SELECT ${CODE_COLUMNS} FROM codes WHERE id = ? AND user_id = ? AND deleted_at IS NULL`)
    .bind(codeId, userId)
    .first<LogoRow>();
  return row ? toCode(row) : null;
}

/**
 * Soft-deletes the user's code (its slug is never reused), deletes its logo, style, scans and programme, and
 * removes the slug from KV, so scans get the "not active" page. A static code has no slug: printed copies
 * keep working, because the content is in the code itself.
 */
export async function deleteCode(
  deps: Deps,
  userId: string,
  codeId: string,
): Promise<Result<void, "not_found">> {
  const now = clock(deps);
  const row = await deps.db
    .prepare(
      "UPDATE codes SET deleted_at = ?, updated_at = ?, logo = NULL, style_json = NULL WHERE id = ? AND user_id = ? AND deleted_at IS NULL RETURNING slug",
    )
    .bind(now, now, codeId, userId)
    .first<{ slug: string | null }>();
  if (!row) return notFound();
  await deps.db.batch([
    deps.db.prepare("DELETE FROM scans WHERE code_id = ?").bind(codeId),
    deps.db.prepare("DELETE FROM programmes WHERE code_id = ?").bind(codeId),
  ]);
  if (row.slug !== null) await deps.kv.delete(row.slug);
  return ok();
}

/**
 * Where a slug points, for the redirect Worker. Reads KV first; on a miss, reads D1 and writes the
 * answer back to KV. Null for malformed, unknown and deleted slugs.
 */
export async function resolveSlug(deps: Deps, slug: string): Promise<LinkTarget | null> {
  if (!isSlug(slug)) return null;
  const cached = await deps.kv.get<LinkTarget>(slug, "json");
  if (cached) return cached;
  const row = await deps.db
    .prepare("SELECT id, destination FROM codes WHERE slug = ? AND deleted_at IS NULL")
    .bind(slug)
    .first<{ id: string; destination: string }>();
  if (!row) return null;
  const target = { codeId: row.id, destination: row.destination };
  await cacheLink(deps, slug, target);
  return target;
}

/**
 * KV is a cache in front of D1, which stays the source of truth. Entries expire so that a
 * write-through racing a delete or an out-of-order update can be wrong for minutes, not forever.
 */
export const LINK_CACHE_TTL_SECONDS = 600;

function putLink(deps: Deps, slug: string, target: LinkTarget): Promise<void> {
  return deps.kv.put(slug, JSON.stringify(target), { expirationTtl: LINK_CACHE_TTL_SECONDS });
}

/**
 * putLink for when D1 already answers for the slug, so a refused write only costs speed. KV refuses
 * more than one write a second to a slug (many people scanning at once) and writes over the daily
 * quota; neither may stop a printed code from working.
 */
async function cacheLink(deps: Deps, slug: string, target: LinkTarget): Promise<void> {
  await putLink(deps, slug, target).catch((error) => console.error("Short link not cached", error));
}

function tooManyCodes(): Failure<"too_many_codes"> {
  return fail("too_many_codes", `You've saved ${MAX_CODES_PER_USER} codes, which is the most we can keep for you. Delete one you don't use, then try again.`);
}

function fixedContent(): Failure<"fixed_content"> {
  return fail("fixed_content", "This code holds its content in the pattern itself, so it can't be changed. Make a new code instead.");
}

function notFound(): Failure<"not_found"> {
  return fail("not_found", "We couldn't find that QR code. It may have been deleted.");
}
