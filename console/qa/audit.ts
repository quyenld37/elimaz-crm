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
  | "ngoai-token-bo-goc";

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
      const alt = el.querySelector("img[alt]")?.getAttribute("alt")?.trim();
      if (alt !== undefined && alt !== "") return alt;
    }
    return el.getAttribute("title")?.trim() ?? "";
  };
  const all = Array.from(document.body.querySelectorAll("*")).filter((el) => !ignored(el));

  // Che: điểm giữa phần tử bấm được phải là chính nó (hoặc con của nó).
  const coveredBy = (el: Element): Element | null => {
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
  const rangeRight = (el: Element): number | null => {
    if (typeof Range.prototype.getBoundingClientRect !== "function") return null;
    let right: number | null = null;
    for (const n of Array.from(el.childNodes)) {
      if (n.nodeType !== Node.TEXT_NODE || (n.textContent ?? "").trim() === "") continue;
      const range = document.createRange();
      range.selectNodeContents(n);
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
    if (wide === null || ellipsisOn(el, box)) continue;
    if (clippedBy(el) !== null) add("cat-chu", el, `chữ bị cắt mất, không có "…" (${wide})`);
    else if (!insideScroll(el)) add("tran-chu", el, wide);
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
