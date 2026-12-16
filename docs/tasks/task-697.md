# Task 697 — Nhãn khách theo quy tắc: cờ hasRule

Yêu cầu: `docs/yeu-cau/2026-12-16-kho-khach-may-chu.md` (ca 9, 10; số 695–697 giữ ở dòng 6 của tệp đó). Loại việc (quy trình mục 3): A.
Phần dở do phiên Task 696 cất (patch); phiên này áp phần máy chủ, bỏ phần console và phần sửa `CLAUDE.md` không thuộc task.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): `customer.Tag` thêm trường `HasRule` (chỉ `ListTags` điền); `customer.ListTags` 3 chỗ gọi (`handlers_customer_tags.go:25`, `tags_test.go:124,131`). `UpdateTag` thôi ép kiểu `Tag(cur)` từ `store.GetTagRow` (khác cấu trúc sau khi `Tag` thêm trường), dùng `tagOf`.
- Gói phụ thuộc ngược (go list): `internal/httpapi` (gói duy nhất ngoài module gọi `customer.ListTags`); `go build ./...` qua.
- Operation OpenAPI bị chạm, oasdiff: schema `CustomerTag` thêm `hasRule` (boolean, không bắt buộc) → `listCustomerTags` trả thêm; các operation khác trả `CustomerTag` không có trường này. Thêm trường tùy chọn ở phản hồi, không phá.
- Chỗ dùng trên màn hình: chưa dùng (màn Khách do phiên giao diện làm lại; ca 10 để phiên đó). `console/src/api/types.gen.ts` sinh lại.
- Câu sqlc, bảng, pha migration: `queries/customer/tags.sql` `ListTags` thêm `EXISTS` trên `customer.customer_tag_rules` (cùng module, ghép `tenant_id`, có RLS); không migration.
- Test sẽ chạy: `internal/httpapi` (`TestCustomerTag*`), `internal/modules/customer` qua `scripts/agent/ci-task.sh`.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: không có hàm chung cho việc này; `tagOf` có sẵn trong module.
- Dùng lại / viết mới vì: dùng lại `ListTags`, `tagOut`, `tagOf`; không viết hàm mới.

## Soát thiết kế

- 5.1 Đúng chủ dữ liệu: `customer_tag_rules` thuộc module customer, câu đọc trong module.
- 5.2, 5.4, 5.5, 5.6, 5.9: không áp dụng: chỉ đọc, không ghi, không gọi ra ngoài.
- 5.3: không áp dụng: không đọc bảng module khác.
- 5.7 Ngữ cảnh shop: `ListTags` chạy trong `tenancy.WithTenant` như cũ; điều kiện `r.tenant_id = t.tenant_id` thêm cùng RLS.
- 5.8: module không nhập `net/http`; handler chỉ chép cờ.
- 5.10, 5.11: không áp dụng: không Valkey, không thư viện mới.
- 5.12: theo mẫu đường đọc (Task 7).
- 6.1–6.13: không áp dụng: một câu đọc trong transaction chỉ đọc, không khóa, không việc nền; quy tắc bật/tắt giữa lúc đọc thì lần đọc sau thấy.

## Giao diện

Chỉ khi task chạm `console/src` (ngoài test, mã sinh); không chạm thì ghi "không áp dụng". Quy trình:
`docs/quy-trinh-giao-dien.md`, skill `impeccable`.

không áp dụng: chỉ mã sinh `console/src/api/types.gen.ts`; màn Khách (ca 10) để phiên làm lại giao diện (chủ shop 17/12).

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Ca 9: VIP có quy tắc bật → `hasRule: true`; "Hay hỏi size" không quy tắc, nhãn quy tắc tắt → `false` | `TestCustomerTagListHasRule` (`internal/httpapi/handlers_customer_tagrules_test.go`) | `CRM_BASE_BRANCH=main scripts/agent/ci-task.sh` (từ xa, run 49856804747) | `REMOTE-TEST XANH`, `CI-TASK XANH (từ xa trên github…)`; race `internal/httpapi`, `internal/modules/customer`; 62 phút máy github |
| Build sau khi `Tag` thêm trường (`UpdateTag` dùng `tagOf`) | các test `internal/modules/customer` có sẵn | như trên | xanh |
| Ca 10 (màn) | chưa làm: để phiên làm lại giao diện | — | — |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

- Ca 10 (màn Khách: tab nhóm theo nhãn có quy tắc, nút "Cài đặt nhóm"): bản dở có trong patch `khach-kho-t697-wip.patch` của phiên Task 696 (CustomerList.tsx, test, khach.css), để phiên làm lại giao diện.

## Reviewer

Kết luận: ĐẠT (agent `reviewer`, Sonnet, 1 lượt, 17/12). Không có phát hiện phải sửa: `EXISTS` không NULL, khóa chính `(tenant_id, tag_id)` nên mỗi nhãn một quy tắc, RLS đúng; `tagOf` trong `UpdateTag` đúng; `hasRule` tùy chọn không phá hợp đồng; test đủ 3 ca. Ghi chú: điền bảng bằng chứng (đã điền).
