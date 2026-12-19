// Bản dựng: tệp tĩnh trong dist/ (container crm-console chỉ phục vụ tệp tĩnh, ADR-34; CSP ở docs/RUNBOOK.md).
// Test đơn vị: src/**/*.test.* và qa/**/*.test.ts (công cụ soát giao diện); test trình duyệt (e2e/*.spec.ts) chạy bằng Playwright.
// Dev: cổng 4192 theo kế hoạch (CRM_VITE_PORT để đổi khi nhiều phiên chạy song song), chuyển /api và /health
// sang api ở 4197 (cổng máy của api dev; CRM_API_URL để đổi). Không dùng 4175, 4176, 4180, 4181.
// `npm run dev:gia` (mode "gia", Task 719e): cổng 5163, API giả của qa/devGia.ts thay cho api (hồ sơ: CRM_HO_SO).
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";

const apiURL = process.env.CRM_API_URL ?? "http://127.0.0.1:4197";

/** API giả cho mode "gia": nạp qa/ lúc dev server khởi động, không có trong bản dựng. */
const fakeApi = (): Plugin => ({
  name: "crm-api-gia",
  apply: "serve",
  async configureServer(server) {
    const { loadSpec } = await import("./qa/fakeApi.ts");
    const { fakeApiMiddleware, profileFrom } = await import("./qa/devGia.ts");
    const profile = profileFrom(process.env.CRM_HO_SO);
    const spec = loadSpec(fileURLToPath(new URL("../openapi/openapi.yaml", import.meta.url)));
    server.middlewares.use(fakeApiMiddleware(spec, profile));
    server.config.logger.info(`  API giả, hồ sơ "${profile}" (CRM_HO_SO để đổi)`);
  },
});

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), ...(mode === "gia" ? [fakeApi()] : [])],
  // Bí danh @ cho mã component shadcn/ui (src/components/ui, Task 704).
  resolve: {
    alias: [
      { find: "@", replacement: fileURLToPath(new URL("./src", import.meta.url)) },
      // Mã gốc shadcn nhập `cn` từ gói "cn"; dùng bản đã báo thang của theme (src/shared/khung/cn.ts). "cn/config" giữ nguyên.
      { find: /^cn$/, replacement: fileURLToPath(new URL("./src/shared/khung/cn.ts", import.meta.url)) },
    ],
  },
  server: {
    host: "127.0.0.1",
    port: mode === "gia" ? 5163 : Number(process.env.CRM_VITE_PORT ?? "4192"),
    strictPort: true,
    ...(mode === "gia" ? {} : { proxy: { "/api": apiURL, "/health": apiURL } }),
  },
  build: { outDir: "dist", sourcemap: false },
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}", "qa/**/*.test.ts"],
    restoreMocks: true,
    setupFiles: ["src/test-setup.ts"],
    // Chốt chống treo của cả một test, rộng hơn hạn chờ 30 s của findBy*/waitFor (src/test-setup.ts).
    testTimeout: 60_000,
  },
}));
