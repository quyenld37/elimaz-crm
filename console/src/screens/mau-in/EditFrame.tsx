// Ô soạn mẫu: chính tờ phiếu, sửa thẳng trong khung riêng (kiểu chữ của phiếu không lẫn với màn). Chuỗi mẫu là nguồn
// thật: mỗi lần sửa thì đọc khung ra chuỗi đã lọc (templateRules.ts); chuỗi đổi từ ngoài (Hoàn tác, về mẫu gốc) thì vẽ
// lại khung.
//
// Khung này không đặt sandbox: Safari không gửi sự kiện gõ phím từ khung có sandbox không cho chạy mã (đã thử). Mã trong
// mẫu vẫn không chạy được: CSP của printHead cấm mọi mã và mọi thứ tải từ ngoài, chữ dán vào được lọc trước.
import { useEffect, useImperativeHandle, useRef, type Ref } from "react";
import { cn } from "cn";
import { zoomFor } from "../../shared/in/PrintFrame";
import { printHead, type PrintKind } from "../../shared/in/printTemplates";
import type { Keyword } from "../../shared/in/shopTemplates";
import { cleanPaste, fromEditable, outsideWord, toEditable } from "./templateRules";

export type Format = "bold" | "italic" | "underline" | "justifyLeft" | "justifyCenter" | "justifyRight";
export interface EditHandle {
  format: (f: Format) => void;
  /** Chưa bôi đen chữ nào → false. */
  fontSize: (pt: number) => boolean;
  /** Chèn một đoạn mẫu vào chỗ con trỏ; chưa bấm vào ô soạn lần nào → false. */
  insert: (snippet: string) => boolean;
  focus: () => void;
}

/** Con trỏ đang ở trong những khối nào; null: chưa bấm vào ô soạn. */
export type Caret = readonly string[] | null;

const EDIT_CSS = `
.to{outline:none;cursor:text}
[data-khoi]{outline:1px dashed cornflowerblue;outline-offset:1px}
::highlight(tu-khoa){color:mediumblue}
::highlight(tu-khoa-sai){color:firebrick;background-color:mistyrose;text-decoration:underline wavy firebrick}`;

const isElement = (n: Node): n is Element => n.nodeType === 1;
const blocksAt = (n: Node): string[] => {
  const out: string[] = [];
  for (let el = isElement(n) ? n : n.parentElement; el !== null; el = el.parentElement) {
    for (const b of (el.getAttribute("data-khoi") ?? "").split(" ")) if (b !== "") out.push(b.split(":")[0] ?? "");
  }
  return out;
};

/** Chỗ con trỏ dưới dạng số thứ tự các nút, để còn tìm lại sau khi vẽ lại khung. */
function pathOf(root: Node, node: Node, offset: number): number[] {
  const path = [offset];
  for (let n: Node = node; n !== root && n.parentNode !== null; n = n.parentNode) {
    path.unshift([...n.parentNode.childNodes].findIndex((c) => c === n));
  }
  return path;
}
function rangeAt(root: Node, path: readonly number[]): Range | null {
  let node = root;
  for (const i of path.slice(0, -1)) {
    const next = node.childNodes[i];
    if (next === undefined) break;
    node = next;
  }
  const range = root.ownerDocument?.createRange() ?? null;
  const size = node.nodeType === 3 ? (node.nodeValue ?? "").length : node.childNodes.length;
  range?.setStart(node, Math.min(path.at(-1) ?? 0, size));
  range?.collapse(true);
  return range;
}

/** Gõ, xóa từng chữ; không phải dán, định dạng. (Event của khung khác nên không dùng instanceof được.) */
const isTyping = (e: InputEvent | Event) =>
  "inputType" in e && /^(insertText|insertCompositionText|deleteContent)/u.test(e.inputType);

/** Trình duyệt chưa có gì thay được execCommand cho ô soạn. */
function exec(doc: Document, command: string, value = "", css = false) {
  // eslint-disable-next-line @typescript-eslint/no-deprecated
  doc.execCommand("styleWithCSS", false, String(css));
  // eslint-disable-next-line @typescript-eslint/no-deprecated
  doc.execCommand(command, false, value);
}

export function EditFrame({
  ref,
  kind,
  body,
  keywords,
  wrong,
  readOnly,
  onChange,
  onCaret,
  onUndo,
  className,
}: {
  ref: Ref<EditHandle>;
  kind: PrintKind;
  body: string;
  keywords: readonly Keyword[];
  /** Từ khóa sai, để tô đỏ. */
  wrong: readonly string[];
  readOnly: boolean;
  /** `typing`: gõ, xóa từng chữ; gộp được vào một lần Hoàn tác. */
  onChange: (body: string, typing: boolean) => void;
  onCaret: (c: Caret) => void;
  onUndo: () => void;
  className?: string;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const root = useRef<HTMLElement | null>(null);
  const caret = useRef<Range | null>(null);
  /** Chuỗi ứng với những gì đang vẽ trong khung. */
  const drawn = useRef<string | null>(null);
  const live = useRef({ body, keywords, wrong, onChange, onCaret, onUndo });

  const paint = () => {
    const win = root.current?.ownerDocument.defaultView;
    // Trình duyệt cũ chưa tô được: câu báo từ khóa sai dưới ô soạn vẫn đủ.
    if (root.current === null || !win || !("highlights" in win.CSS)) return;
    const good: Range[] = [];
    const bad: Range[] = [];
    const walk = win.document.createTreeWalker(root.current, 4 /* chữ */);
    for (let n = walk.nextNode(); n !== null; n = walk.nextNode()) {
      for (const m of (n.nodeValue ?? "").matchAll(/\{+[^{}]*\}+|[{}]+/gu)) {
        const range = win.document.createRange();
        range.setStart(n, m.index);
        range.setEnd(n, m.index + m[0].length);
        const key = m[0].replace(/[{}#/]/gu, "");
        const list = live.current.keywords.find((k) => k.key === key)?.list;
        const listed = live.current.wrong.some((w) => w === key || w === m[0]);
        const isBad = listed && !(list !== undefined && blocksAt(n).includes(list));
        (isBad ? bad : good).push(range);
      }
    }
    win.CSS.highlights.set("tu-khoa", new win.Highlight(...good));
    win.CSS.highlights.set("tu-khoa-sai", new win.Highlight(...bad));
  };

  const draw = () => {
    if (root.current === null) return;
    const at = caret.current;
    const path = at === null ? null : pathOf(root.current, at.startContainer, at.startOffset);
    root.current.innerHTML = toEditable(live.current.body);
    drawn.current = live.current.body;
    if (path !== null) select(rangeAt(root.current, path));
    paint();
  };

  const select = (r: Range | null) => {
    const sel = root.current?.ownerDocument.getSelection();
    if (r === null || !sel) return;
    sel.removeAllRanges();
    sel.addRange(r);
    caret.current = r.cloneRange();
  };

  const read = (typing: boolean) => {
    if (root.current === null) return;
    const next = fromEditable(root.current.innerHTML);
    if (next === drawn.current) return;
    drawn.current = next;
    live.current.onChange(next, typing);
  };

  useEffect(() => {
    live.current = { body, keywords, wrong, onChange, onCaret, onUndo };
    if (root.current === null) return;
    if (body !== drawn.current) draw();
    else paint();
  });

  /** Thay chỗ đang chọn bằng `html`. Không dùng lệnh insertHTML: Safari tách đôi khung phiếu khi đoạn chèn có xuống dòng. */
  const place = (html: string) => {
    const r = caret.current;
    const doc = root.current?.ownerDocument;
    if (r === null || doc === undefined) return;
    const box = doc.createElement("template");
    box.innerHTML = html;
    const last = box.content.lastChild;
    r.deleteContents();
    r.insertNode(box.content);
    if (last !== null) r.setStartAfter(last);
    r.collapse(true);
    select(r);
    read(false);
  };

  const start = (f: HTMLIFrameElement) => {
    const doc = f.contentDocument;
    const el = doc?.querySelector<HTMLElement>(".to") ?? null;
    if (doc === null || el === null) return;
    root.current = el;
    caret.current = null;
    el.contentEditable = String(!readOnly);
    el.spellcheck = false;
    el.setAttribute("role", "textbox");
    el.setAttribute("aria-label", "Nội dung mẫu");
    doc.body.style.setProperty("zoom", zoomFor(f, editWidth(kind)));
    draw();
    if (readOnly) return;
    doc.addEventListener("selectionchange", () => {
      const sel = doc.getSelection();
      if (!sel || sel.rangeCount === 0) return;
      const r = sel.getRangeAt(0);
      if (!el.contains(r.startContainer)) return;
      caret.current = r.cloneRange();
      live.current.onCaret(blocksAt(r.startContainer));
    });
    el.addEventListener("input", (e) => {
      read(isTyping(e));
    });
    el.addEventListener("beforeinput", (e) => {
      // Enter xuống dòng tại chỗ: tách khung thì phiếu thừa một ô viền, phần lặp thừa một dòng.
      if (e.inputType === "insertParagraph") {
        e.preventDefault();
        exec(doc, "insertLineBreak");
      } else if (e.inputType === "insertFromDrop") e.preventDefault();
    });
    el.addEventListener("paste", (e) => {
      e.preventDefault();
      const html = e.clipboardData?.getData("text/html") ?? "";
      const box = doc.createElement("div");
      box.textContent = e.clipboardData?.getData("text/plain") ?? "";
      const safe = html === "" ? box.innerHTML.replace(/\r?\n/gu, "<br>") : cleanPaste(html);
      if (safe !== "") place(safe);
    });
    el.addEventListener("keydown", (e) => {
      if (e.key.toLowerCase() !== "z" || !(e.metaKey || e.ctrlKey)) return;
      e.preventDefault();
      if (!e.shiftKey) live.current.onUndo();
    });
  };

  /** Bấm nút trên thanh công cụ làm khung mất con trỏ: trả lại rồi mới làm. */
  const refocus = (): Document | null => {
    const doc = root.current?.ownerDocument ?? null;
    if (doc === null || caret.current === null) return null;
    const r = caret.current;
    doc.defaultView?.focus();
    root.current?.focus();
    select(r);
    return doc;
  };

  useImperativeHandle(ref, () => ({
    format: (f) => {
      const doc = refocus();
      if (doc !== null) exec(doc, f, "", f.startsWith("justify"));
      read(false);
    },
    fontSize: (pt) => {
      const doc = refocus();
      if (doc === null || root.current === null || (caret.current?.collapsed ?? true)) return false;
      // execCommand chỉ có cỡ 1 đến 7: đánh dấu bằng cỡ 7 rồi đổi thành cỡ thật.
      exec(doc, "fontSize", "7");
      for (const font of root.current.querySelectorAll('font[size="7"]')) {
        const span = doc.createElement("span");
        span.style.fontSize = `${String(pt)}pt`;
        span.append(...font.childNodes);
        font.replaceWith(span);
      }
      read(false);
      return true;
    },
    insert: (snippet) => {
      const doc = refocus();
      const r = caret.current;
      if (doc === null || r === null) return false;
      const at = r.startContainer;
      if (r.collapsed && at.nodeType === 3) {
        r.setStart(at, outsideWord(at.nodeValue ?? "", r.startOffset));
        r.collapse(true);
      }
      place(toEditable(snippet));
      return true;
    },
    focus: () => void refocus(),
  }));

  return (
    <iframe
      key={kind.key}
      ref={frame}
      title="Ô soạn mẫu"
      srcDoc={`<!doctype html><html lang="vi"><head>${printHead(kind, EDIT_CSS + oneSheet(kind))}</head><body><div class="to" style="width:${String(editWidth(kind))}mm"></div></body></html>`}
      className={cn("w-full rounded-lg border", className)}
      onLoad={(e) => {
        start(e.currentTarget);
      }}
    />
  );
}

/** Bốn phiếu một trang thì chỉ soạn một phiếu. */
const editWidth = (kind: PrintKind) => (kind.perSheet === 4 ? kind.width / 2 + 5 : kind.width);
const oneSheet = (kind: PrintKind) => (kind.perSheet === 4 ? ".to{grid-template-columns:96mm}" : "");
