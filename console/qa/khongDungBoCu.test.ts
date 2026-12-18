// Luật lint "không dùng bộ cũ" (chủ shop 18/12): mã của khung mới, và mọi màn nhập khung mới, không được nhập từ bộ cũ
// src/ui. Chạy luật trên mã mẫu bằng Linter của ESLint, đường dẫn tệp giả trong src/.
import { Linter } from "eslint";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { khongDungBoCu } from "./khongDungBoCu.js";

const SRC = join(import.meta.dirname, "..", "src");

function lint(file: string, code: string): string[] {
  const linter = new Linter({ configType: "flat" });
  const messages = linter.verify(
    code,
    [
      {
        files: ["**/*.tsx", "**/*.ts"],
        languageOptions: { ecmaVersion: "latest", sourceType: "module" },
        plugins: { crm: { rules: { "khong-dung-bo-cu": khongDungBoCu } } },
        rules: { "crm/khong-dung-bo-cu": "error" },
      },
    ],
    join(SRC, file),
  );
  return messages.map((m) => m.message);
}

describe("crm/khong-dung-bo-cu", () => {
  it("tệp trong khung mới nhập bộ cũ (đường tương đối hay @/ui): báo", () => {
    expect(lint("shared/khung/x.ts", 'import { Money } from "../../ui/Money";')).toHaveLength(1);
    expect(lint("khung1812/x.ts", 'import { Button } from "@/ui/Button";')).toHaveLength(1);
    expect(lint("shared/khung/x.ts", 'export { Pager } from "../../ui";')).toHaveLength(1);
  });

  it("màn ở chỗ khác mà đã nhập khung mới thì cũng không được nhập bộ cũ", () => {
    const code = 'import { DataTable } from "../../shared/khung";\nimport { StatusChip } from "../../ui";';
    expect(lint("screens/don/List.tsx", code)).toHaveLength(1);
  });

  it("được: component shadcn (@/components/ui), cn, nhập trong khung; màn cũ chưa chuyển vẫn dùng bộ cũ", () => {
    const ok =
      'import { Button } from "@/components/ui/button";\nimport { cn } from "cn";\nimport { Pager } from "./pager";';
    expect(lint("shared/khung/x.tsx", ok)).toEqual([]);
    expect(lint("screens/don/List.tsx", 'import { StatusChip } from "../../ui";')).toEqual([]);
  });

  it("câu báo nói rõ phải dùng gì", () => {
    expect(lint("shared/khung/x.ts", 'import { Money } from "../../ui/Money";')[0]).toContain("src/shared/khung");
  });
});
