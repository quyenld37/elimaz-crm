// Luật của mẫu in shop tự soạn, đúng như ValidateBody của máy chủ (plan cai-dat-may-chu, PR CD-3): danh sách được phép,
// sai thì nói sai ở đâu. API giả (qa/fakeMauIn.ts, chạy bằng Node) cũng dùng tệp này nên ở đây chỉ được `import type`.
import type { Keyword } from "../../shared/in/shopTemplates";

export const MAX_BYTES = 100 * 1024;
export const MAX_IMAGE_BYTES = 50 * 1024;

export const TAGS: ReadonlySet<string> = new Set(
  "section div span p br hr b strong i em u s h1 h2 h3 h4 ul ol li table thead tbody tr th td img".split(" "),
);
export const VOID: ReadonlySet<string> = new Set(["br", "hr", "img"]);
const TABLE_FRAME: ReadonlySet<string> = new Set(["table", "thead", "tbody", "tr"]);
/** Chữ, màu, canh lề, viền, khoảng cách, kích thước. */
export const STYLES: ReadonlySet<string> = new Set([
  ..."font-family font-size font-weight font-style line-height letter-spacing white-space word-break".split(" "),
  ..."overflow-wrap text-transform text-indent text-decoration text-decoration-line color background-color".split(" "),
  ..."text-align vertical-align border border-width border-style border-color border-radius border-collapse".split(" "),
  ..."border-spacing width height min-width min-height max-width max-height margin padding".split(" "),
  ...["top", "right", "bottom", "left"].flatMap((s) => [`border-${s}`, `margin-${s}`, `padding-${s}`]),
]);

const ATTR = String.raw`[ \t\r\n]+[a-zA-Z]+=(?:"[^"<>{}]*"|'[^'<>{}]*'|[a-zA-Z0-9%.]+)`;
const OPEN_TAG = new RegExp(`<([a-zA-Z][a-zA-Z0-9]*)((?:${ATTR})*)[ \\t\\r\\n]*/?>`, "y");
const CLOSE_TAG = /<\/([a-zA-Z][a-zA-Z0-9]*)[ \t\r\n]*>/y;
const ONE_ATTR = /([a-zA-Z]+)=(?:"([^"]*)"|'([^']*)'|([a-zA-Z0-9%.]+))/g;
/** Hình, chữ, đầu cuối khối; hai nhánh cuối bắt từ khóa viết sai và ngoặc nhọn còn lẻ. */
const WORD = /\{\{\{(\w+)\}\}\}|\{\{([#/]?)(\w+)\}\}|\{\{+[^{}<]{0,40}\}+|[{}]+/g;

const NAMED: Readonly<Record<string, string>> = { amp: "&", quot: '"', lt: "<", gt: ">", apos: "'", nbsp: "\u00a0" };
/** Thực thể HTML trong thuộc tính; tên không có trong bảng thì giữ nguyên, dấu & và ; làm giá trị bị từ chối. */
const decode = (s: string) =>
  s.replace(/&(?:#x([0-9a-f]+)|#([0-9]+)|([a-z]+));/giu, (all, hex?: string, dec?: string, name?: string) => {
    if (name !== undefined) return NAMED[name] ?? all;
    const code = hex === undefined ? Number(dec) : parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });

export function styleOk(prop: string, value: string): boolean {
  const plain = value.replace(/\b(?:rgb|hsl)a?\([0-9., %/]*\)/giu, " ");
  return STYLES.has(prop.trim().toLowerCase()) && /^[a-zA-Z0-9#%.,"' \t\r\n+-]+$/u.test(plain);
}

/** Từng cặp thuộc tính, giá trị của một style; bỏ khoảng trống thừa. */
export const styleRows = (style: string): [string, string][] =>
  style
    .split(";")
    .filter((d) => d.trim() !== "")
    .map((d) => {
      const at = d.includes(":") ? d.indexOf(":") : d.length;
      return [d.slice(0, at).trim(), d.slice(at + 1).trim()];
    });

export function attrOk(name: string, value: string): boolean {
  if (/[{}]/u.test(value)) return false;
  switch (name) {
    case "style":
      return styleRows(value).every(([p, v]) => styleOk(p, v));
    case "alt":
      return true;
    case "class":
      return /^[a-zA-Z0-9_ -]*$/u.test(value);
    case "colspan":
    case "rowspan":
      return /^[0-9]{1,2}$/u.test(value);
    case "width":
    case "height":
      return /^[0-9]{1,4}%?$/u.test(value);
    case "src": {
      const data = /^data:image\/(?:png|jpeg|webp);base64,([a-zA-Z0-9+/]+={0,2})$/u.exec(value)?.[1];
      if (data === undefined || data.length % 4 !== 0) return false;
      return (data.length / 4) * 3 - (data.length - data.replace(/=+$/u, "").length) <= MAX_IMAGE_BYTES;
    }
    default:
      return false;
  }
}

export type Token =
  | { type: "text"; raw: string }
  | { type: "open" | "void" | "close"; raw: string; tag: string; attrs: string }
  | { type: "word"; raw: string; form: "text" | "image" | "start" | "end" | "bad"; key: string }
  | { type: "junk"; raw: string };

/** Cắt mẫu thành thẻ, từ khóa, chữ. `junk`: chỗ bắt đầu bằng "<" mà không phải thẻ viết đúng, kéo tới hết mẫu. */
export function tokens(body: string): Token[] {
  const out: Token[] = [];
  let at = 0;
  while (at < body.length) {
    if (body[at] === "<") {
      OPEN_TAG.lastIndex = CLOSE_TAG.lastIndex = at;
      const open = OPEN_TAG.exec(body);
      const hit = open ?? CLOSE_TAG.exec(body);
      if (hit === null) {
        out.push({ type: "junk", raw: body.slice(at) });
        break;
      }
      const tag = (hit[1] ?? "").toLowerCase();
      const type = open === null ? "close" : VOID.has(tag) ? "void" : "open";
      out.push({ type, raw: hit[0], tag, attrs: hit[2] ?? "" });
      at += hit[0].length;
      continue;
    }
    const next = body.indexOf("<", at);
    const text = body.slice(at, next < 0 ? body.length : next);
    let from = 0;
    for (const m of text.matchAll(WORD)) {
      if (m.index > from) out.push({ type: "text", raw: text.slice(from, m.index) });
      const form =
        m[1] !== undefined
          ? "image"
          : m[3] === undefined
            ? "bad"
            : m[2] === "#"
              ? "start"
              : m[2] === "/"
                ? "end"
                : "text";
      out.push({ type: "word", raw: m[0], form, key: m[1] ?? m[3] ?? m[0] });
      from = m.index + m[0].length;
    }
    if (from < text.length) out.push({ type: "text", raw: text.slice(from) });
    at += text.length;
  }
  return out;
}

function tagProblem(t: { raw: string; tag: string; attrs: string; type: string }): string | null {
  if (!TAGS.has(t.tag)) return `không dùng được thẻ <${t.tag}>`;
  const seen = new Set<string>();
  for (const m of t.attrs.matchAll(ONE_ATTR)) {
    const name = (m[1] ?? "").toLowerCase();
    const value = decode(m[2] ?? m[3] ?? m[4] ?? "");
    if (name === "src" && !attrOk(name, value)) return "ảnh phải là PNG, JPEG, WebP nhúng trong mẫu, tối đa 50 KB";
    if (seen.has(name) || !attrOk(name, value)) return `không dùng được ${name}="${value.slice(0, 40)}"`;
    seen.add(name);
  }
  return t.type === "open" && t.raw.endsWith("/>") ? `thẻ ${t.raw.slice(0, 40)} viết sai` : null;
}

export interface TemplateScan {
  /** Từ khóa sai, mỗi từ một lần; từ viết sai dạng thì cả đoạn. */
  words: string[];
  /** Chỗ không được phép đầu tiên, một câu cho người dùng. */
  problem: string | null;
  /** Thẻ hay khối hỏng: ô soạn không vẽ đúng được, chỉ sửa ở Mã nguồn. */
  broken: boolean;
}

export function scanTemplate(body: string, keywords: readonly Keyword[]): TemplateScan {
  const known = new Map(keywords.map((k) => [k.key, k]));
  const words = new Set<string>();
  const open: { name: string; block: boolean }[] = [];
  let problem: string | null = null;
  let broken = false;
  const fail = (text: string) => {
    problem ??= text;
    broken = true;
  };
  const inBlock = (name: string) => open.some((o) => o.block && o.name === name);
  const usable = (key: string) => {
    const k = known.get(key);
    return k !== undefined && (k.list === undefined || inBlock(k.list)) ? k : undefined;
  };
  /** Đóng `name`: thứ mở sau nó mà chưa đóng là chỗ sai. */
  const close = (name: string, block: boolean): boolean => {
    const at = open.findLastIndex((o) => o.block === block && o.name === name);
    for (const o of open.slice(at < 0 ? open.length : at + 1)) notClosed(o);
    if (at >= 0) open.length = at;
    return at >= 0;
  };
  const notClosed = (o: { name: string; block: boolean }) => {
    if (o.block) {
      words.add(o.name);
      broken = true;
    } else fail(`thẻ <${o.name}> chưa đóng`);
  };
  /** Chữ nằm thẳng trong khung bảng bị trình duyệt đẩy ra ngoài bảng. */
  const outsideCell = (raw: string) => {
    const parent = open.findLast((o) => !o.block)?.name ?? "";
    if (raw.trim() !== "" && TABLE_FRAME.has(parent)) fail(`chữ nằm ngoài ô của bảng: ${raw.trim().slice(0, 40)}`);
  };

  for (const t of tokens(body)) {
    switch (t.type) {
      case "junk":
        fail(`thẻ viết sai: ${t.raw.slice(0, 40)}`);
        break;
      case "open":
      case "void": {
        const why = tagProblem(t);
        if (why !== null) fail(why);
        if (t.type === "open") open.push({ name: t.tag, block: false });
        break;
      }
      case "close":
        if (!close(t.tag, false)) fail(`thẻ đóng ${t.raw.slice(0, 40)} thừa`);
        break;
      case "text":
        outsideCell(t.raw);
        break;
      case "word":
        if (t.form === "end") {
          if (!close(t.key, true)) {
            words.add(t.key);
            broken = true;
          }
        } else if (t.form === "start") {
          if (usable(t.key) === undefined) words.add(t.key);
          if (inBlock(t.key)) {
            words.add(t.key);
            broken = true;
          } else open.push({ name: t.key, block: true });
        } else {
          if (usable(t.key)?.type !== t.form) words.add(t.key);
          outsideCell(t.raw);
        }
    }
  }
  for (const o of open) notClosed(o);
  // eslint-disable-next-line no-control-regex -- máy chủ từ chối đúng các ký tự này
  if (/[\0-\x08\x0b\x0c\x0e-\x1f\x7f]/u.test(body)) fail("có ký tự điều khiển");
  if (body.trim() === "") problem = "mẫu đang trống";
  if (new TextEncoder().encode(body).length > MAX_BYTES) problem = "mẫu dài quá 100 KB";
  return { words: [...words], problem, broken };
}
