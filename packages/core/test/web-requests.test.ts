import { describe, expect, it } from "vitest";
// The web app has no test setup of its own; these helpers only need web standards, so they run here.
import { safeNextPath } from "../../../apps/web/src/lib/safe-next";
import { handle, jsonBody } from "../../../apps/web/src/lib/server/api";
import { isFromOurPages, isLocalRequest, linkOrigin } from "../../../apps/web/src/lib/server/origin";

const APP = "https://qr.ashiangmor.com";
const post = (headers: Record<string, string> = {}, url = `${APP}/api/codes`, body = "{}") =>
  new Request(url, { method: "POST", headers, body });

describe("safeNextPath", () => {
  it("keeps paths on this site", () => {
    expect(safeNextPath("/app/codes/1?x=1#y")).toBe("/app/codes/1?x=1#y");
  });

  it.each(["https://evil.example", "//evil.example", "/\\evil.example", "/\t/evil.example", "/.//evil.example", "/a/..//evil.example", "/./\\evil.example", "javascript:alert(1)", ""])(
    "falls back for %j",
    (next) => expect(safeNextPath(next)).toBe("/app"),
  );
});

describe("isFromOurPages", () => {
  it.each([
    [{ "Sec-Fetch-Site": "same-origin", Origin: APP }, true],
    [{ "Sec-Fetch-Site": "same-origin", Origin: "null" }, true],
    [{ "Sec-Fetch-Site": "same-site", Origin: "https://other.ashiangmor.com" }, false],
    [{ "Sec-Fetch-Site": "cross-site", Origin: "https://evil.example" }, false],
    [{ Origin: APP }, true],
    [{ Origin: "https://evil.example" }, false],
    [{ Origin: "null" }, false],
    [{}, true],
  ] as [Record<string, string>, boolean][])("%j is %s", (headers, ours) => {
    expect(isFromOurPages(post(headers))).toBe(ours);
  });
});

describe("isLocalRequest", () => {
  it("isn't fooled on the live site by a forged host", () => {
    const forged = post({ "CF-Ray": "8f1-ACC" }, "https://localhost/api/auth/link");
    expect(isLocalRequest(forged)).toBe(false);
    expect(linkOrigin(forged)).toBe(APP);
    expect(linkOrigin(post({}, "http://localhost:3100/api/auth/link"))).toBe("http://localhost:3100");
  });
});

describe("handle", () => {
  const echo = (request: Request) => handle(request, async () => Response.json(await jsonBody(request)));

  it("refuses another site's request before running it", async () => {
    let ran = false;
    const response = await handle(post({ "Sec-Fetch-Site": "cross-site" }), async () => {
      ran = true;
      return new Response();
    });
    expect([response.status, ran]).toEqual([403, false]);
  });

  it("refuses a body too big to be real, and reads anything smaller", async () => {
    expect((await echo(post({}, APP, JSON.stringify({ a: "x".repeat(400_000) })))).status).toBe(413);
    const logo = "x".repeat(200_000);
    expect(await (await echo(post({}, APP, JSON.stringify({ logo })))).json()).toEqual({ logo });
    expect(await (await echo(post({}, APP, "not json"))).json()).toBeNull();
  });
});
