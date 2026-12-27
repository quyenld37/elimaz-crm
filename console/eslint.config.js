// Lint của màn hình (kế hoạch M0 Task 17): typescript-eslint strict-type-checked + stylistic-type-checked qua
// projectService, react-hooks; cấm any và ép kiểu trong src/** (trừ test); chỉ lớp realtime được gọi fetch thẳng
// (cả fetch, globalThis.fetch, window.fetch, self.fetch).
// typescript-eslint đọc kiểu qua API TypeScript 6 (gói `typescript` là bí danh của @typescript/typescript6);
// cổng kiểu `tsc --noEmit` chạy TypeScript 7.0.2. Lý do: docs/chon-cong-cu-console.md.
import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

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
    // Luật giao diện (DESIGN.md): thẻ có sẵn thì dùng shadcn, kể cả <Input> mượn lịch hay ô tích của trình duyệt; màu
    // chỉ lấy từ theme.
    files: ["src/**/*.tsx"],
    ignores: ["src/components/ui/**", "src/shared/khung/**", "src/**/*.test.tsx"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "JSXOpeningElement[name.name=/^(button|input|select|textarea|table|dialog)$/]",
          message: "Dùng component shadcn (@/components/ui) hoặc khung src/shared/khung.",
        },
        {
          selector:
            "JSXAttribute[name.name='type'] Literal[value=/^(date|time|datetime-local|month|week|color|range|checkbox|radio)$/]",
          message:
            "Đây là ô của trình duyệt, không phải shadcn. Ngày giờ: DateField, DateTimeField (src/shared/khung); còn lại: Checkbox, RadioGroup, Slider.",
        },
        {
          selector: String.raw`JSXAttribute[name.name=/^(className|style)$/] Literal[value=/#[0-9a-f]{3,8}\b|\b(rgba?|hsla?|oklch)\(/i]`,
          message: "Màu chỉ lấy từ theme (src/shared/khung/theme.css).",
        },
      ],
    },
  },
  {
    // Hai màn cùng cần một thứ thì dời vào src/shared/khung, không mượn của màn khác. Được miễn: bốn thư mục cùng làm
    // nên module Đơn hàng, và web-banners (dùng luật ảnh của Sản phẩm từ trước).
    files: ["src/screens/*/*.{ts,tsx}"],
    ignores: ["src/screens/{don,len-don,shipping,payments,web-banners}/**", "src/**/*.test.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: String.raw`^\.\./(?!\.\.)[^/]+/`,
              message: "Không nhập từ thư mục màn khác: dời phần dùng chung vào src/shared/khung.",
            },
          ],
        },
      ],
    },
  },
  {
    // Mã shadcn/ui chép bằng `npx shadcn add` (kể cả hook đi kèm): giữ đúng bản gốc
    // (luật CLAUDE.md), nên nới các luật kiểu viết mà mã gốc không theo.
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
    // chart.tsx của shadcn đọc `payload` của recharts, kiểu gốc là any: giữ đúng bản CLI ghi ra.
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
