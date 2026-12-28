-- An event programme we host as a page (qr.ashiangmor.com/p/<slug>) for a dynamic code.
--
-- One per code: the code is an ordinary dynamic code whose destination is that page, so its short
-- link, scans, style, logo and delete all work as they do for any link. content_json is a Programme
-- (packages/core/src/programmes.ts), checked by validateProgramme before it is stored.
-- deleteCode removes the row.

CREATE TABLE programmes (
  code_id TEXT PRIMARY KEY REFERENCES codes(id),
  content_json TEXT NOT NULL
);
