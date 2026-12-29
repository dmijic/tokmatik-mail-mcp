import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { connect, filters, get, Inbox, list, read, search, uidOf } from "../dist/mail.js";
import { attachment, limit, parts, plain, safeName, unpack, wire } from "../dist/mime.js";

const part = (buf, name = "a.txt", type = "text/plain") => ({
  type,
  size: buf.length,
  dispositionParameters: { filename: name },
});
test("Strict inputs, identifiers and bounds", () => {
  for (const bad of [
    { host: "x" },
    { limit: 26 },
    { limit: 0 },
    { cursor: "1:0" },
    { path: "../" },
    { password: "x" },
  ])
    assert.throws(() => list.parse(bad));
  assert.throws(() => get.parse({ id: "1:2", attachmentId: "../" }));
  assert.throws(() => read.parse({ id: "1:2", offset: 48001 }));
  assert.throws(() => uidOf("7:2", "8"));
  assert.throws(() => uidOf("7:9999999999", "7"));
});
test("Search, NFC, dates and Seen", () => {
  assert.throws(() => filters({}, true));
  assert.throws(() => search.parse({ since: "2026-02-29" }));
  assert.throws(() => filters({ since: "2026-03-03", before: "2026-03-03" }, true));
  const q = filters(
    { subject: "c\u030c", sender: "ivan", unread: true, since: "2026-03-01", before: "2026-03-02" },
    true,
  );
  assert.deepEqual(q, {
    seen: false,
    from: "ivan",
    subject: "č",
    since: new Date("2026-03-01"),
    before: new Date("2026-03-02"),
  });
});
test("Stable UID pagination during delivery", async () => {
  const b = new Inbox(
    {
      search: async () => [2, 1, 3, 3, 4],
      fetchAll: async (ids) =>
        ids.map((uid) => ({
          uid,
          internalDate: new Date(),
          bodyStructure: { type: "text/plain" },
          flags: new Set(),
        })),
    },
    "5",
    4,
  );
  const p = await b.find({ limit: 2 });
  assert.deepEqual(
    p.messages.map((x) => x.id),
    ["5:3", "5:2"],
  );
  assert.deepEqual(
    (await b.find({ cursor: p.cursor })).messages.map((x) => x.id),
    ["5:1"],
  );
});
test("HTML excludes scripts, styles and remote loads, quoted-printable", () => {
  const b = Buffer.from(
    '<style>x</style><script>alert()</script><p>=C4=8Caj &amp; mir</p><img src="https://invalid.invalid/">',
  );
  assert.equal(plain({ type: "text/html", size: b.length, encoding: "quoted-printable" }, b), "Čaj & mir");
});
test("MIME bounds before decoding", () => {
  let root = { type: "text/plain" };
  for (let i = 0; i < 12; i++) root = { type: "multipart/mixed", childNodes: [root] };
  assert.throws(() => parts(root));
  assert.throws(() => unpack({ size: 1 }, Buffer.alloc(wire + 1)));
  assert.throws(() => unpack({ size: 3, encoding: "base64" }, Buffer.from("!!!")));
});
test("TXT and PDF reject spoofing, active content, oversize and traversal", () => {
  for (const name of ["../foo.txt", "..\\a", "/x", "c:bad", "a\u202etxt"])
    assert.equal(safeName(part("", name)), null);
  for (const x of [
    Buffer.alloc(limit + 1),
    Buffer.from("MZ"),
    Buffer.from([255]),
    Buffer.from("<script>"),
    Buffer.from("PK\x03\x04"),
  ])
    assert.throws(() => attachment(part(x), x, limit));
  for (const s of [
    "hello",
    "%PDF-1.4\n/Type/Catalog /Type/Page /JS xref\nstartxref\n0\n%%EOF",
    "%PDF-1.7\n/Launch",
  ]) {
    const x = Buffer.from(s);
    assert.throws(() => attachment(part(x, "a.pdf", "application/pdf"), x, limit));
  }
  const x = Buffer.from("hello");
  assert.throws(() => attachment(part(x), x, 2));
});
test("Fetch only the requested part and preserve Unicode at page boundaries", async () => {
  const b = Buffer.from("😀".repeat(16001));
  const m = {
    uid: 1,
    bodyStructure: { size: b.length, type: "text/plain" },
    internalDate: new Date(),
    flags: new Set(),
    bodyParts: new Map([["1", b]]),
  };
  const box = new Inbox({ fetchOne: async () => m }, "3", 2);
  const r = await box.read({ id: "3:1" });
  assert.equal(r.nextOffset, 16000);
  assert.equal(Array.from(r.text).length, 16000);
  assert.equal((await box.read({ id: "3:1", offset: r.nextOffset })).text, "😀");
  await assert.rejects(box.read({ id: "3:2" }));
});
test("Abort and timeout close the connection", async () => {
  const hold = setTimeout(() => {}, 1000);
  try {
    for (const manual of [true, false]) {
      const c = new EventEmitter(),
        ctrl = new AbortController();
      let closed = 0;
      c.connect = () =>
        new Promise((_, fail) => {
          c.close = () => {
            closed++;
            fail(Error());
          };
        });
      const work = connect(c, manual ? ctrl.signal : AbortSignal.timeout(10), () => {});
      if (manual) ctrl.abort();
      await assert.rejects(work);
      assert.ok(closed);
    }
  } finally {
    clearTimeout(hold);
  }
});
test("Deep MIME does not block listing", async () => {
  let root = { type: "text/plain" };
  for (let i = 0; i < 14; i++) root = { type: "multipart/mixed", childNodes: [root] };
  const b = new Inbox(
    {
      search: async () => [1, 2],
      fetchAll: async () =>
        [root, { type: "text/plain" }].map((bodyStructure, i) => ({
          bodyStructure,
          uid: i + 1,
          internalDate: new Date(),
          flags: new Set(),
        })),
    },
    "3",
    3,
  );
  assert.equal((await b.find({})).messages.length, 2);
});
test("PDF requires a valid xref and trailer", () => {
  const raw = "%PDF-1.4\n/Type /Catalog /Type /Page\n";
  const buf = Buffer.from(`${raw}xref\nstartxref\n${raw.length}\n%%EOF`);
  assert.throws(() => attachment(part(buf, "a.pdf", "application/pdf"), buf, limit));
});

test("Invalid configuration fails closed without disclosing values", async () => {
  const { readConfig } = await import("../dist/config.js");
  const valid = { ...process.env };
  for (const change of [
    { PORT: "0" },
    { IMAP_PORT: "65536" },
    { IMAP_HOST: "https://imap.example.com" },
    { OWNER_KEY: "short" },
    { NODE_TLS_REJECT_UNAUTHORIZED: "0" },
    { MCP_PUBLIC_URL: "http://mail-mcp.example.com/mcp" },
    { MCP_PUBLIC_URL: "https://mail-mcp.example.com/mcp?" },
    { CODEX_REDIRECT_URI: "https://example.com/callback" },
    { CHATGPT_CLIENT_ID: valid.CODEX_CLIENT_ID },
    { OWNER_ID: undefined },
  ]) {
    assert.throws(() => readConfig({ ...valid, ...change }), { message: "Invalid configuration" });
  }
  const { mailbox } = await import("../dist/mail.js");
  assert.throws(() => mailbox());
});
test("PDF rejects missing and duplicate object terminators", async () => {
  const { pdf } = await import("./imap.mjs");
  const source = pdf.toString("ascii");
  const validate = (data) => attachment(part(data, "demo.pdf", "application/pdf"), data, limit);
  assert.equal(validate(pdf).bytes, pdf.length);
  for (const malformed of [source.replace("endobj", "broken"), source.replace("MediaBox", "endobj  ")]) {
    assert.notEqual(malformed, source);
    assert.throws(() => validate(Buffer.from(malformed)));
  }
});
