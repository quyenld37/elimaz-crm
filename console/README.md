# Màn hình nhân viên CRM (console)

React + Vite + shadcn. Giao diện: `../DESIGN.md`. Luật code: `../CLAUDE.md`, `../.claude/rules/console.md`.

| Việc                    | Lệnh (chạy trong `apps/crm/console`)    |
| ----------------------- | --------------------------------------- |
| Xem màn với dữ liệu giả | `npm run dev:gia` (cổng 5163)           |
| Dev server với API thật | `npm run dev` (cổng 4192, API dev 4197) |
| Test                    | `npx vitest run <tệp>`                  |
| Kiểu, lint              | `npx tsc --noEmit`, `npx eslint <tệp>`  |

Đổi bộ dữ liệu giả bằng biến `CRM_HO_SO`: `thuong`, `rong` (trống), `mot` (1 dòng), `200` (200 dòng), `tron` (tên dài,
số lớn), `tai` (đang tải), `loi` (lỗi 500), `khong-quyen` (403). Mã: `qa/fakeApi.ts`, `qa/devGia.ts`, `qa/hardData.ts`.
