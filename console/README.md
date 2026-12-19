# Màn hình nhân viên CRM (console)

React + Vite. Luật: `../CLAUDE.md` (mục "Màn chỉ dùng `console/src/ui/`"), `../.claude/rules/console.md`.

| Việc            | Lệnh (chạy trong `apps/crm/console`)     |
| --------------- | ---------------------------------------- |
| Test thành phần | `npm test` (hoặc `npx vitest run <tệp>`) |
| Kiểu            | `npx tsc --noEmit`                       |
| Lint            | `npx eslint <tệp sửa>`                   |
| Dev server      | `npm run dev` (cổng 4192, API dev 4197)  |
| Máy dò vỡ, ảnh  | chỉ trên GitHub (workflow `do-vo`)       |

## Máy dò vỡ và ảnh màn thật (`qa/do-vo.ts`, Task 716, 721)

Chạy trên GitHub (workflow `.github/workflows/do-vo.yml`, khi đẩy `main` hay nhánh tạm `ci/mau-*`), không chạy trên
máy Mac. Mở trên Vite dev, trong Chromium, rồi soát vỡ (cuộn ngang, tràn, chữ cắt ngoài chỗ cố ý `data-cat-chu`, chữ
đè, nút bị che) ở 768, 1024, 1280, 1512, 1920 (kiểm kỹ) và 390 (cuộn ngang, chữ đè):

- ca của trang khung dùng chung `khung-1812.html` (`qa/khungCases.ts`);
- ca màn thật theo module (`qa/manThat.ts`), với **API giả** sinh từ `../openapi/openapi.yaml` theo **hồ sơ dữ liệu
  khó** (`qa/fakeApi.ts`, `qa/hardData.ts`); mọi yêu cầu `/api`, `/health` trả bằng dữ liệu giả, mọi origin khác bị
  chặn. Mỗi ca màn thật còn được chụp ở 1512, 1280, 390 vào `anh/` của artifact `do-vo` để chủ shop duyệt.

Có vỡ thì job đỏ, artifact có báo cáo `bao-cao.md` và ảnh khoanh đỏ chỗ vỡ.

### Thêm ca màn thật cho một module (bước 4)

Trong `qa/manThat.ts`, `MODULES.<thư mục src/screens>.cases`: `...states("/duong")` cho các trạng thái chuẩn, cộng
các ca có thao tác (`steps`: mở dòng, mở hộp, chọn nhiều). `npx vitest run qa/manThat.test.ts` kiểm route có thật,
và mọi đường màn của app (đọc từ chính các `route.tsx`) thuộc một task (`task`, `routeTasks`); thêm màn mới mà chưa
gắn task thì đỏ kèm tên đường.
Màn chưa chuyển sang khung không có ca (vỡ của màn cũ không làm đỏ CI). `onlyShell` chỉ soát vỏ app.

| Trạng thái (`STATES`) | Hồ sơ                | Dữ liệu                                                                                                                                                                                         |
| --------------------- | -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `thuong`              | `thuong`             | 3 dòng chữ thường                                                                                                                                                                               |
| `rong`, `mot`         | `rong`, `mot`        | 0 dòng, 1 dòng                                                                                                                                                                                  |
| `nhieu`               | `200`                | 200 dòng, còn trang sau                                                                                                                                                                         |
| `kho`                 | `tron`               | mỗi dòng một kiểu: tên 120 ký tự có dấu, 60 ký tự không dấu cách, emoji, địa chỉ 3 dòng, ghi chú nhiều đoạn; tiền 0 / âm (khi hợp đồng cho) / 1.234.567.890; số lượng 0 / 99.999; còn trang sau |
| `tai`                 | `tai`                | máy chủ không trả lời (đang tải)                                                                                                                                                                |
| `loi`, `khong-quyen`  | `loi`, `khong-quyen` | máy chủ trả 500, 403                                                                                                                                                                            |

Hồ sơ khác: `ten60`, `ten120`, `kho` (200 dòng, tên 120 ký tự không dấu cách, số lớn). `/api/v1/me` luôn cấp đủ quyền.
Phần tử nằm trong `[data-qa-ignore]` bị bỏ qua.

### Dữ liệu khó dùng chung

`qa/hardData.ts`: `HARD_NAME_60`, `HARD_NAME_120` (tên không dấu cách), `HARD_TEXT_120`, `HARD_TEXTS`, `HARD_MONEY`,
`HARD_COUNT`, `hardRows(n, make)` và các hồ sơ `PROFILES`. Test vitest của màn dùng các hằng này cho ca tên dài,
0/1/200 dòng:

```ts
import { HARD_NAME_120, hardRows } from "../../../qa/hardData";
const rows = hardRows(200, (i) => ({ id: String(i), name: HARD_NAME_120 }));
```

Mã: `qa/do-vo.ts` (chạy), `qa/manThat.ts` (ca màn thật), `qa/fakeApi.ts` (API giả từ schema), `qa/audit.ts` (luật
soát, chạy trong trang), `qa/routes.ts` (đọc route từ `src/screens/*/route.tsx`). Test: `npx vitest run qa`.
