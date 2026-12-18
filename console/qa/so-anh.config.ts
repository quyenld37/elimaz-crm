// So ảnh trang khung với ảnh chuẩn (bước 3 làm lại giao diện, Task 718): mỗi ca của qa/khungCases.ts ở 1512×767 và
// 390×844, so với qa/anh-chuan/<ca>-<bề ngang>.png. Chạy trên GitHub (workflow do-vo, Chromium), không chạy trên máy
// Mac (luật chủ shop). Ảnh chuẩn chỉ đổi khi chủ shop OK ảnh của đúng bản đó: bấm tay workflow do-vo với
// cap-nhat-anh-chuan, tải artifact anh-chuan-moi, chép vào qa/anh-chuan, commit (qa/anh-chuan/README.md).
// Ca chưa có ảnh chuẩn thì bỏ qua (ghi rõ trong báo cáo), không tự ghi ảnh mới.
import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.CRM_QA_PORT ?? "5164");
if ([4175, 4176, 4180, 4181].includes(port)) throw new Error(`cổng ${String(port)} dành cho việc khác`);

export default defineConfig({
  testDir: ".",
  testMatch: /so-anh\.spec\.ts$/,
  snapshotPathTemplate: "{testDir}/anh-chuan/{arg}{ext}",
  updateSnapshots: "none",
  fullyParallel: true,
  forbidOnly: process.env.CI !== undefined,
  retries: 0,
  reporter: [["list"], ["html", { open: "never", outputFolder: "../../so-anh/bao-cao" }]],
  outputDir: "../../so-anh/ket-qua",
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.001 } },
  use: { baseURL: `http://127.0.0.1:${String(port)}`, ...devices["Desktop Chrome"] },
  webServer: {
    // Lệnh chạy ở thư mục console (mặc định là thư mục của tệp cấu hình này, qa/, nơi không có khung-1812.html).
    cwd: "..",
    command: `npx vite --port ${String(port)} --strictPort --host 127.0.0.1`,
    url: `http://127.0.0.1:${String(port)}/khung-1812.html`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: { CRM_VITE_PORT: String(port) },
  },
});
