# Task 717 — Giao diện bước 2 lô 2: form, hộp thoại

Yêu cầu: `docs/yeu-cau/2026-12-18-lam-lai-giao-dien.md` (bước 2, lô 2). Loại việc (quy trình mục 3): A. Chỉ màn hình (console), không chạm Go, OpenAPI, SQL.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có (không chạm Go).
- Gói phụ thuộc ngược (go list): không áp dụng (không chạm Go).
- Operation OpenAPI bị chạm, oasdiff: không có.
- Chỗ dùng trên màn hình:
  - Mới: `console/src/shared/khung/form.tsx` (`FormBar`, `ErrorSummary`), `dialogs.tsx` (`FormDialog`, `ConfirmPopover`, `ConfirmDialog`, `BulkPreview`, `BulkResult`), xuất ở `index.ts`. Chưa màn thật nào dùng (chuyển ở bước 4).
  - Trang thử: `src/khung1812/FormsDemo.tsx` mới (`?man=form`), `OrdersDemo.tsx` thêm `hop=ketqua|huy`, `KhungApp.tsx` thêm màn. Ca chụp và dò vỡ: `qa/khungCases.ts` thêm 11 ca, `qa/khung1812-shot.ts` thêm 4 ca vào các bề ngang nhỏ.
  - Đầu bảng (chủ shop 18/12, chuyển từ Task 716 sang task này): `shared/khung/data-table.tsx` và màn mẫu `mau1812/OrdersScreen.tsx` (hướng c): đầu bảng cao 36px, nền `bg-secondary`, chữ 13px `text-muted-foreground`; thân bảng nền `bg-card` (trắng), ô ghim nền `bg-card`.
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: `cd console && npx vitest run src/shared/khung src/khung1812 src/mau1812 qa`, `npx tsc --noEmit`, `npx eslint .`; máy dò vỡ `do-vo` và bộ so mẫu trên GitHub.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: bộ cũ `src/ui` (`FormDialog`, `ConfirmPopover`, `SaveBar`, `Form`, `BulkResult`, `BulkBar`), màn mẫu `mau1812/ProductScreen.tsx` (`SaveBar`, `ErrorSummary`), `shared/khung` lô 1 (`Section`, `BulkBar`, hỏi Lưu · Bỏ · Ở lại trong `ListDetail`).
- Dùng lại / viết mới vì:
  - Giữ đúng cách hoạt động của bộ cũ (chủ shop OK 18/12): form ≤ 5 ô trong hộp, chữ chưa lưu thì hỏi trước khi đóng; hỏi lại cạnh nút cho xóa nhỏ, focus "Không xóa"; hộp giữa màn cho việc lớn, lý do; Ctrl/⌘ S; kết quả từng phần với "chưa rõ kết quả" đếm riêng.
  - Viết mới trong `shared/khung` vì bộ cũ `src/ui` đã bỏ (chủ shop 18/12, luật lint `crm/khong-dung-bo-cu`). Kiểu lấy từ màn mẫu Sản phẩm (thanh Lưu, khối lỗi liệt kê từng lỗi). Form dài mở ở khung phải của `ListDetail` (luật danh sách – chi tiết), không trang riêng; hỏi khi đổi dòng dùng lại của `ListDetail`.
  - Bỏ "Còn N ô cần sửa" + tự cuộn tới ô lỗi đầu của `src/ui/Form.tsx`: khối lỗi của màn mẫu (đã duyệt bước 1) liệt kê từng lỗi, bấm để tới ô.

## Soát thiết kế

5.1–5.10: không áp dụng: chỉ màn hình với dữ liệu giả, không chạm dữ liệu, module, transaction, API, quyền máy chủ.
5.11: không thêm thư viện (component shadcn đã có: dialog, alert-dialog, popover, field, alert, table).
5.12: mã chung ở `src/shared/khung`, có ghi chú trong `index.ts`.
6.1–6.11: không áp dụng: không có ghi dữ liệu thật; các hộp khóa nút khi `busy` để không gửi hai lần.
6.12: không có dữ liệu cá nhân (dữ liệu bịa).
6.13: không áp dụng (không có quyền mới).

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Form dài: Ctrl/⌘ S lưu khi có thay đổi, luôn chặn hộp "Lưu trang"; không đổi hay đang lưu thì không lưu, nút khóa; dòng trạng thái lỗi > có thay đổi > ghi chú; Hủy thay đổi chỉ khi có thay đổi; phím khác không lưu | `form.test.tsx` describe FormBar (4 test) | `cd console && npx vitest run src/shared/khung` | qua |
| Khối lỗi: "Chưa lưu được: N lỗi cần sửa", bấm tên ô focus ô; không lỗi không vẽ | `form.test.tsx` describe ErrorSummary (2 test) | như trên | qua |
| Form ≤ 5 ô trong hộp: không chữ chưa lưu thì Hủy đóng ngay; có thì hỏi, Ở lại / Bỏ thay đổi; Enter và nút chính gửi; đang lưu không gửi, Hủy khóa | `dialogs.test.tsx` describe FormDialog (3 test) | như trên | qua |
| Hỏi cạnh nút: focus "Không xóa", Xóa gọi và đóng, Không xóa không gọi | `dialogs.test.tsx` describe ConfirmPopover (2 test) | như trên | qua |
| Hỏi giữa màn: lý do bắt buộc (khoảng trắng không tính, gửi lý do đã cắt); gõ đúng mã mới bấm được, sai báo "Chưa khớp."; focus nút Không; mở lại sau khi xác nhận thì hai ô trống (phát hiện của reviewer) | `dialogs.test.tsx` describe ConfirmDialog (2 test), ConfirmDialog mở lại (1 test) | như trên | qua |
| Xem trước sửa nhiều: "Sẽ đổi 2 sản phẩm · bỏ qua 1 sản phẩm.", nút "Đổi giá 2 sản phẩm", lý do bỏ qua; 0 mục thì khóa | `dialogs.test.tsx` describe BulkPreview (2 test) | như trên | qua |
| Kết quả từng phần: câu tóm tắt ba vế, bấm mã mở mục (cả mục chưa rõ), × đóng; làm được hết chỉ câu tóm tắt | `dialogs.test.tsx` describe BulkResult (2 test) | như trên | qua |
| Khung, màn mẫu, máy dò, so mẫu không gãy | cả các bộ test liên quan | `cd console && npx vitest run src/shared/khung src/khung1812 src/mau1812 qa` | Tests 137 passed |
| Không vỡ: 35 ca × 6 bề ngang (390, 768, 1024, 1280, 1512, 1920), gồm 11 ca lô 2 | `qa/do-vo.ts` trên GitHub | workflow `do-vo` run 50311377851 (commit tạm 205795f9, nhánh `ci/mau-1812` đã nhờ xóa); lần 12 (run 50308480961) đỏ 20 lỗi `cat-chu-an` trong hộp xem trước, đã sửa bằng `OneLine` | xanh: "35 ca × 6 bề ngang. Lỗi: 0. Lỗi JS: 0." |
| Khung khớp màn mẫu Đơn sau khi đổi đầu bảng | `qa/so-mau.ts` trên GitHub | cùng run | xanh: "2 ca ở 1512px, 9 thuộc tính mỗi phần. Lệch: 0. Lỗi JS: 0." |
| Ảnh duyệt lô 2 và đầu bảng mới | `qa/khung1812-shot.ts` | workflow `mau-giao-dien` run 50311377877 | xanh; ảnh ở thư mục ghi chú `task-717-anh/`, chủ shop xem khi về |
| Kiểu, lint | — | `npx tsc --noEmit`; `npx eslint src qa` | tsc 0 lỗi; eslint 0 lỗi, 1 cảnh báo có sẵn (`src/screens/inbox/ConversationList.tsx`) |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- Chủ shop vắng mặt và đã bảo làm xong lô 2 rồi làm tiếp bước 3, khi về sẽ kiểm. Vì vậy nhịp 2 (test, dò vỡ, reviewer, commit) chạy luôn, không chờ chủ shop duyệt ảnh. Chủ shop xem ảnh sau; cần sửa thì sửa theo góp ý.
- Màu đầu bảng: chủ shop bảo "chọn màu cho phù hợp". Mình chọn nền `bg-secondary` (#eef2f6) đặt trên thân bảng trắng, vì nền trang Navy (#f4f6fb) gần trùng `bg-muted` (#f1f5f9) nên đầu bảng không nổi nếu thân bảng trong suốt.

## Việc phát hiện thêm

- Màn mẫu `mau1812/ProductScreen.tsx` còn bản riêng `SaveBar`, `ErrorSummary` (trùng việc với `FormBar`, `ErrorSummary` của khung). Bước 4 khi chuyển màn Sản phẩm dùng bản của khung.
- Lần chụp 12: hộp xem trước đổi giá có mục giá 0 ₫ đổi thành 0 ₫; đã chuyển mục đó sang "bỏ qua" kèm lý do (trang thử).

## Reviewer

Kết luận: ĐẠT (agent reviewer, Sonnet, 18/12, lần 2).
- Lần 1 CẦN SỬA: `ConfirmDialog` giữ lý do và chữ gõ xác nhận khi bên gọi tự đóng hộp sau khi xác nhận, nên mở lại cho mục khác thì nút bật ngay. Đã sửa: xóa hai ô khi `open` chuyển sang false (chỉnh state lúc vẽ), thêm test "ConfirmDialog mở lại" (đỏ trước khi sửa).
- Lần 2 ĐẠT, không phát hiện phải sửa. Ghi chú: comment `;;` thừa ở `KhungApp.tsx` (đã sửa); màn mẫu Sản phẩm còn bản `SaveBar`/`ErrorSummary` riêng (ghi ở Việc phát hiện thêm).
