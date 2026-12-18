// Lint của màn hình (kế hoạch M0 Task 17): typescript-eslint strict-type-checked + stylistic-type-checked qua
// projectService, react-hooks; cấm any và ép kiểu trong src/** (trừ test); chỉ lớp realtime được gọi fetch thẳng
// (cả fetch, globalThis.fetch, window.fetch, self.fetch).
// typescript-eslint đọc kiểu qua API TypeScript 6 (gói `typescript` là bí danh của @typescript/typescript6);
// cổng kiểu `tsc --noEmit` chạy TypeScript 7.0.2. Lý do: docs/chon-cong-cu-console.md.
import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";
import { khoaKhung } from "./qa/khoaKhung.js";
import { khongDungBoCu } from "./qa/khongDungBoCu.js";

const BTN = "(^|\\s)btn(-[\\w-]+)?(\\s|$)";
const USE_UI = "Dùng khung src/shared/khung và component shadcn (@/components/ui).";

export default tseslint.config(
  { ignores: ["dist/**", "src/api/**", "node_modules/**"] },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  reactHooks.configs.flat.recommended,
  {
    languageOptions: {
      globals: { ...globals.browser },
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/**/*.test.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/consistent-type-assertions": ["error", { assertionStyle: "never" }],
      "@typescript-eslint/no-non-null-assertion": "error",
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/realtime/**", "src/**/*.test.{ts,tsx}"],
    rules: {
      "no-restricted-globals": [
        "error",
        {
          name: "fetch",
          message: "Gọi API qua client sinh trong src/api (luật console 2); chỉ src/realtime được fetch thẳng.",
        },
        {
          name: "process",
          message: "Mã chạy trên trình duyệt không có process; cấu hình dựng đọc bằng import.meta.env.",
        },
      ],
      // Ghi chú reviewer Task 17: fetch qua đối tượng toàn cục cũng bị chặn (M1 Task 48).
      "no-restricted-properties": [
        "error",
        ...["globalThis", "window", "self"].map((object) => ({
          object,
          property: "fetch",
          message: "Gọi API qua client sinh trong src/api (luật console 2); chỉ src/realtime được fetch thẳng.",
        })),
      ],
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/ui/**", "src/components/ui/**", "src/**/*.test.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        { selector: 'JSXOpeningElement[name.name="dialog"]', message: `<dialog> viết tay bị chặn. ${USE_UI}` },
        { selector: 'JSXOpeningElement[name.name="table"]', message: `<table> viết tay bị chặn. ${USE_UI}` },
        {
          selector: `JSXAttribute[name.name="className"] Literal[value=/${BTN}/]`,
          message: `Lớp btn viết tay bị chặn. ${USE_UI}`,
        },
        {
          selector: `JSXAttribute[name.name="className"] TemplateElement[value.raw=/${BTN}/]`,
          message: `Lớp btn viết tay bị chặn. ${USE_UI}`,
        },
        {
          // ux-0312 (apps/crm/DESIGN.md): khoảng cách đặt bằng gap của khung cha (ui/Stack hay CSS của màn bằng
          // var(--space-*)), không đặt tay trên từng phần tử.
          selector:
            'JSXAttribute[name.name="style"] Property[key.name=/^(margin|padding|gap|rowGap|columnGap)(Top|Bottom|Left|Right|Block|Inline)?$/]',
          message: "Khoảng cách viết tay trong style bị chặn: dùng ui/Stack hoặc CSS của màn với var(--space-*).",
        },
      ],
    },
  },
  {
    // Chủ shop 18/12/2026: mọi màn dùng khung mới (src/shared/khung + shadcn); khung mới và màn đã chuyển không nhập bộ
    // cũ src/ui (xóa ở bước 5). Luật ở qa/khongDungBoCu.js.
    files: ["src/**/*.{ts,tsx}"],
    // Bước 3 (Task 718): khung và màn đã chuyển chỉ dùng giá trị theme, màn chỉ ghép từ khung (qa/khoaKhung.js).
    plugins: { crm: { rules: { "khong-dung-bo-cu": khongDungBoCu, "khoa-khung": khoaKhung } } },
    rules: { "crm/khong-dung-bo-cu": "error", "crm/khoa-khung": "error" },
  },
  {
    // Mã shadcn/ui chép bằng `npx shadcn add` (Task 704; component và hook đi kèm như use-mobile): giữ đúng bản gốc
    // (luật CLAUDE.md), nên nới các luật kiểu viết mà mã gốc không theo. Màn đã chuyển dùng thẳng hoặc qua khung src/shared/khung.
    files: ["src/components/ui/**/*.{ts,tsx}", "src/hooks/**/*.{ts,tsx}"],
    rules: {
      "@typescript-eslint/consistent-type-definitions": "off",
      "@typescript-eslint/no-confusing-void-expression": "off",
      "@typescript-eslint/no-unnecessary-type-assertion": "off",
      "react-hooks/set-state-in-effect": "off",
      "@typescript-eslint/consistent-type-assertions": "off",
      "@typescript-eslint/prefer-nullish-coalescing": "off",
      "@typescript-eslint/array-type": "off",
      "@typescript-eslint/restrict-template-expressions": "off",
      "@typescript-eslint/no-unnecessary-condition": "off",
    },
  },
  {
    // chart.tsx của shadcn (Task 716) đọc `payload` của recharts, kiểu gốc là any: giữ đúng bản CLI ghi ra.
    files: ["src/components/ui/chart.tsx"],
    rules: {
      "@typescript-eslint/no-unsafe-assignment": "off",
      "@typescript-eslint/no-unsafe-member-access": "off",
      "@typescript-eslint/no-unsafe-argument": "off",
    },
  },
  {
    files: ["**/*.js"],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: { globals: { ...globals.node } },
  },
);
