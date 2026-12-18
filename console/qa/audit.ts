// Luật soát một trang của bộ kiểm check-ui (Task 634, đợt UI ux-2911). Chạy TRONG trình duyệt qua page.evaluate, nên
// `auditDom` và `collectTokens` tự chứa mọi hàm phụ (không gọi gì ở cấp mô-đun). Phần tử trong [data-qa-ignore] bị bỏ
// qua. Luật:
// - cuon-ngang: trang rộng hơn khung; tran-mep: phần tử ngoài cùng vượt mép phải (không tính trong khung tự cuộn);
//   cuon-ngang-trong: một khung tự cuộn ngang bên trong trang (vd. bảng rộng trên điện thoại), để soát.
// - tran-chu: chữ dài hơn khung và tràn ra ngoài; cat-chu: chữ bị cắt (khung hidden) mà không có "…".
// - che: điểm giữa của nút, ô, liên kết là một phần tử khác (không tính phần tử dính `sticky`; phần tử `fixed` chỉ
//   tính ở lượt cuối trang `phase: "bottom"`, vì ở đầu trang nội dung còn cuộn ra khỏi chỗ bị đè được).
// - thieu-nhan, thieu-placeholder: ô nhập không nhãn; ô chữ không có chữ gợi ý. nut-khong-ten: nút, liên kết không tên.
// - ngoai-token-mau / -chu / -bo-goc: màu (chữ, nền, viền), cỡ chữ, bo góc ngoài bộ token.
// - cat-chu-an (Task 716, máy dò vỡ): chữ bị cắt "…" hoặc line-clamp mà không nằm trong [data-cat-chu] (chỗ cố ý cắt).
// - de-chu (Task 716): hai dòng chữ đang hiện đè lên nhau quá 2 px mỗi chiều (khung dòng chữ có phần thừa trên dưới) (so từng dòng chữ thật, đã cắt theo khung cha cắt/cuộn). Không báo khi một bên nằm trong tấm có nền hay ô dính (cột ghim) có nền che lên.
// - bop-chu (Task 716): khối chữ bị bóp hẹp tới mức mỗi dòng chỉ còn vài ký tự (3 dòng trở lên, rộng dưới 4 lần cỡ chữ).
// Tùy chọn `mark`: gắn data-qa-vo="<loại>" vào phần tử bị báo để máy dò vỡ khoanh đỏ trên ảnh.

export type FindingKind =
  | "cuon-ngang"
  | "cuon-ngang-trong"
  | "tran-mep"
  | "tran-chu"
  | "cat-chu"
  | "che"
  | "thieu-nhan"
  | "thieu-placeholder"
  | "nut-khong-ten"
  | "ngoai-token-mau"
  | "ngoai-token-chu"
  | "ngoai-token-bo-goc"
  | "cat-chu-an"
  | "de-chu"
  | "bop-chu";

export interface Finding {
  kind: FindingKind;
  /** Phần tử: thẻ#id hoặc thẻ.lớp, kèm chữ ngắn của chính nó. */
  where: string;
  detail: string;
}

export interface AuditTokens {
  /** "r,g,b" của mọi màu token (bỏ độ trong). */
  colors: string[];
  /** Bo góc token, px. */
  radii: number[];
  fontSizes: number[];
}

export interface AuditOptions {
  /** "top" (mặc định): mọi luật. "bottom": chỉ luật che, có tính phần tử fixed (đã cuộn hết trang). */
  phase?: "top" | "bottom";
  /** Gắn data-qa-vo vào phần tử bị báo (để chụp ảnh khoanh chỗ vỡ). */
  mark?: boolean;
  /** Báo cat-chu-an: chỗ cắt "…" phải mang [data-cat-chu] (giao diện mới, Task 716; màn cũ chưa đánh dấu). */
  cutMarks?: boolean;
}

export function auditDom(tokens: AuditTokens, opts: AuditOptions = {}): Finding[] {
  const phase = opts.phase ?? "top";
  const out: Finding[] = [];
  const W = window.innerWidth;
  const H = window.innerHeight;

  const ownText = (el: Element): string => {
    let t = "";
    for (const n of Array.from(el.childNodes)) if (n.nodeType === Node.TEXT_NODE) t += n.textContent ?? "";
    return t.replace(/\s+/gu, " ").trim();
  };
  const short = (s: string): string => (Array.from(s).length > 30 ? `${Array.from(s).slice(0, 30).join("")}…` : s);
  const describe = (el: Element): string => {
    const tag = el.tagName.toLowerCase();
    const cls = typeof el.className === "string" ? el.className.trim().split(/\s+/u)[0] : undefined;
    const base = el.id !== "" ? `${tag}#${el.id}` : cls !== undefined && cls !== "" ? `${tag}.${cls}` : tag;
    const text = el.getAttribute("aria-label") ?? ownText(el);
    return text !== "" ? `${base} "${short(text)}"` : base;
  };
  const ignored = (el: Element): boolean => el.closest("[data-qa-ignore]") !== null;
  // Khung 1×1 (lớp sr-only, chỉ cho trình đọc màn hình) và phần tử trong suốt (ô tích thật nằm dưới ô vẽ) không tính.
  const visible = (el: Element): boolean => {
    const r = el.getBoundingClientRect();
    if (r.width <= 1 || r.height <= 1) return false;
    const st = getComputedStyle(el);
    return st.visibility !== "hidden" && st.display !== "none" && st.opacity !== "0";
  };
  /** Khung người dùng tự cuộn được (overflow auto/scroll). */
  const scrolls = (st: CSSStyleDeclaration): boolean =>
    ["auto", "scroll"].includes(st.overflowX) || ["auto", "scroll"].includes(st.overflow);
  /** Khung cắt phần thừa (overflow hidden/clip). */
  const clips = (st: CSSStyleDeclaration): boolean =>
    ["hidden", "clip"].includes(st.overflowX) || ["hidden", "clip"].includes(st.overflow);
  const scrollBox = (st: CSSStyleDeclaration): boolean => scrolls(st) || clips(st);
  const add = (kind: FindingKind, el: Element | null, detail: string) => {
    if (opts.mark === true && el !== null) el.setAttribute("data-qa-vo", kind);
    out.push({ kind, where: el === null ? "trang" : describe(el), detail });
  };
  const nameOf = (el: Element): string => {
    const aria = el.getAttribute("aria-label")?.trim();
    if (aria !== undefined && aria !== "") return aria;
    const by = el.getAttribute("aria-labelledby");
    if (by !== null) {
      const t = by
        .split(/\s+/u)
        .map((id) => document.getElementById(id)?.textContent ?? "")
        .join(" ")
        .trim();
      if (t !== "") return t;
    }
    if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) {
      // Nhãn gắn bằng for="id" và nhãn bọc ô (không dùng el.labels: kiểu khác nhau giữa TypeScript 6 và 7).
      const byFor = el.id === "" ? [] : Array.from(document.querySelectorAll(`label[for="${CSS.escape(el.id)}"]`));
      const wrap = el.closest("label");
      const t = [...byFor, ...(wrap === null ? [] : [wrap])]
        .map((l) => l.textContent)
        .join(" ")
        .trim();
      if (t !== "") return t;
    } else {
      const t = el.textContent.trim();
      if (t !== "") return t;
      // Nút gắn nhãn bằng label for="id" (công tắc Switch của shadcn là button).
      if (el.id !== "") {
        const byFor = document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent.trim() ?? "";
        if (byFor !== "") return byFor;
      }
      const alt = el.querySelector("img[alt]")?.getAttribute("alt")?.trim();
      if (alt !== undefined && alt !== "") return alt;
    }
    return el.getAttribute("title")?.trim() ?? "";
  };
  const all = Array.from(document.body.querySelectorAll("*")).filter((el) => !ignored(el));

  // Che: điểm giữa phần tử bấm được phải là chính nó (hoặc con của nó).
  const coveredBy = (el: Element): Element | null => {
    // Cố ý khóa (nền sau hộp thoại, bảng dưới chi tiết phủ kín màn): không bấm được là đúng.
    if (el.closest('[inert], [aria-hidden="true"]') !== null) return null;
    const r = el.getBoundingClientRect();
    if (r.top < 0 || r.left < 0 || r.bottom > H || r.right > W) return null;
    for (let a = el.parentElement; a !== null && a !== document.body; a = a.parentElement) {
      if (!scrollBox(getComputedStyle(a))) continue;
      const ar = a.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      if (cx < ar.left || cx > ar.right || cy < ar.top || cy > ar.bottom) return null;
    }
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (hit === null || hit === el || el.contains(hit) || hit.contains(el)) return null;
    // Ô tích tự vẽ: ô thật và hình vẽ cùng nằm trong một nhãn.
    const label = el.closest("label");
    if (label?.contains(hit) === true) return null;
    for (let a: Element | null = hit; a !== null; a = a.parentElement) {
      const pos = getComputedStyle(a).position;
      if (pos === "sticky") return null;
      if (pos === "fixed" && phase === "top") return null;
    }
    return hit;
  };
  const interactive = all.filter((el) =>
    el.matches('button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [tabindex="0"]'),
  );
  for (const el of interactive) {
    if (!visible(el)) continue;
    const hit = coveredBy(el);
    if (hit !== null) add("che", el, `bị ${describe(hit)} đè lên`);
  }
  if (phase === "bottom") return out;

  // Cuộn ngang và phần tử ngoài cùng vượt mép phải.
  const pageWidth = document.documentElement.scrollWidth;
  if (pageWidth > W + 1) add("cuon-ngang", null, `trang rộng ${String(pageWidth)}px > khung ${String(W)}px`);
  // Nằm trong khung tự cuộn thì người dùng cuộn tới được (khung đó báo riêng ở cuon-ngang-trong); nằm trong khung cắt
  // (hidden) thì phần vượt mép bị mất, vẫn báo.
  const insideScroll = (el: Element): boolean => {
    for (let a = el.parentElement; a !== null && a !== document.body; a = a.parentElement) {
      if (scrolls(getComputedStyle(a))) return true;
    }
    return false;
  };
  const beyond = new Set<Element>();
  for (const el of all) {
    if (!visible(el)) continue;
    if (el.getBoundingClientRect().right > W + 1 && !insideScroll(el)) beyond.add(el);
  }
  for (const el of beyond) {
    if (el.parentElement !== null && beyond.has(el.parentElement)) continue;
    add("tran-mep", el, `vượt mép phải ${String(Math.round(el.getBoundingClientRect().right - W))}px`);
  }

  // Khung tự cuộn ngang bên trong trang (bảng rộng trên điện thoại…): không lỗi cuộn trang, nhưng báo để soát.
  for (const el of all) {
    if (!visible(el) || el === document.documentElement) continue;
    const st = getComputedStyle(el);
    if (["auto", "scroll"].includes(st.overflowX) && el.scrollWidth > el.clientWidth + 1) {
      add(
        "cuon-ngang-trong",
        el,
        `khung cuộn ngang: nội dung ${String(el.scrollWidth)}px, khung ${String(el.clientWidth)}px`,
      );
    }
  }

  // Chữ tràn hay bị cắt. Khối (block, ô bảng…): so độ rộng chữ với khung. Chữ nằm trong phần tử dòng (a, span…):
  // so khung chữ thật (Range) với khối chứa gần nhất.
  const blockOf = (el: Element): Element => {
    for (let a: Element | null = el; a !== null; a = a.parentElement) {
      const d = getComputedStyle(a).display;
      if (d !== "inline" && d !== "contents") return a;
    }
    return document.body;
  };
  const ellipsisOn = (from: Element, to: Element): boolean => {
    for (let a: Element | null = from; a !== null; a = a.parentElement) {
      const st = getComputedStyle(a);
      if (st.textOverflow === "ellipsis" && clips(st)) return true;
      if (a === to) break;
    }
    return false;
  };
  const clippedBy = (from: Element): Element | null => {
    for (let a: Element | null = from; a !== null && a !== document.body; a = a.parentElement) {
      const st = getComputedStyle(a);
      if (scrolls(st)) return null;
      if (clips(st)) return a;
    }
    return null;
  };
  /** Range của từng nút chữ có nội dung nằm ngay trong `el`. */
  const textRanges = (el: Element): Range[] =>
    Array.from(el.childNodes)
      .filter((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? "").trim() !== "")
      .map((n) => {
        const range = document.createRange();
        range.selectNodeContents(n);
        return range;
      });
  const rangeRight = (el: Element): number | null => {
    if (typeof Range.prototype.getBoundingClientRect !== "function") return null;
    let right: number | null = null;
    for (const range of textRanges(el)) {
      const b = range.getBoundingClientRect();
      if (b.width > 0) right = Math.max(right ?? b.right, b.right);
    }
    return right;
  };
  for (const el of all) {
    if (el.matches("input, textarea, select, option, script, style") || ownText(el) === "" || !visible(el)) continue;
    const box = blockOf(el);
    let wide: string | null = null;
    if (box === el) {
      if (el.scrollWidth > el.clientWidth + 1) {
        wide = `chữ rộng ${String(el.scrollWidth)}px, khung ${String(el.clientWidth)}px`;
      }
    } else {
      const right = rangeRight(el);
      const limit = box.getBoundingClientRect().right;
      if (right !== null && right > limit + 1) wide = `chữ vượt khung chứa ${String(Math.round(right - limit))}px`;
    }
    if (wide !== null && ellipsisOn(el, box)) {
      if (opts.cutMarks === true && el.closest("[data-cat-chu]") === null)
        add("cat-chu-an", el, `chữ bị cắt "…" nhưng không đánh dấu cố ý (${wide})`);
      continue;
    }
    if (wide === null) {
      if (opts.cutMarks !== true) continue;
      const st = getComputedStyle(el);
      const clamp = st.getPropertyValue("-webkit-line-clamp");
      if (
        clamp !== "" &&
        clamp !== "none" &&
        el.scrollHeight > el.clientHeight + 1 &&
        el.closest("[data-cat-chu]") === null
      ) {
        add("cat-chu-an", el, `chữ bị cắt ${clamp} dòng nhưng không đánh dấu cố ý`);
      }
      continue;
    }
    if (clippedBy(el) !== null) add("cat-chu", el, `chữ bị cắt mất, không có "…" (${wide})`);
    else if (!insideScroll(el)) add("tran-chu", el, wide);
  }

  // Chữ đè chữ: mọi dòng chữ đang hiện (điểm giữa không bị phần tử khác che, trừ khi cái che là chữ; bỏ qua phần bị
  // ẩn khỏi trình đọc màn hình: [inert], [aria-hidden] như bảng dưới chi tiết phủ kín màn, nền sau hộp thoại), cắt theo khung cha cắt/cuộn, không được
  // giao nhau quá 2 px mỗi chiều với dòng chữ của phần tử khác (trừ cha – con).
  const clipCache = new Map<Element, DOMRect | null>();
  const clipOf = (el: Element): DOMRect | null => {
    const hit = clipCache.get(el);
    if (hit !== undefined) return hit;
    let box: DOMRect | null = null;
    for (let a: Element | null = el; a !== null && a !== document.body; a = a.parentElement) {
      if (!scrollBox(getComputedStyle(a))) continue;
      const r = a.getBoundingClientRect();
      box =
        box === null
          ? r
          : new DOMRect(
              Math.max(box.left, r.left),
              Math.max(box.top, r.top),
              Math.min(box.right, r.right) - Math.max(box.left, r.left),
              Math.min(box.bottom, r.bottom) - Math.max(box.top, r.top),
            );
    }
    clipCache.set(el, box);
    return box;
  };
  const lines: { el: Element; l: number; t: number; r: number; b: number }[] = [];
  if (typeof Range.prototype.getClientRects === "function") {
    for (const el of all) {
      if (el.closest('svg, [inert], [aria-hidden="true"]') !== null || ownText(el) === "" || !visible(el)) continue;
      const clip = clipOf(el);
      for (const range of textRanges(el)) {
        for (const q of Array.from(range.getClientRects())) {
          const l = Math.max(q.left, clip?.left ?? -Infinity, 0);
          const t = Math.max(q.top, clip?.top ?? -Infinity, 0);
          const r = Math.min(q.right, clip?.right ?? Infinity, W);
          const b = Math.min(q.bottom, clip?.bottom ?? Infinity, H);
          if (r - l < 1 || b - t < 1) continue;
          const top = document.elementFromPoint((l + r) / 2, (t + b) / 2);
          // Bị phần tử khác che thì không tính, trừ khi cái che là chữ (chính là chữ đè chữ).
          if (top === null) continue;
          if (!(top === el || el.contains(top) || top.contains(el)) && ownText(top) === "") continue;
          lines.push({ el, l, t, r, b });
        }
      }
    }
  }
  // Chữ bị bóp: đếm dòng thật của từng nút chữ.
  for (const el of all) {
    const own = ownText(el);
    if (Array.from(own).length < 6 || el.closest("svg") !== null || !visible(el)) continue;
    const fs = Number.parseFloat(getComputedStyle(el).fontSize);
    for (const n of Array.from(el.childNodes)) {
      if (n.nodeType !== Node.TEXT_NODE || Array.from((n.textContent ?? "").trim()).length < 6) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      if (typeof range.getClientRects !== "function") continue;
      const rows = new Set(Array.from(range.getClientRects()).map((q) => Math.round(q.top)));
      const width = el.getBoundingClientRect().width;
      if (rows.size >= 3 && width < fs * 4) {
        add("bop-chu", el, `chữ bị bóp còn ${String(Math.round(width))}px, ${String(rows.size)} dòng`);
        break;
      }
    }
  }

  lines.sort((x, y) => x.t - y.t);
  /** Từ cha của `from` (nền của chính nhãn chữ không tính) đi lên tới cha chung với `other`, có phần tử nào có nền (không trong suốt) không. */
  const panelBetween = (from: Element, other: Element): boolean => {
    for (let x = from.parentElement; x !== null && !x.contains(other); x = x.parentElement) {
      const bg = /^rgba?\((\d+)[, ]+(\d+)[, ]+(\d+)(?:[,/ ]+([\d.]+))?\)$/u.exec(getComputedStyle(x).backgroundColor);
      if (bg !== null && (bg[4] === undefined || Number(bg[4]) > 0)) return true;
    }
    return false;
  };
  /** `from` (kể cả chính nó) nằm trong ô dính (sticky) có nền: cột ghim của bảng cuộn ngang che chữ cuộn qua, có chủ ý. */
  const stuckPanel = (from: Element, other: Element): boolean => {
    for (let x: Element | null = from; x !== null && !x.contains(other); x = x.parentElement) {
      const st = getComputedStyle(x);
      if (st.position !== "sticky") continue;
      const bg = /^rgba?\((\d+)[, ]+(\d+)[, ]+(\d+)(?:[,/ ]+([\d.]+))?\)$/u.exec(st.backgroundColor);
      if (bg !== null && (bg[4] === undefined || Number(bg[4]) > 0)) return true;
    }
    return false;
  };
  const overlapped = new Set<Element>();
  for (let i = 0; i < lines.length; i++) {
    const a = lines[i];
    if (a === undefined) continue;
    for (let j = i + 1; j < lines.length; j++) {
      const b = lines[j];
      if (b === undefined || b.t >= a.b) break;
      if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const w = Math.min(a.r, b.r) - Math.max(a.l, b.l);
      const h = Math.min(a.b, b.b) - Math.max(a.t, b.t);
      if (w <= 2 || h <= 2 || overlapped.has(a.el) || overlapped.has(b.el)) continue;
      // Một bên nằm trong tấm có nền (thanh dính đáy, ngăn bên…) che lên bên kia: là che, không phải chữ đè chữ.
      if (panelBetween(a.el, b.el) || panelBetween(b.el, a.el)) continue;
      if (stuckPanel(a.el, b.el) || stuckPanel(b.el, a.el)) continue;
      overlapped.add(a.el);
      add("de-chu", a.el, `chữ đè lên ${describe(b.el)} (${String(Math.round(w))}×${String(Math.round(h))}px)`);
    }
  }

  // Ô nhập: nhãn, chữ gợi ý. Nút: tên.
  for (const el of all) {
    if (el.matches('input:not([type="hidden"]), select, textarea')) {
      const name = nameOf(el);
      if (name === "") add("thieu-nhan", el, "ô không có nhãn (label, aria-label)");
      const textual =
        el instanceof HTMLTextAreaElement ||
        (el instanceof HTMLInputElement && ["text", "search", "tel", "email", "number", "url"].includes(el.type));
      if (
        textual &&
        (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) &&
        !el.disabled &&
        !el.readOnly &&
        el.placeholder.trim() === ""
      ) {
        add("thieu-placeholder", el, `ô "${short(name === "" ? "?" : name)}" không có chữ gợi ý (VD: …)`);
      }
    } else if (el.matches('button, a[href], [role="button"]') && nameOf(el) === "") {
      add("nut-khong-ten", el, "nút/liên kết không có tên đọc được (chữ, aria-label)");
    }
  }

  // Token: màu, cỡ chữ, bo góc.
  const colorSet = new Set(tokens.colors);
  const rgb = (c: string): { key: string; alpha: number } | null => {
    const m = /^rgba?\((\d+)[, ]+(\d+)[, ]+(\d+)(?:[,/ ]+([\d.]+%?))?\)$/u.exec(c.trim());
    if (m === null) return null;
    const a = m[4] === undefined ? 1 : m[4].endsWith("%") ? Number(m[4].slice(0, -1)) / 100 : Number(m[4]);
    return { key: `${m[1] ?? ""},${m[2] ?? ""},${m[3] ?? ""}`, alpha: a };
  };
  const checkColor = (el: Element, value: string, what: string) => {
    const c = rgb(value);
    if (c === null || c.alpha === 0 || colorSet.has(c.key)) return;
    add("ngoai-token-mau", el, `${what} rgb(${c.key})`);
  };
  for (const el of all) {
    if (!visible(el) || el.closest("svg") !== null || el.matches('input[type="checkbox"], input[type="radio"]')) {
      continue;
    }
    const st = getComputedStyle(el);
    const text = ownText(el) !== "";
    if (text) {
      checkColor(el, st.color, "màu chữ");
      const fs = Number.parseFloat(st.fontSize);
      if (Number.isFinite(fs) && !tokens.fontSizes.includes(Math.round(fs * 10) / 10)) {
        add("ngoai-token-chu", el, `cỡ chữ ${String(fs)}px`);
      }
    }
    checkColor(el, st.backgroundColor, "màu nền");
    const sides = ["Top", "Right", "Bottom", "Left"] as const;
    for (const s of sides) {
      const w = Number.parseFloat(st.getPropertyValue(`border-${s.toLowerCase()}-width`));
      const style = st.getPropertyValue(`border-${s.toLowerCase()}-style`);
      if (w > 0 && style !== "none" && style !== "") {
        checkColor(el, st.getPropertyValue(`border-${s.toLowerCase()}-color`), "màu viền");
        break;
      }
    }
    const r = el.getBoundingClientRect();
    const pill = Math.min(r.width, r.height) / 2;
    for (const corner of ["top-left", "top-right", "bottom-right", "bottom-left"]) {
      const raw = st.getPropertyValue(`border-${corner}-radius`).trim();
      if (raw === "" || raw === "0px" || raw.endsWith("%")) continue;
      const v = Number.parseFloat(raw);
      if (!Number.isFinite(v) || v === 0 || v >= 999 || v >= pill - 0.5) continue;
      if (!tokens.radii.includes(v)) {
        add("ngoai-token-bo-goc", el, `bo góc ${String(v)}px`);
        break;
      }
    }
  }
  return out;
}

/** Bộ token của trang đang mở: mọi biến CSS `--*` đọc được là màu; biến `--r*` là bo góc. Chỉ chạy trong trình duyệt. */
export function collectTokens(fontSizes: number[]): AuditTokens {
  const decls: [string, string][] = [];
  const walk = (rules: CSSRuleList) => {
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSStyleRule) {
        for (let i = 0; i < rule.style.length; i++) {
          const p = rule.style.item(i);
          if (p.startsWith("--")) decls.push([p, rule.style.getPropertyValue(p).trim()]);
        }
      }
      if ("cssRules" in rule && rule.cssRules instanceof CSSRuleList) walk(rule.cssRules);
    }
  };
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      walk(sheet.cssRules);
    } catch {
      // Bảng kiểu khác nguồn: không đọc được, bỏ qua.
    }
  }
  const probe = document.createElement("div");
  document.body.appendChild(probe);
  const colors = new Set<string>();
  const radii = new Set<number>();
  for (const [name, value] of decls) {
    probe.style.color = "";
    probe.style.color = value;
    if (probe.style.color !== "") {
      const m = /^rgba?\((\d+)[, ]+(\d+)[, ]+(\d+)/u.exec(getComputedStyle(probe).color);
      if (m !== null) colors.add(`${m[1] ?? ""},${m[2] ?? ""},${m[3] ?? ""}`);
    }
    if (/^--r(-|$)/u.test(name)) {
      probe.style.borderTopLeftRadius = "";
      probe.style.borderTopLeftRadius = value;
      const v = Number.parseFloat(getComputedStyle(probe).borderTopLeftRadius);
      if (Number.isFinite(v)) radii.add(v);
    }
  }
  probe.remove();
  return { colors: [...colors].sort(), radii: [...radii].sort((a, b) => a - b), fontSizes };
}

/** Kết quả trả về từ trang có đúng dạng Finding không. */
export function isFinding(v: unknown): v is Finding {
  return typeof v === "object" && v !== null && "kind" in v && "where" in v && "detail" in v;
}

/** Chạy auditDom trong trang (Playwright): gửi mã nguồn của hàm (tự chứa) kèm tham số dạng JSON. */
export async function runAuditIn(
  page: { evaluate: (expr: string) => Promise<unknown> },
  tokens: AuditTokens,
  opts: AuditOptions,
): Promise<Finding[]> {
  const found = await page.evaluate(`(${auditDom.toString()})(${JSON.stringify(tokens)}, ${JSON.stringify(opts)})`);
  return Array.isArray(found) ? found.filter(isFinding) : [];
}
