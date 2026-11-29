# Task 573 — M5 Khách + Khuyến mãi sang ui/

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

Nguồn: bảng đề xuất rà UI 29/11 (dòng M5 + HV19 + "Đối chiếu Nhanh"), mockup `docs/mockups/ux-2911/{man-chinh,bo-component}.html`.
Phạm vi: (A) backend HV19 — 4 nhóm khách theo Nhanh + ngưỡng sửa được; (B) màn Khách dùng nhóm mới, Xóa/Đã xóa/Khôi phục (Task 570), ngưỡng trong
hộp thoại; (C) chuyển Khách, Mã giảm giá, Flash sale, Chiến dịch giảm giá (web-campaigns) sang `src/ui` rồi gỡ khỏi `eslint-legacy-ui.json`.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): `customer.SegmentRegular/FirstPurchase` (xóa), `SegmentThresholds`,
  `DefaultSegmentThresholds`, `SegmentCounts` (đổi trường), `CountSegments`, `ListFilter` (thêm `Thresholds`); chỗ dùng: `handlers_counts.go`,
  `handlers_customer_search.go`, `search.go`, test của gói customer và httpapi. Thêm: `LoadSegmentSettings`, `SaveSegmentSettings`, `ErrSettingOutOfRange`.
- Gói phụ thuộc ngược (go list): `internal/httpapi`, `cmd/crm` (qua httpapi); gói customer không bị module khác nhập các ký hiệu trên.
- Operation OpenAPI: sửa `listCustomers` (enum segment), `countCustomers` (CustomerCounts đổi trường: bỏ regular/firstPurchase, thêm common, frequent, bigSpender);
  thêm `getCustomerSegmentSettings` (customer.read), `updateCustomerSegmentSettings` (order.settings.manage, khóa chống trùng, version). oasdiff: đổi
  phá hợp đồng có chủ đích (Task 576 mới gộp 29/11, chưa có người dùng ngoài console).
- Chỗ dùng trên màn hình: `screens/khach/*` (CustomerList lọc nhóm, đếm), 4 thư mục màn chuyển sang ui/, `eslint-legacy-ui.json` (xóa 21 dòng).
- Câu sqlc, bảng, pha migration: sửa `queries/customer/segments.sql`, `search.sql` (ListRoots); lưu ngưỡng ở `platform.settings` khóa
  `customer_segments` (như `fulfillment`) → KHÔNG migration. CountSegments, CountTaggedRoots thêm lọc khách đã xóa mềm (deleted_at IS NULL).
- Test sẽ chạy: `-run` của `TestCustomerSegments*` (customer), `TestCustomerCounts*`/settings (httpapi), vitest màn Khách + 3 thư mục; ci-task một lần.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` (settings.Get/Put), mẫu `fulfillment/settings.go` +
  `handlers_fulfillment_settings.go` (cài đặt theo khóa, version, audit); `src/ui` (Button, DataTable, FormDialog, confirmDelete, StatusChip, Progress…).
- Dùng lại / viết mới vì: dùng lại `platform/settings` và mẫu cài đặt vận chuyển, không làm bảng mới. Viết mới `segment_settings.go` (cùng mục đích
  nhưng khác module, đúng luật "logic module ở lại module").

## Soát thiết kế

5.1 Ngưỡng nhóm khách thuộc customer (khóa `customer_segments` trong platform.settings, bảng chung của nền tảng). 5.2–5.3 không ghi/đọc bảng module khác
(đơn đọc qua orders_v như cũ). 5.4–5.6 không áp dụng: một transaction, không gọi ngoài. 5.7 settings có RLS sẵn. 5.8 module không nhập net/http. 5.9 PUT có
`IdempotencyKey` và `x-permission`. 5.10–5.12 không áp dụng / theo mẫu fulfillment.
6.1 PUT kiểm `version` (0 = chưa lưu), sai → 409 version_conflict. 6.2 khóa chống trùng của middleware. 6.3–6.9 không áp dụng: một dòng settings (ADR-46
nhóm 12c: một mình). 6.10 ngưỡng "Mua nhiều" là `int64` đồng. 6.11 không áp dụng (không quy luật tiền/tồn). 6.12 audit chỉ ghi số ngưỡng, không dữ liệu
cá nhân. 6.13 đọc cần customer.read, sửa cần order.settings.manage (chủ, quản lý); kiểm ở API.

## Quyết định thay chủ shop

- QĐ-573-1 (định nghĩa 4 nhóm Nhanh): một khách một nhóm, ưu tiên: chưa có đơn → Tiềm năng; đơn gần nhất trước `lapsedDays` (90) ngày → Lâu không mua;
  đã chi ≥ `bigSpendMin` (5.000.000 đ) → Mua nhiều; giao thành công ≥ `frequentMinDelivered` (3) → Mua thường xuyên; còn lại → Phổ thông. Vì sao: Nhanh
  xếp mỗi khách một nhóm; số đếm cộng đúng tổng. Khác: nhóm chồng nhau (dễ giải thích hơn nhưng Phổ thông không có nghĩa). "Hay hoàn" vẫn là nhãn
  quy tắc có sẵn (lọc theo nhãn), "Mua lần đầu 30 ngày" bỏ (đã thay bằng 4 nhóm theo chủ shop 29/11).
- QĐ-573-2 (ngưỡng "Mua nhiều" 5.000.000 đ): spec Nhanh không cho số; chọn mức vừa phải, chủ shop sửa được ở hộp "Ngưỡng nhóm khách".
- QĐ-573-3 (chỗ sửa ngưỡng): nút "Ngưỡng nhóm" ở màn Khách (chỉ hiện với người có quyền sửa); trang Cài đặt gom chung là việc M7. Quyền sửa dùng
  `order.settings.manage` (chủ, quản lý) thay vì tạo quyền mới (không động seed quyền).
- QĐ-573-4 (oasdiff): thêm `listCustomers`, `countCustomers` vào `openapi/breaking-approved.yaml` (bỏ nhóm cũ là đổi phá có chủ đích; Task 576 vừa gộp, chưa có người dùng ngoài console). Khác: giữ nhóm cũ song song (hai bộ nhóm chồng nhau, sai ý chủ shop).
- QĐ-573-3b: tạo mã lỗi mới không cần: dùng `setting_out_of_range` (422) và `version_conflict` (409) có sẵn.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| 4 nhóm Nhanh, một khách một nhóm, biên ngưỡng | TestCustomerSegments, TestCustomerSegmentsCustomThresholds (customer) | `go test -race -count=1 -run '^(TestCustomerSegments\|TestCustomerSegmentsCustomThresholds\|TestSegmentSettings)$' ./internal/modules/customer/` | ok 2.483s |
| Đọc/sửa ngưỡng: version, quyền, audit, ngoài khoảng | TestCustomerSegmentSettingsAPI (httpapi) | `go test -race -count=1 -run '^TestCustomerSegmentSettingsAPI$' ./internal/httpapi/` | ok 2.315s |
| Màn Khách, Mã giảm giá, Flash, Chiến dịch dùng ui/ | vitest 4 thư mục + errors.test.ts | `cd console && npx vitest run src/screens/khach src/screens/ma-giam-gia src/screens/flash-sales src/screens/web-campaigns src/app/errors.test.ts` | 21 tệp, 273 test qua |
| Cổng tĩnh + test gói đổi và phụ thuộc, chạy ở bể | ci-task (chạy từ xa) | lệnh ci-task của task | CI-TASK XANH, github run 46260415735 |
| Biên dịch | tsc, go build, go vet | `npx tsc --noEmit`; `go build ./... && go vet ./internal/httpapi/ ./internal/modules/customer/` | không lỗi |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

Không có kế hoạch riêng (task M5 rà UI 29/11); xem Quyết định thay chủ shop. Không chạy E2E/Playwright theo luật chủ shop.

## Việc phát hiện thêm

Trang Cài đặt gom chung chưa có (M7): ngưỡng nhóm tạm sửa ở nút "Ngưỡng nhóm" màn Khách (QĐ-573-3). Ảnh hưởng thực tế có thêm: tách `listRootCustomers`/`customerItems` (giảm độ phức tạp) và mô tả quyền trong `docs/quyen.md`.

## Reviewer

Kết luận: ĐẠT (reviewer, 29/11). Không có phát hiện phải sửa. Reviewer không đọc từng tệp của 4 thư mục màn chuyển sang ui/; dựa vào eslint-legacy-ui đã gỡ 21 dòng, vitest 273 test và ci-task xanh.
