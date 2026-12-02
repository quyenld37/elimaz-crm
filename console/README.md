# Màn hình nhân viên CRM (console)

React + Vite. Luật: `../CLAUDE.md` (mục "Màn chỉ dùng `console/src/ui/`"), `../.claude/rules/console.md`.

| Việc             | Lệnh (chạy trong `apps/crm/console`)     |
| ---------------- | ---------------------------------------- |
| Test thành phần  | `npm test` (hoặc `npx vitest run <tệp>`) |
| Kiểu             | `npx tsc --noEmit`                       |
| Lint             | `npx eslint <tệp sửa>`                   |
| Dev server       | `npm run dev` (cổng 4192, API dev 4190)  |
| Bộ kiểm chống vỡ | `npm run check-ui -- …` (dưới đây)       |

## Bộ kiểm chống vỡ `check-ui` (Task 634)

Mở từng route của console trên Vite dev với **API giả** sinh từ `../openapi/openapi.yaml` theo **hồ sơ dữ liệu khó**,
ở các bề ngang 1512 / 1280 / 390, rồi báo bằng chữ những gì đang vỡ. Không phải test e2e (không có kịch bản
đúng/sai), không gọi máy chủ nào: mọi yêu cầu `/api`, `/health` bị chặn và trả bằng dữ liệu giả.

```sh
npm run check-ui -- --list                                  # route, nhóm (thư mục src/screens), hồ sơ
npm run check-ui -- --route /don                            # một route: 3 bề ngang × 4 hồ sơ mặc định
npm run check-ui -- --route /don/:id --route /don           # nhiều route
npm run check-ui -- --group don --group order-requests      # cả nhóm
npm run check-ui -- --all --widths 390 --profiles kho       # mọi route, chỉ điện thoại, chỉ hồ sơ khó
npm run check-ui -- --group khach --out bao-cao.txt --shots anh/   # ghi báo cáo chữ và ảnh chụp từng lượt
```

- `--widths` mặc định `1512,1280,390` (thêm `360` khi chữ có thể tràn trên máy nhỏ).
- `--profiles` mặc định `kho,rong,loi,khong-quyen`. Có: `thuong` (3 dòng thường), `rong` (0 dòng), `mot` (1 dòng),
  `200` (200 dòng), `ten60`, `ten120` (tên 60/120 ký tự không dấu cách), `kho` (200 dòng + tên 120 ký tự + số lớn),
  `loi` (máy chủ trả 500), `khong-quyen` (máy chủ trả 403). `/api/v1/me` luôn cấp đủ quyền để mở được mọi màn.
- `--url http://127.0.0.1:<cổng>`: dùng Vite đang chạy; không có thì tự mở Vite ở cổng 5149 (`CRM_QA_PORT`; không
  dùng 4175, 4176, 4180, 4181) và tự tắt khi xong.
- Thoát 0 khi không thấy lỗi, 1 khi có lỗi, 2 khi sai tham số.

Báo cáo (mỗi lượt route × bề ngang × hồ sơ, kèm tiêu đề h1 của trang để biết đã soát đúng trang):

| Mục                                     | Nghĩa                                                                                                                             |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Cuộn ngang cả trang                     | trang rộng hơn khung (luật: không cuộn ngang)                                                                                     |
| Tràn mép phải                           | phần tử ngoài cùng vượt mép phải, không nằm trong khung tự cuộn                                                                   |
| Khung cuộn ngang bên trong (soát)       | một khung tự cuộn ngang (vd. bảng rộng 2.400px trên điện thoại): không phải lỗi cuộn trang, nhưng thường do tên dài thiếu cắt "…" |
| Chữ tràn khung / Chữ bị cắt, không có … | chữ dài hơn khung; tên dài phải cắt "…" một dòng                                                                                  |
| Bị che                                  | điểm giữa của nút, ô, liên kết là phần tử khác (phần tử `fixed` chỉ tính khi đã cuộn hết trang; `sticky` không tính)              |
| Ô thiếu nhãn / Ô thiếu chữ gợi ý        | ô nhập không có nhãn; ô chữ không có placeholder ví dụ thật                                                                       |
| Nút không tên                           | nút, liên kết không có chữ hay `aria-label`                                                                                       |
| Màu / Cỡ chữ / Bo góc ngoài token       | màu không thuộc biến `--*` của CSS; cỡ chữ ngoài thang `FONT_SIZES`; bo góc ngoài `--r*` và 3, 4 px của mockup (`qa/check-ui.ts`) |
| Lỗi JavaScript                          | lỗi chưa bắt trong trang                                                                                                          |
| Đường API không có trong hợp đồng       | màn gọi đường mà `openapi.yaml` không có                                                                                          |

Phần tử nằm trong `[data-qa-ignore]` bị bỏ qua (chỉ dùng cho khung minh họa, ghi lý do cạnh chỗ đặt).

Dùng trong task giao diện: chạy nhóm màn của task ở 1512/1280/390, dán báo cáo chữ vào tệp task (mục bằng chứng),
sửa đến khi các mục của màn mình hết (trừ mục "soát" đã có lý do).

### Dữ liệu khó dùng chung

`qa/hardData.ts`: `HARD_NAME_60`, `HARD_NAME_120` (tên không dấu cách), `HARD_MONEY`, `HARD_COUNT`, `hardRows(n, make)`
và các hồ sơ `PROFILES`. Test vitest của màn dùng các hằng này cho ca tên dài, 0/1/200 dòng:

```ts
import { HARD_NAME_120, hardRows } from "../../../qa/hardData";
const rows = hardRows(200, (i) => ({ id: String(i), name: HARD_NAME_120 }));
```

Mã: `qa/check-ui.ts` (chạy), `qa/fakeApi.ts` (API giả từ schema), `qa/audit.ts` (luật soát, chạy trong trang),
`qa/routes.ts` (đọc route từ `src/screens/*/route.tsx`). Test: `npx vitest run qa`.
