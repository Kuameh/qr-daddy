import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import {
  createCode,
  deleteCode,
  getProgramme,
  getPublicProgramme,
  listCodes,
  programmeTimes,
  resolveSlug,
  updateCode,
  validateProgramme,
} from "../src";
import { signIn, testDeps, unwrap } from "./helpers";

const item = (minutes: number, title: string, lead = "MC") => ({ minutes, title, lead, highlight: false });
const PROGRAMME = { title: "Launch day", organiser: "", date: "2027-01-15", venue: " Hall ", startsAt: "10:00", items: [item(5, "Welcome"), item(25, "Talk", "")] };

describe("validateProgramme", () => {
  it("trims, turns blanks into null and drops what it doesn't know", () => {
    expect(unwrap(validateProgramme({ ...PROGRAMME, extra: 1 }))).toEqual({
      title: "Launch day", organiser: null, date: "2027-01-15", venue: "Hall", startsAt: "10:00",
      items: [{ minutes: 5, title: "Welcome", lead: "MC", highlight: false }, { minutes: 25, title: "Talk", lead: null, highlight: false }],
    });
  });

  it.each([
    [null, "title"],
    [{ ...PROGRAMME, title: " " }, "title"],
    [{ ...PROGRAMME, title: "x".repeat(201) }, "too long"],
    [{ ...PROGRAMME, date: "2027-02-30" }, "date"],
    [{ ...PROGRAMME, startsAt: "24:00" }, "time"],
    [{ ...PROGRAMME, items: [] }, "at least one"],
    [{ ...PROGRAMME, items: Array(61).fill(item(5, "x")) }, "too many"],
    [{ ...PROGRAMME, items: [item(5, "ok"), item(5, "")] }, "Item 2 is empty"],
    [{ ...PROGRAMME, items: [item(0, "x")] }, "Item 1 needs a length"],
    [{ ...PROGRAMME, items: [{ ...item(5, "x"), minutes: "5" }] }, "Item 1 needs a length"],
  ])("refuses %#", (input, message) => {
    const result = validateProgramme(input);
    expect(result).toMatchObject({ ok: false, code: "bad_programme" });
    expect(!result.ok && result.message).toContain(message);
  });

  it("works start times out from the lengths, past midnight too", () => {
    expect(programmeTimes({ startsAt: "23:50", items: [item(5, "a"), item(10, "b")] })).toEqual({ starts: [1430, 1435], end: 1445 });
  });
});

describe("programme codes", () => {
  it("is a dynamic code that points to the page we host", async () => {
    const { deps } = testDeps();
    const user = await signIn(deps);
    const logo = "data:image/png;base64,AAAA";
    const code = unwrap(await createCode(deps, user.id, { programme: PROGRAMME, style: { pattern: "dots" }, logo }));
    const page = `https://qr.ashiangmor.com/p/${code.slug}`;
    expect(code).toMatchObject({ kind: "dynamic", contentType: "link", title: "Launch day", destination: page });
    expect(await resolveSlug(deps, code.slug)).toEqual({ codeId: code.id, destination: page });
    expect(await getPublicProgramme(deps, code.slug)).toMatchObject({ programme: { venue: "Hall" }, style: { pattern: "dots" }, logo });
    expect((await listCodes(deps, user.id)).map((c) => c.id)).toEqual([code.id]);
  });

  it("changes the page and the code's name, keeping the short link", async () => {
    const { deps } = testDeps();
    const user = await signIn(deps);
    const code = unwrap(await createCode(deps, user.id, { programme: PROGRAMME }));
    const changed = unwrap(await updateCode(deps, user.id, code.id, { programme: { ...PROGRAMME, title: "New name", startsAt: "09:30" } }));
    expect(changed).toMatchObject({ title: "New name", slug: code.slug, destination: code.destination });
    expect(await getProgramme(deps, user.id, code.id)).toMatchObject({ startsAt: "09:30" });
    expect(await updateCode(deps, user.id, code.id, { programme: { ...PROGRAMME, items: [] } })).toMatchObject({ ok: false, code: "bad_programme" });
    expect(unwrap(await updateCode(deps, user.id, code.id, { style: { pattern: "square" } })).title).toBe("New name");
  });

  it("retries a taken slug without leaving a stray programme", async () => {
    const { deps } = testDeps();
    const user = await signIn(deps);
    const taken = unwrap(await createCode(deps, user.id, { destination: "https://example.com" })).slug;
    const slugs = [taken, "Fresh1"];
    const code = unwrap(await createCode({ ...deps, newSlug: () => slugs.shift()! }, user.id, { programme: PROGRAMME }));
    expect(code.destination).toBe("https://qr.ashiangmor.com/p/Fresh1");
    expect(await getPublicProgramme(deps, taken)).toBeNull();
  });

  it("keeps other people out, and only replaces a programme with a programme", async () => {
    const { deps } = testDeps();
    const [owner, other] = [await signIn(deps), await signIn(deps)];
    const code = unwrap(await createCode(deps, owner.id, { programme: PROGRAMME }));
    const link = unwrap(await createCode(deps, owner.id, { destination: "https://example.com" }));
    expect(await getProgramme(deps, other.id, code.id)).toBeNull();
    expect(await updateCode(deps, other.id, code.id, { programme: { ...PROGRAMME, title: "Mine" } })).toMatchObject({ ok: false, code: "not_found" });
    expect(await getProgramme(deps, owner.id, code.id)).toMatchObject({ title: "Launch day" });
    expect(await updateCode(deps, owner.id, link.id, { programme: PROGRAMME })).toMatchObject({ ok: false, code: "not_found" });
    expect(await getProgramme(deps, owner.id, link.id)).toBeNull();
  });

  it("goes with its code", async () => {
    const { deps } = testDeps();
    const user = await signIn(deps);
    const code = unwrap(await createCode(deps, user.id, { programme: PROGRAMME }));
    unwrap(await deleteCode(deps, user.id, code.id));
    expect(await getPublicProgramme(deps, code.slug)).toBeNull();
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM programmes WHERE code_id = ?").bind(code.id).first("n")).toBe(0);
  });
});
