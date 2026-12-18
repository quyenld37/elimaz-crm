// Luật ESLint "crm/khoa-khung" (bước 3 làm lại giao diện, Task 718, docs/yeu-cau/2026-12-18-lam-lai-giao-dien.md):
// khóa khung mới để màn sau không lệch.
// - Khung (src/shared/khung) và màn đã chuyển (src/khung1812, mọi tệp nhập khung): không màu viết tay trong lớp
//   (hex, rgb, hsl, oklch…; màu chỉ lấy từ theme), không thuộc tính style, không nhập CSS ngoài theme mới
//   (src/shared/khung/theme.css) và phông chữ @fontsource.
// - Riêng màn: không giá trị Tailwind tùy ý (`w-[120px]`, `mt-(--x)`), trừ khuôn lưới grid-cols-[…]/grid-rows-[…] (theme
//   không có thang cho khuôn lưới); không thẻ button, input, select, textarea, table, dialog viết tay và không nhập
//   Radix thẳng: dùng khung hoặc component shadcn (@/components/ui).
// Màn cũ chưa chuyển không bị soát (chúng đổi ở bước 4). Lớp có thật trong theme hay không: test qa/lopKhung.test.ts.
import { join } from "node:path";
import { NEW, SRC, inside, target } from "./khongDungBoCu.js";

const FRAME = join(SRC, "shared", "khung");
const SHADCN = join(SRC, "components", "ui");
const THEME = join(FRAME, "theme.css");
const RAW = new Set(["button", "input", "select", "textarea", "table", "dialog"]);
const COLOR = /#[0-9a-f]{3,8}\b|(?<![a-z])(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb|color-mix)\(/iu;

/** Phần tiện ích của một lớp (bỏ biến thể `md:`, `[tr:hover>&]:`); dấu ':' trong ngoặc không tách. */
function utility(token) {
  let depth = 0;
  let start = 0;
  for (let i = 0; i < token.length; i++) {
    const ch = token[i];
    if (ch === "[" || ch === "(") depth++;
    else if (ch === "]" || ch === ")") depth--;
    else if (ch === ":" && depth === 0) start = i + 1;
  }
  return token.slice(start);
}

/** Lớp có giá trị tùy ý: `w-[…]`, `mt-(…)`, hay thuộc tính tùy ý `[mask-type:…]`. */
const isArbitrary = (u) => /-[[(]/u.test(u) || /^\[[\w-]+:/u.test(u);
const isGrid = (u) => /^-?grid-(?:cols|rows)-[[(]/u.test(u);

/** @type {import("eslint").Rule.RuleModule} */
export const khoaKhung = {
  meta: {
    type: "problem",
    docs: { description: "Khung mới và màn đã chuyển chỉ dùng giá trị theme, màn chỉ ghép từ khung" },
    schema: [],
    messages: {
      tuyY: "Giá trị Tailwind tùy ý `{{cls}}` ở màn: dùng lớp có trong theme (src/shared/khung/theme.css) hoặc thành phần của khung.",
      mau: "Màu viết tay `{{cls}}`: màu chỉ lấy từ theme (src/shared/khung/theme.css).",
      style: "Thuộc tính style bị chặn: dùng lớp Tailwind có trong theme.",
      css: "Chỉ nhập theme mới src/shared/khung/theme.css (và phông @fontsource, @fontsource-variable): CSS cũ đã bỏ.",
      the: "Thẻ <{{tag}}> viết tay: dùng khung (src/shared/khung) hoặc component shadcn (@/components/ui).",
      radix: "Màn không nhập Radix thẳng: dùng component shadcn (@/components/ui) hoặc khung (src/shared/khung).",
    },
  },
  create(context) {
    const file = context.filename;
    if (inside(file, SHADCN)) return {};
    const isFrame = inside(file, FRAME);
    let isZone = NEW.some((d) => inside(file, d));
    /** Báo cáo chỉ đưa ra khi tệp thuộc vùng khóa; vùng chỉ biết hết khi đọc xong các câu nhập. */
    const pending = [];
    const later = (r) => pending.push(r);

    const checkText = (node, text) => {
      for (const token of text.split(/\s+/u)) {
        if (token === "") continue;
        const u = utility(token);
        if (!isArbitrary(u)) continue;
        if (COLOR.test(u)) later({ node, messageId: "mau", data: { cls: token } });
        if (!isFrame && !isGrid(u)) later({ node, messageId: "tuyY", data: { cls: token } });
      }
    };
    const onSource = (node) => {
      if (node.source === null || node.source === undefined) return;
      const src = String(node.source.value);
      const path = target(file, src);
      if (path !== null && NEW.some((d) => inside(path, d))) isZone = true;
      if (src.endsWith(".css") && !/^@fontsource(-variable)?\//u.test(src) && path !== THEME) {
        later({ node: node.source, messageId: "css" });
      }
      if (!isFrame && (src === "radix-ui" || src.startsWith("@radix-ui/"))) {
        later({ node: node.source, messageId: "radix" });
      }
    };

    return {
      ImportDeclaration: onSource,
      ExportNamedDeclaration: onSource,
      ExportAllDeclaration: onSource,
      Literal(node) {
        if (typeof node.value === "string") checkText(node, node.value);
      },
      TemplateElement(node) {
        checkText(node, node.value.raw);
      },
      JSXAttribute(node) {
        if (node.name.type === "JSXIdentifier" && node.name.name === "style") later({ node, messageId: "style" });
      },
      JSXOpeningElement(node) {
        if (isFrame || node.name.type !== "JSXIdentifier" || !RAW.has(node.name.name)) return;
        later({ node, messageId: "the", data: { tag: node.name.name } });
      },
      "Program:exit"() {
        if (!isZone) return;
        for (const r of pending) context.report(r);
      },
    };
  },
};
