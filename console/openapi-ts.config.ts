// Sinh client TypeScript từ hợp đồng API (nguồn duy nhất: ../openapi/openapi.yaml). Chạy bằng `make gen`
// (hoặc `npm run gen`); không sửa tay console/src/api/**. Lựa chọn công cụ: docs/chon-cong-cu-console.md.
import { defineConfig } from "@hey-api/openapi-ts";

export default defineConfig({
  input: "../openapi/openapi.yaml",
  output: {
    path: "src/api",
    // Hai tệp này dồn cả danh sách API vào một dòng: PR nào đổi API cũng xung đột với nhau. "prettier" có sẵn không làm
    // gì vì .prettierignore bỏ qua src/api, nên trỏ --ignore-path đi chỗ khác.
    postProcess: [
      {
        command: "prettier",
        args: ["--write", "--ignore-path", "/dev/null", "{{path}}/index.ts", "{{path}}/sdk.gen.ts"],
      },
    ],
  },
  plugins: ["@hey-api/client-fetch", "@hey-api/typescript", "@hey-api/sdk"],
});
