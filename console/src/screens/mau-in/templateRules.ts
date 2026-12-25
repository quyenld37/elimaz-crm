// Mẫu in giữa chuỗi lưu ở máy chủ và ô soạn. Đầu cuối khối {{#ten}}…{{/ten}} nằm thẳng trong bảng thì trình duyệt đẩy ra
// ngoài, nên lúc soạn khối là thuộc tính data-khoi="ten:số" của từng phần tử trong khối (hai phần tử liền nhau cùng số là
// cùng một khối); khối có chữ lẻ thì bọc bằng một span data-boc. Về chuỗi thì trả lại đúng như cũ.
import type { Keyword } from "../../shared/in/shopTemplates";
import { TAGS, VOID, attrOk, scanTemplate, styleOk, styleRows, tokens } from "./templateCheck";

export const unknownKeywords = (body: string, keywords: readonly Keyword[]) => scanTemplate(body, keywords).words;

/** Một phần tử đã đóng, để còn gắn được nhãn khối vào thẻ mở; hoặc chữ. */
type Piece = { tag: string; blocks: string[]; rest: string } | string;
const draw = (pieces: readonly Piece[]) =>
  pieces
    .map((p) =>
      typeof p === "string"
        ? p
        : `<${p.tag}${p.blocks.length === 0 ? "" : ` data-khoi="${p.blocks.join(" ")}"`}${p.rest}`,
    )
    .join("");
const blank = (p: Piece | undefined) => typeof p === "string" && p.trim() === "";

/** Khối thiếu đầu hay cuối (đang gõ dở) thì để nguyên chữ {{#ten}}; thẻ hỏng thì scanTemplate báo `broken`. */
export function toEditable(body: string): string {
  const stack: { tag: string; open: string; block: string | null; pieces: Piece[] }[] = [];
  let pieces: Piece[] = [];
  let seq = 0;
  /** Đóng thứ mở sau cùng mà thiếu phần đóng: khối thành chữ, thẻ thì tự đóng. */
  const giveUp = () => {
    const top = stack.pop();
    if (top === undefined) return;
    pieces = [...top.pieces, top.open, ...pieces, ...(top.block === null ? [`</${top.tag}>`] : [])];
  };
  for (const t of tokens(body)) {
    if (t.type === "open" || (t.type === "word" && t.form === "start")) {
      const block = t.type === "word" ? t.key : null;
      stack.push({ tag: t.type === "open" ? t.tag : "", open: t.raw, block, pieces });
      pieces = [];
    } else if (t.type === "void") {
      pieces.push({ tag: t.tag, blocks: [], rest: t.raw.slice(t.tag.length + 1) });
    } else if (t.type === "close" || (t.type === "word" && t.form === "end")) {
      const [key, tag] = t.type === "word" ? [t.key, ""] : [null, t.tag];
      const at = stack.findLastIndex((s) => (key === null ? s.block === null && s.tag === tag : s.block === key));
      if (at < 0) {
        if (key !== null) pieces.push(t.raw);
        continue;
      }
      while (stack.length > at + 1) giveUp();
      const top = stack.pop();
      if (top === undefined) continue;
      const inner = pieces;
      pieces = top.pieces;
      if (top.block === null) {
        pieces.push({
          tag: top.tag,
          blocks: [],
          rest: `${top.open.slice(top.tag.length + 1)}${draw(inner)}</${top.tag}>`,
        });
        continue;
      }
      const label = `${top.block}:${String(++seq)}`;
      const only = inner.some((p) => typeof p !== "string") && inner.every((p) => typeof p !== "string" || blank(p));
      const frame = stack.findLast((s) => s.block === null)?.tag ?? "";
      const inTable = ["table", "thead", "tbody", "tr"].includes(frame);
      if (only && (inTable || (!blank(inner[0]) && !blank(inner.at(-1))))) {
        for (const p of inner) if (typeof p !== "string") p.blocks.unshift(label);
        pieces.push(...inner);
      } else {
        pieces.push({ tag: "span", blocks: [label], rest: ` data-boc="">${draw(inner)}</span>` });
      }
    } else {
      pieces.push(t.raw);
    }
  }
  while (stack.length > 0) giveUp();
  return draw(pieces);
}

const isElement = (n: Node): n is Element => n.nodeType === 1;
const escapeText = (s: string) =>
  s
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/\u00a0/gu, "&nbsp;");
const escapeAttr = (s: string) => escapeText(s).replace(/"/gu, "&quot;");

/** Bỏ cả thẻ lẫn nội dung. Thẻ lạ khác: bỏ thẻ, giữ chữ. */
const DROP = new Set(
  "script style head title meta link base template noscript iframe object embed svg math textarea select button caption colgroup".split(
    " ",
  ),
);
/** Thẻ khối ngoài danh sách thành div để chữ dán vào không dính liền nhau. */
const AS_DIV = new Set("article header footer main aside nav figure blockquote address pre h5 h6 dl dt dd".split(" "));

const INLINE = new Set(["span", "b", "strong", "i", "em", "u", "s"]);
/** Chữ của một nút. Lúc gõ, trình duyệt hay đổi dấu cách thành dấu cách cứng: đứng một mình giữa hai chữ thì đổi lại. */
function textOf(n: Node): string {
  // eslint-disable-next-line no-control-regex -- máy chủ từ chối các ký tự này
  const text = (n.nodeValue ?? "").replace(/[\0-\x08\x0b\x0c\x0e-\x1f\x7f]/gu, "");
  const beside = (sibling: Node | null, at: 0 | -1) =>
    sibling !== null && isElement(sibling) && INLINE.has(sibling.localName) ? (sibling.textContent.at(at) ?? " ") : " ";
  return text.replace(/\u00a0/gu, (nbsp, i: number) => {
    const before = i > 0 ? text.charAt(i - 1) : beside(n.previousSibling, -1);
    const after = i < text.length - 1 ? text.charAt(i + 1) : beside(n.nextSibling, 0);
    return /\s/u.test(before + after) ? nbsp : " ";
  });
}

function attrsOf(el: Element, pasted: boolean): string {
  let out = "";
  for (const { name, value } of [...el.attributes]) {
    if (pasted && name === "class") continue;
    if (name === "style" && !attrOk(name, value)) {
      const kept = styleRows(value).filter(([p, v]) => styleOk(p, v));
      if (kept.length > 0) out += ` style="${escapeAttr(kept.map(([p, v]) => `${p}: ${v}`).join("; "))}"`;
    } else if (attrOk(name, value)) out += ` ${name}="${escapeAttr(value)}"`;
  }
  return out;
}

function writeOne(n: Node, pasted: boolean): string {
  if (n.nodeType === 3) return escapeText(textOf(n));
  if (!isElement(n)) return "";
  const name = n.localName;
  if (DROP.has(name)) return "";
  const tag = AS_DIV.has(name) ? "div" : name;
  const attrs = attrsOf(n, pasted);
  if (tag === "img" && !attrs.includes(" src=")) return "";
  const inner = write([...n.childNodes], 0, pasted);
  if (!TAGS.has(tag) || (tag === "span" && attrs === "" && (pasted || n.hasAttribute("data-boc")))) return inner;
  return VOID.has(tag) ? `<${tag}${attrs}>` : `<${tag}${attrs}>${inner}</${tag}>`;
}

const blockOf = (n: Node | undefined, depth: number) =>
  n !== undefined && isElement(n) ? (n.getAttribute("data-khoi") ?? "").split(" ").filter(Boolean)[depth] : undefined;

/** `depth`: số khối ngoài cùng của các phần tử này đã ghi rồi. */
function write(nodes: readonly Node[], depth: number, pasted: boolean): string {
  let out = "";
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n === undefined) continue;
    const label = pasted ? undefined : blockOf(n, depth);
    const key = label?.split(":")[0] ?? "";
    if (label === undefined || !/^\w+$/u.test(key)) {
      out += writeOne(n, pasted);
      continue;
    }
    // Phần tử liền sau (cách nhau chỉ khoảng trắng) cùng nhãn thì cùng khối.
    let last = i;
    for (let j = i + 1; j < nodes.length; j++) {
      const next = nodes[j];
      if (blockOf(next, depth) === label) last = j;
      else if (next?.nodeType !== 3 || (next.nodeValue ?? "").trim() !== "") break;
    }
    out += `{{#${key}}}${write(nodes.slice(i, last + 1), depth + 1, pasted)}{{/${key}}}`;
    i = last;
  }
  return out;
}

/** Tài liệu rời: gán HTML vào đây không chạy mã, không tải ảnh. */
function parse(html: string): Node[] {
  const box = document.implementation.createHTMLDocument("").createElement("div");
  box.innerHTML = html;
  return [...box.childNodes];
}

/** HTML của ô soạn → chuỗi mẫu, chỉ còn thẻ, thuộc tính, kiểu chữ được phép. */
export const fromEditable = (html: string) => write(parse(html), 0, false);

/** HTML dán từ Word, web → phần chèn được vào ô soạn. */
export const cleanPaste = (html: string) => write(parse(html), 0, true).trim();

/** Con trỏ đang ở giữa một từ khóa thì trả chỗ ngay sau từ khóa đó, để chèn không cắt đôi nó. */
export function outsideWord(text: string, at: number): number {
  for (const m of text.matchAll(/\{\{\{?[#/]?[^{}]*\}?\}\}/gu)) {
    const end = m.index + m[0].length;
    if (m.index < at && at < end) return end;
  }
  return at;
}

/** Các khối đang mở ở cuối đoạn này: con trỏ trong ô Mã nguồn đang đứng ở khối nào. */
export function openBlocks(before: string): string[] {
  const open: string[] = [];
  for (const t of tokens(before)) {
    if (t.type !== "word") continue;
    if (t.form === "start") open.push(t.key);
    else if (t.form === "end" && open.includes(t.key)) open.length = open.lastIndexOf(t.key);
  }
  return open;
}

/** Khối ẩn hiện, phần lặp: chèn sẵn cả đầu, cuối và một câu để sửa tiếp. */
const BLOCK_SNIPPET: Readonly<Record<string, string>> = {
  sanPham: "{{#sanPham}}{{stt}}. {{ten}}, SL: {{sl}}<br>{{/sanPham}}",
  coMa: "{{#coMa}}Mã vận đơn: {{maVanDon}}{{/coMa}}",
  chuaGui: "{{#chuaGui}}Chưa gửi hãng{{/chuaGui}}",
};
/** Hình tự kéo giãn đầy khung nên phải có khung cỡ sẵn. */
const IMAGE_SIZE: Readonly<Record<string, string>> = { maQR: "width: 25mm; height: 25mm" };

/** Đoạn mẫu chèn vào khi chọn một từ khóa. */
export function snippetOf(k: Keyword): string {
  if (k.type === "image") {
    return `<div style="${IMAGE_SIZE[k.key] ?? "width: 60mm; height: 14mm"}">{{{${k.key}}}}</div>`;
  }
  return BLOCK_SNIPPET[k.key] ?? (k.type === "list" ? `{{#${k.key}}}{{/${k.key}}}` : `{{${k.key}}}`);
}
