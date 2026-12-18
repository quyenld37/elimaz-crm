// Chạy một luật ESLint của console (qa/*.js) trên mã mẫu, đường dẫn tệp giả trong src/: phần chung của test các luật.
import type { Rule } from "eslint";
import { Linter } from "eslint";
import { join } from "node:path";
import tseslint from "typescript-eslint";

const SRC = join(import.meta.dirname, "..", "src");

/** Câu báo của luật `crm/<name>` khi soát `code` như tệp `src/<file>` (TSX được). */
export function lintRule(name: string, rule: Rule.RuleModule, file: string, code: string): string[] {
  const linter = new Linter({ configType: "flat" });
  const messages = linter.verify(
    code,
    [
      {
        files: ["**/*.tsx", "**/*.ts"],
        languageOptions: {
          parser: tseslint.parser,
          parserOptions: { ecmaFeatures: { jsx: true } },
          ecmaVersion: "latest",
          sourceType: "module",
        },
        plugins: { crm: { rules: { [name]: rule } } },
        rules: { [`crm/${name}`]: "error" },
      },
    ],
    join(SRC, file),
  );
  return messages.map((m) => m.message);
}
