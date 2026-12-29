import { createHash } from "node:crypto";
import iconv from "iconv-lite";
import type { MessageStructureObject as Part } from "imapflow";
import { decode } from "libqp";
import { SAXParser } from "parse5-sax-parser";

export const limit = 1048576,
  wire = 1500000;
export class MailError extends Error {}
export function reject(): never {
  throw new MailError("Unsupported, unsafe or oversized content.");
}
export function safeName(p: Part) {
  const name = p.dispositionParameters?.filename ?? p.parameters?.name ?? "";
  if (
    !name ||
    name.length > 160 ||
    /[\\/:\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(name) ||
    name.includes("..") ||
    name.startsWith(".")
  )
    return null;
  return name.normalize("NFC");
}
export function parts(root: Part) {
  const files: Part[] = [],
    body: Part[] = [];
  let count = 0;
  function walk(p: Part, depth: number) {
    if (depth > 10 || ++count > 100) reject();
    if (p.disposition === "attachment" || p.dispositionParameters?.filename || p.parameters?.name) {
      files.push(p);
      return;
    }
    if (p.type.startsWith("multipart/")) {
      for (const child of p.childNodes ?? []) walk(child, depth + 1);
    } else if (["text/plain", "text/html"].includes(p.type)) body.push(p);
    else files.push(p);
  }
  walk(root, 0);
  return { files, body: body.find((p) => p.type === "text/plain") ?? body[0] };
}
export function unpack(p: Part, raw: Buffer) {
  if (raw.length > wire || raw.length !== p.size) reject();
  switch (p.encoding?.toLowerCase()) {
    case "base64": {
      const s = raw.toString("latin1").replace(/[ \t\r\n]/g, "");
      const b = Buffer.from(s, "base64");
      if (b.toString("base64") !== s) reject();
      return b;
    }
    case "quoted-printable":
      return decode(raw);
    case "7bit":
    case "8bit":
    case "binary":
    case undefined:
      return raw;
    default:
      return reject();
  }
}
export function plain(p: Part, raw: Buffer) {
  const b = unpack(p, raw);
  if (b.length > 524288) reject();
  const charset = p.parameters?.charset ?? "utf-8";
  if (!/^(utf-?8|us-ascii|iso-8859-(1|2|15)|windows-125[02])$/i.test(charset)) reject();
  const s = iconv.decode(b, charset);
  if (p.type === "text/plain") return s;
  const parser = new SAXParser();
  const skip = new Set(["head", "script", "style", "template", "iframe", "noscript", "svg", "object"]);
  const chunks: string[] = [];
  let hidden = 0;
  parser.on("startTag", ({ tagName: t }) => {
    if (skip.has(t)) hidden++;
    if (!hidden && ["br", "p", "li", "div", "tr"].includes(t)) chunks.push("\n");
  });
  parser.on("endTag", ({ tagName: t }) => {
    if (skip.has(t) && hidden) hidden--;
  });
  parser.on("text", ({ text }) => {
    if (!hidden) chunks.push(text);
  });
  parser.end(s);
  return chunks.join("").trim();
}
export function attachment(p: Part, raw: Buffer, maxBytes: number) {
  const name = safeName(p),
    data = unpack(p, raw);
  if (!name || !data.length || data.length > limit) reject();
  if (data.length > maxBytes) throw new MailError("Attachment exceeds client limit.");
  const result = { name, bytes: data.length, sha256: createHash("sha256").update(data).digest("hex") };
  if (p.type === "text/plain" && /\.txt$/i.test(name)) {
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(data);
    } catch {
      return reject();
    }
    if (
      /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text) ||
      /^\s*(%PDF-|MZ|PK|<(!doctype|html|script|svg)|#!)/i.test(text)
    )
      reject();
    return { ...result, text };
  }
  if (p.type !== "application/pdf" || !/\.pdf$/i.test(name)) reject();
  // Passive, single-revision PDFs only. Never inflate or execute stream contents.
  const pdf = data.toString("latin1");
  const end = /startxref\s+(\d{1,8})\s+%%EOF\s*$/.exec(pdf);
  if (
    !/^%PDF-1\.[0-7][\r\n]/.test(pdf) ||
    !end ||
    !pdf.startsWith("xref", Number(end[1])) ||
    !/\/Type\s*\/Catalog\b/.test(pdf) ||
    !/\/Type\s*\/Page\b/.test(pdf) ||
    pdf.indexOf("%%EOF") !== pdf.lastIndexOf("%%EOF") ||
    pdf.includes("PK\x03\x04")
  )
    reject();
  const xref = Number(end[1]);
  const [index, trailer, extra] = pdf.slice(xref).split(/\r?\ntrailer\s*/);
  if (
    extra !== undefined ||
    !trailer ||
    /#|\/(?!Root\b|ID\b|Info\b|Size\b)/.test(trailer) ||
    !/^<<[\s\S]*>>\s*startxref/.test(trailer)
  )
    reject();
  const rows = index.trim().split(/\r?\n/);
  const size = Number(/^0 (\d{1,4})$/.exec(rows[1])?.[1]);
  const root = Number(/\/Root\s+(\d+)\s+0\s+R/.exec(trailer)?.[1]);
  if (
    !size ||
    size > 512 ||
    size !== rows.length - 2 ||
    size !== Number(/\/Size\s+(\d+)/.exec(trailer)?.[1]) ||
    !root ||
    root >= size ||
    !/^0000000000 65535 f/.test(rows[2])
  )
    reject();
  const offsets = rows.slice(3).map((line, i) => {
    const at = Number(/^(\d{10}) 00000 n ?$/.exec(line)?.[1]);
    if (!at || at >= xref || !pdf.startsWith(`${i + 1} 0 obj`, at)) reject();
    return at;
  });
  const order = [...offsets, xref].sort((a, b) => a - b);
  for (let i = 0; i < order.length - 1; i++) {
    const obj = pdf.slice(order[i], order[i + 1]).trimEnd();
    let dict = obj;
    const stream = /\bstream\r?\n/.exec(obj);
    if (stream) {
      dict = obj.slice(0, stream.index);
      const length = Number(/\/Length\s+(\d+)(?:\s+\/Length1\s+\d+)?\s*>>\s*$/.exec(dict)?.[1]);
      if (!length || !/^\s*endstream\s*endobj$/.test(obj.slice(stream.index + stream[0].length + length)))
        reject();
    }
    if (
      /\/[^\s/<>()[\]{}%]*#|\/(?:S|AA|A|JS|JavaScript|OpenAction|Launch|URI|RichMedia|EmbeddedFile|Filespec|EF|Annots|AcroForm|XFA|ObjStm|Filter|Encrypt|Prev|Action|Movie|Sound|GoToR|SubmitForm|ImportData|F)\b|PK\x03\x04/i.test(
        dict,
      )
    )
      reject();
    if (!obj.endsWith("endobj") || obj.slice(0, -"endobj".length).includes("endobj")) reject();
    if (
      order[i] === offsets[root - 1] &&
      (!/\/Type\s*\/Catalog\b/.test(obj) || !/\/Pages\s+\d+\s+0\s+R/.test(obj))
    )
      reject();
  }
  return { ...result, blob: data.toString("base64") };
}
