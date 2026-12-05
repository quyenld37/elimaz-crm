# Task 677 — Màn Hãng trên web: đổi câu ô tích phí dự phòng

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A — phiên điều phối giao 05/12; chủ shop chọn "Đổi câu" cho ô tích phí dự phòng, đúng câu "Dùng phí dự phòng khi không hãng nào báo được phí hoặc website mất kết nối CRM" (phí dự phòng cũng là phí website dùng khi mất kết nối CRM, Task 668 `fallbackFee`).

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không (không chạm Go).
- Gói phụ thuộc ngược (go list): không áp dụng.
- Operation OpenAPI bị chạm, oasdiff: không.
- Chỗ dùng trên màn hình: `console/src/screens/web-carriers/WebCarriers.tsx` (nhãn ô tích, một dòng); test `WebCarriers.test.tsx` tìm ô tích theo tên (3 chỗ). e2e không dùng câu này (đã grep `console/e2e`).
- Câu sqlc, bảng, pha migration: không.
- Test sẽ chạy: vitest `src/screens/web-carriers`, `tsc --noEmit`, eslint thư mục đổi, check-ui route `/website/hang-tren-web` (chủ shop: sửa nhỏ chỉ chạy test bị ảnh hưởng).

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: không áp dụng (chỉ đổi chữ).
- Dùng lại / viết mới vì: giữ nguyên thành phần, class `check` có sẵn.

## Soát thiết kế

Không áp dụng: chỉ đổi câu chữ một nhãn; không chạm database, tiền, quyền, hàng đợi, đồng thời.

## Giao diện

- Loại: N (chỉ đổi câu chữ, chủ shop chọn câu qua phiên điều phối 05/12; không đổi bố cục, hành vi).
- Việc chính: Nhân viên vào màn này để chọn hãng khách thấy, hãng chọn sẵn và phí dự phòng; thấy ngay: trạng thái "Website đã dùng được báo phí", danh sách hãng, ô phí dự phòng.
- Bớt: không áp dụng (câu do chủ shop chốt nguyên văn, không rút gọn).
- Ảnh trước/sau: trước `scratchpad/ui677/truoc/` (1512, 390, 360 × thuong, kho); sau `scratchpad/ui677/sau/` và cả trang `sau-full/` (khối phí dự phòng ở cuối trang): 1512 nhãn 2 dòng, 390/360 nhãn 3 dòng, không tràn.
- check-ui: TỔNG 6 lượt, 0 lỗi (trước) → TỔNG 6 lượt, 0 lỗi (sau); route `/website/hang-tren-web`, bề ngang 1512, 390, 360, hồ sơ thuong, kho.
- design-critic: Đạt, có lỗi nhỏ (lượt 1; 0 Nặng, 0 Vừa, 2 Nhẹ): câu khớp nguyên văn, dòng hai thẳng mép chữ, không tràn ở 360. Nhẹ 1: ô tích căn giữa khối nhãn nhiều dòng, không ngang dòng đầu (class dùng chung `.check` ở `styles.css`, mọi màn) — ghi Việc phát hiện thêm. Nhẹ 2: ở 360 dòng cuối chỉ còn "CRM" — câu chủ shop chốt, không đổi.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Nhãn ô tích đúng câu mới; bật/tắt phí dự phòng, lưu như cũ | `WebCarriers.test.tsx` "hãng chọn sẵn, phí dự phòng (nút Lưu riêng)" (tìm ô tích theo tên mới, 3 chỗ) | `cd console && npx vitest run src/screens/web-carriers` | `Test Files 3 passed (3)`, `Tests 37 passed (37)` |
| Kiểu, lint | — | `npx tsc --noEmit`; `npx eslint src/screens/web-carriers/` | không lỗi |
| Không vỡ ở 1512, 390, 360 | check-ui | `CRM_QA_PORT=4293 npm run check-ui -- --route /website/hang-tren-web --widths 1512,390,360 --profiles thuong,kho` | `TỔNG: 6 lượt (route × bề ngang × hồ sơ), 0 lượt có lỗi, 0 lỗi` |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

- `.check` (`console/src/styles.css`, dùng ở mọi màn) căn ô tích vào giữa nhãn nhiều dòng; nên căn theo dòng đầu (`align-items: flex-start` + đẩy ô theo bước nhỏ nhất). Đổi chung mọi màn nên làm task riêng, soát check-ui nhiều route.
- Ô phí dự phòng hẹp: ở 390/360 số 7 chữ số bị cắt ("1.800.00…"); DESIGN.md không cho cắt tiền (có từ trước, design-critic ghi ngoài phạm vi).
- Gợi ý dưới ô phí nói lại "0–500.000" đã có cạnh ô (có từ trước).

## Reviewer

Kết luận: ĐẠT (lượt 1, 05/12/2026). Không phát hiện ảnh hưởng tính đúng.

- Đã đối chiếu: câu mới đúng nguyên văn; đổi đúng 3 chỗ test (tìm ô tích theo tên đầy đủ); không còn câu cũ trong `console/src`, không có trong e2e.
- Ghi chú không chặn: mockup cũ `docs/mockups/m5/web-carriers.html` còn câu cũ; câu gợi ý dưới ô phí ("Mặc định tắt: …") chưa nói trường hợp mất kết nối CRM — nếu chủ shop muốn thì task riêng.
