# Task 580 — Tự gửi hãng A: cài đặt tự gửi

Kế hoạch: `../../docs/superpowers/plans/2026-11-29-crm-tu-gui-hang-de-xuat.md` (mục 1–3, 9 "Task A", "Đã chốt theo /goal"; mở rộng M3, không có trong tệp PLAN). Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: không đổi ký hiệu cũ. Thêm mới trong `fulfillment` (tệp `auto_dispatch_settings.go` (gồm nhật ký), `auto_dispatch_rules.go`): `AutoDispatchSettings`, `RuleSetting`, `RuleDef`, `RuleCatalog`, `DefaultAutoDispatchSettings`, `LoadAutoDispatch`, `SaveAutoDispatch`, `ListAutoDispatchChanges`, `DiffAutoDispatch`. Thêm quyền ở `identity.Permissions` (+ nhãn `permissionLabels`, `docs/quyen.md`). findReferences của `Permissions`/`permissionLabels` không đổi chữ ký (chỉ thêm phần tử).
- Gói phụ thuộc ngược (`go list`): `fulfillment` ← `httpapi`, `cmd/crm` (không đổi API cũ); `identity` ← mọi module (chỉ thêm 2 quyền).
- Operation OpenAPI: thêm 3 operation mới: `getAutoDispatchSettings`, `updateAutoDispatchSettings`, `listAutoDispatchChanges` (đường `/api/v1/fulfillment-auto-dispatch/...`); không đổi operation cũ (oasdiff chỉ thêm).
- Chỗ dùng trên màn hình: màn mới "Tự gửi hãng" (`/settings/auto-dispatch`, nhóm Vận chuyển, sau "Cài đặt vận chuyển") ở `console/src/screens/auto-dispatch/`; không đổi màn cũ.
- Câu sqlc, bảng, pha migration: migration mới `0546_fulfillment_auto_dispatch_changes.sql` (pha mở rộng: CREATE TABLE + RLS + GRANT SELECT, INSERT; sổ chỉ ghi thêm). Câu sqlc mới `queries/fulfillment/auto_dispatch.sql` (2 câu). Cài đặt lưu ở `platform.settings` khóa `fulfillment_auto_dispatch` (không bảng mới).
- Test sẽ chạy: `-run` các test mới ở `fulfillment` (settings), `httpapi` (route), `identity` (permissions_test), vitest màn hình; ci-task chạy cả gói bị ảnh hưởng.

## Tái dùng

- Đã kiểm trong `docs/danh-muc-dung-chung.md` và tìm theo tên: `platform/settings` (Get/Put có version, gộp mặc định theo khóa), mẫu `fulfillment/settings.go` (Validate, SettingOutOfRangeError, Save + audit ở handler), `refusableWrite`, `h.audit`, `identity.Can`, `console/src/ui` (Button, Notice, PageState, ActionMenu), mẫu màn `carriers/FulfillmentSettingsPage`.
- Dùng lại: toàn bộ các mảnh trên (lỗi `ErrSettingOutOfRange`, `ErrVersionConflict` có sẵn ánh xạ HTTP 422/409 nên không thêm mã lỗi). Viết mới: kiểu `AutoDispatchSettings` + danh mục luật (khác kiểu `Settings` cũ về chủ đề và vòng đời: cài đặt cũ là ngưỡng theo dõi, cái này là công tắc tự động hóa; tách khóa để đổi/tắt độc lập); bảng nhật ký đổi vì `audit_logs` không trả giá trị cũ/mới ra API (`listAuditLogs` chỉ trả tên trường).

## Soát thiết kế

5.x (khớp kiến trúc): logic cài đặt nằm trong module `fulfillment` (sở hữu), handler mỏng ở `httpapi`; module không nhập `net/http`; không gọi Nhanh; SQL tĩnh qua sqlc; không gói `util`. Tiền là `int64` đồng (ngưỡng COD, lệch phí). Không dữ liệu cá nhân trong cài đặt hay nhật ký (tên thẻ, số). Quyền mới theo luật Task 315: chính sách toàn shop → `ScopeShop`.
6.x (đồng thời): PUT ghi bằng `settings.Put` theo `version` (lệch → 409), bảng nhật ký ghi trong cùng tx của PUT nên hoặc cả hai hoặc không; hai PUT cùng version: một thắng, một 409, nhật ký không có dòng của bên thua (test). Khóa: `platform.settings` rồi `auto_dispatch_changes` (chỉ INSERT, không khóa dòng). Hàm trong `WriteTx` có thể chạy lại: gán lại biến kết quả mỗi lần. Khóa chống trùng của PUT: có (`IdempotencyKey`). Mặc định TẮT: `enabled=false`, `shadow=true`; chuyển sang chạy thật cần quyền riêng chỉ Chủ.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Mặc định TẮT, bóng, 45 phút, ngưỡng đề xuất | `TestAutoDispatchDefaults` | `go test -race -count=1 -run '^(TestAutoDispatch\|TestRuleCatalog\|TestDiffAutoDispatch)' ./internal/modules/fulfillment/` | ok |
| Danh mục luật đủ, khoảng hợp lệ | `TestRuleCatalog` | như trên | ok |
| Kiểm khoảng/biên (25 ca) | `TestAutoDispatchValidate` | như trên | ok |
| Diff trường đổi | `TestDiffAutoDispatch` | như trên | ok |
| Lưu/đọc/nhật ký/409/tenant khác/lưu y nguyên | `TestAutoDispatchSaveLoadLog` | như trên | ok |
| 4 lần lưu song song cùng version: 1 thắng, 1 dòng nhật ký | `TestAutoDispatchConcurrentSave` | như trên | ok |
| Dữ liệu bản cũ thiếu luật được bù | `TestAutoDispatchLoadFillsMissing` | như trên | ok |
| API: 403 Kho, 409, 422, go-live chỉ Chủ, nhật ký + phân trang + audit | `TestAutoDispatchSettingsAPI` | `go test -race -count=1 -run '^TestAutoDispatchSettingsAPI$' ./internal/httpapi/` | ok |
| Quyền mới đúng phạm vi, Quản lý không có go_live | `permissions_test`, `roles_test` | `go test -count=1 ./internal/modules/identity/ -run 'Permission\|Role'` | ok |
| Màn: mặc định, thân PUT, ngoài khoảng, khung giờ, khóa go_live, 409, nhật ký | `AutoDispatchPage.test.tsx` (7 ca) | `cd console && npx vitest run src/screens/auto-dispatch src/app` | 99 passed |
| ci-task (cổng tĩnh + test 6 phần, race các gói fulfillment/httpapi/identity) | | ci-task.sh một lần | CI-TASK XANH, run 46244063178 trên github, 44 phút máy |
| tsc, eslint | | `npx tsc --noEmit; npx eslint src/screens/auto-dispatch` | sạch |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

Task thuộc đề xuất tự gửi hãng (mở rộng M3), không có trong tệp PLAN; Playwright: không có (chủ shop 28/11).

## Quyết định thay chủ shop

- **QĐ-580-1 Cài đặt tách khóa riêng** `fulfillment_auto_dispatch` (không nhét vào `fulfillment`): đổi, tắt độc lập, kiểu cũ không bị ảnh hưởng. Phương án khác: thêm trường vào `Settings` cũ (rủi ro làm hỏng Validate/audit của M3).
- **QĐ-580-2 Mặc định TẮT và chạy bóng** (`enabled=false`, `shadow=true`): bật công tắc lần đầu chỉ ghi quyết định. Đúng ràng buộc "chạy thử bóng chỉ bật khi lên server thử".
- **QĐ-580-3 Quyền**: `fulfillment.auto_dispatch.manage` (ScopeShop, Chủ + Quản lý) cho đọc/sửa/nhật ký; thêm `fulfillment.auto_dispatch.go_live` (ScopeShop, chỉ Chủ) cho việc chuyển sang gửi thật, vì đề xuất ghi "bật thật cần chủ shop OK sau chạy thử bóng". Quản lý vẫn tắt, sửa ngưỡng, bật chạy bóng. Phương án khác: một quyền cho cả hai (bỏ chốt an toàn).
- **QĐ-580-4 Chỉ Viettel Post, chỉ kênh Website** cứng ở mã (`autoDispatchCarriers/Channels`): khóa lạ → 422 (ràng buộc giao). Thêm hãng/kênh = đổi mã kèm test.
- **QĐ-580-5 Thẻ chặn/ưu tiên lưu theo TÊN thẻ** (so không phân biệt hoa thường), không theo mã thẻ: `fulfillment` không đọc bảng khách; đổi tên thẻ làm luật không khớp (ghi cho Task 581 xử lý khi chấm: thẻ không tồn tại coi như không khách nào có). Phương án khác: lưu mã thẻ (cần API danh sách thẻ + màn chọn).
- **QĐ-580-6 Nhật ký đổi cài đặt = bảng riêng** `fulfillment.auto_dispatch_changes` (migration 0546, sổ chỉ ghi thêm, trong cùng tx) vì `audit_logs` không trả giá trị cũ/mới qua API. Vẫn ghi audit `fulfillment.auto_dispatch.update` (tên trường đổi). Lưu y nguyên không ghi gì, không đổi version.
- **QĐ-580-7 Danh mục luật ở Go** (`RuleCatalog`, 27 luật; D9, D10, A5 là điều kiện LOẠI nên không phải luật, A7 chưa có dữ liệu): API trả danh mục để màn tự vẽ; Task 581 đọc cùng danh mục. Bật/tắt từng luật cho phép cả luật "Chặn" (đề xuất 2.4); thiếu dữ liệu → chặn do 581 xử lý, không phải cài đặt.
- **QĐ-580-8 Giờ chốt**: `cutoffMinute` null = tắt lô cuối (mặc định), trong khung giờ làm khi bật.
- **QĐ-580-9 Mockup**: luật console 1 đòi mockup; chủ shop vắng, task giao "mockup theo hệ hiện có": màn dựng bằng `console/src/ui` và lớp của màn Cài đặt vận chuyển (carriers), không màu/kiểu chữ mới. Chờ chủ shop/điều phối xem màn khi lên server thử.
- Không thêm mã lỗi mới: dùng `setting_out_of_range` (422, không kèm tên trường trên HTTP, màn kiểm khoảng phía trình duyệt trước), `version_conflict` (409), `forbidden` (403).

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (reviewer, 29/11). Không có phát hiện ảnh hưởng tính đúng. Đã kiểm: khoảng và biên, CAS version + nhật ký cùng tx, go_live chỉ Chủ (kể cả trạng thái đã lưu shadow=false/enabled=false), mặc định TẮT, hãng/kênh cứng, migration 0546 (RLS, chỉ thêm), tenant khác. Ghi chú nhỏ đã sửa: tên tệp trong mục Ảnh hưởng.

## Reviewer (đổi số migration 0545 → 0546, 29/11)
Kết luận: ĐẠT. Số 0546 trống ở main và nhánh task-*; nội dung migration không đổi; remote ci-task run 46248090109 xanh (static + 6 phần test). Lưu ý: task-581 giữ bản sao cùng tên 0546 (cùng nội dung).
