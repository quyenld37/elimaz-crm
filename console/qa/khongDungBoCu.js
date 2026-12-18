// Luật ESLint "crm/khong-dung-bo-cu" (chủ shop 18/12/2026): mọi màn dùng khung mới (component shadcn qua
// src/shared/khung); bộ cũ src/ui chỉ để màn chưa chuyển không vỡ, xóa ở bước 5. Tệp thuộc khung mới (src/shared/khung,
// src/khung1812) hoặc có nhập khung mới thì không được nhập gì từ src/ui (đường tương đối hay "@/ui"). Không chặn
// "@/components/ui" (shadcn) và gói "cn".
import { dirname, join, resolve, sep } from "node:path";

export const SRC = join(import.meta.dirname, "..", "src");
const OLD = join(SRC, "ui");
/** Khung mới và các màn của nó (trang khung). */
export const NEW = [join(SRC, "shared", "khung"), join(SRC, "khung1812")];

export const inside = (p, dir) => p === dir || p.startsWith(dir + sep);

/** Đường thật trong src/ của một câu nhập; null nếu là gói ngoài. */
export function target(file, source) {
  if (source.startsWith("@/")) return join(SRC, source.slice(2));
  if (source.startsWith(".")) return resolve(dirname(file), source);
  return null;
}

/** @type {import("eslint").Rule.RuleModule} */
export const khongDungBoCu = {
  meta: {
    type: "problem",
    docs: { description: "Màn dùng khung mới không được nhập bộ cũ src/ui" },
    schema: [],
    messages: {
      boCu: "Bộ cũ src/ui đã bỏ (chủ shop 18/12): dùng src/shared/khung và component shadcn (@/components/ui).",
    },
  },
  create(context) {
    const file = context.filename;
    const sources = [];
    const collect = (node) => {
      if (node.source !== null && node.source !== undefined) sources.push(node.source);
    };
    return {
      ImportDeclaration: collect,
      ExportNamedDeclaration: collect,
      ExportAllDeclaration: collect,
      "Program:exit"() {
        const paths = sources.map((s) => ({ node: s, path: target(file, String(s.value)) }));
        const isNew =
          NEW.some((d) => inside(file, d)) || paths.some((p) => p.path !== null && NEW.some((d) => inside(p.path, d)));
        if (!isNew) return;
        for (const p of paths) {
          if (p.path !== null && inside(p.path, OLD)) context.report({ node: p.node, messageId: "boCu" });
        }
      },
    };
  },
};
