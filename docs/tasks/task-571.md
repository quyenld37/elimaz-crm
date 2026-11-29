# Task 571 — M3 Giao hàng sang ui/

Kế hoạch: rà UI/UX 29/11 bản 2, dòng M3 (không có trong tệp PLAN) + N3 ("HVC hủy đơn", đối chiếu Nhanh câu 9) + HV20. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài: chỉ THÊM `fulfillment.CarrierCancelledFilter`, `CarrierCancelledShipment`, `(*Service).ListCarrierCancelled`; không đổi ký hiệu cũ (0 chỗ tham chiếu cần sửa).
- Gói phụ thuộc ngược: `internal/modules/fulfillment` ← `internal/httpapi`, `cmd/crm`; chỉ `internal/httpapi` gọi hàm mới.
- OpenAPI: THÊM `listCarrierCancelledShipments` (GET /api/v1/shipments/carrier-cancelled, `fulfillment.read`) + schema `CarrierCancelledShipment(Page)`; không sửa operation cũ (oasdiff: chỉ thêm). `tests/arch/m3contract_test.go` thêm một dòng hợp đồng.
- Màn hình: `console/src/screens/ops-lists/*` (Cần gọi lại, Đơn kẹt, Cần xem, Giữ hàng quá hạn + trang mới "HVC hủy đơn"), `console/src/screens/shipping/*` (7 tệp trong eslint-legacy-ui.json) chuyển sang `src/ui`; gỡ 11 tệp khỏi `console/eslint-legacy-ui.json`. `screens/inbox/InboxPage.tsx` đổi nhẹ: dùng `useNow` mới ở `src/app/useNow.ts` (gom bản trùng với CallbacksPage). Chi tiết đơn (`don/OrderDetail`) dùng ShippingPanel nên bị ảnh hưởng gián tiếp (chỉ đổi nút).
- Câu sqlc, bảng, pha migration: một câu mới `ListCarrierCancelledShipments` trong `queries/fulfillment/lists.sql`; không migration (dùng cột `cancel_kind`, `last_status_at` có sẵn; cần kiểm index: danh sách theo seller, status='cancelled' nhỏ, phân trang theo (last_status_at,id)).
- Test sẽ chạy: `-run` TestListCarrierCancelled* (fulfillment), TestCarrierCancelledAPI (httpapi), vitest của ops-lists, shipping, don, tests/arch (ci-task), eslint, tsc.

## Tái dùng

- Đã kiểm `docs/danh-muc-dung-chung.md` và `src/ui/index.ts`: PageHeader, Tabs, DataTable, Drawer, FormDialog, Button, StatusChip, Notice, PageState, Select, Segmented, Checkbox đủ cho màn; con trỏ `lists.Cursor`, `parseListCursor`, `pageLimit`, `listScope` đủ cho đường đọc mới.
- Dùng lại hết; viết mới chỉ: câu SQL, hàm ListCarrierCancelled (cùng khuôn ListStuck, khác điều kiện lọc và chiều sắp: mới nhất trước nên không gộp), trang HVC hủy đơn, khung gọi bên phải của Cần gọi lại.

## Soát thiết kế

- 5.x (kiến trúc): đường đọc mới đi qua `inventoryRead` + `listScope` như ListStuck (phạm vi người bán và kho); câu SQL tĩnh trong queries/; không import chéo module; không gọi ngoài. Không đổi tiền, không đổi quyền (dùng `fulfillment.read`).
- 6.x (đồng thời): chỉ đọc, không khóa, không ghi; con trỏ (last_status_at, id) ổn định, cùng khuôn ListStuck; ORDER BY có id làm chốt.
- Quyền/tenant: RLS qua tenancy.WithTenant của inventoryRead; seller_id bắt buộc (ADR-29); kho ngoài phạm vi → rỗng.
- Console: chỉ vẽ hành vi máy chủ làm (không vẽ "Lịch sử gọi": API không trả; không vẽ nút "Gọi" gọi API nhận việc tự động khi bấm Gọi? có: nhận việc dùng assignCallbackTask sẵn); trạng thái tải/lỗi/403 riêng, không vẽ như rỗng; còn nextCursor chưa coi là hết.

Index: câu mới lọc `status='cancelled' AND cancel_kind='carrier_cancelled'` theo seller; vận đơn đã hủy bởi hãng ít (hàng chục/tháng) nên chưa thêm index (ghi ở Việc phát hiện thêm).

## Quyết định thay chủ shop

- QĐ-571-a (HVC hủy đơn): "hãng hủy" ĐÃ lưu được (cột `cancel_kind='carrier_cancelled'` do `SetShipmentStatus` ghi khi hãng báo hủy mà shop chưa yêu cầu). Chọn thêm đường đọc riêng `GET /api/v1/shipments/carrier-cancelled` (quyền `fulfillment.read`, phạm vi kho như Đơn kẹt) và thẻ thứ tư "HVC hủy đơn" cạnh Đơn kẹt. Không đếm số trên thẻ (hợp đồng đếm hiện có không có số này; thêm số = sửa `ReviewCounts`, để sau). Phương án khác: lọc vận đơn bị hủy ở phía trình duyệt (sai: không phân trang được).
- QĐ-571-b (khung gọi HV20 không có "Lịch sử"): hợp đồng không có lịch sử cuộc gọi; theo luật "chỉ vẽ hành vi máy chủ thật sự làm" khung không vẽ phần Lịch sử của mockup. Thêm sau khi có API (Việc phát hiện thêm).
- QĐ-571-c (bảng thay danh sách ảo): Cần gọi lại bỏ danh sách ảo (virtualizer), dùng DataTable có "Tải thêm" như mọi màn khác (mockup bộ component). Đổi: không còn cuộn tải tự động. Bù: giữ nguyên cỡ trang 50 và con trỏ, "còn nữa" hiện rõ; phương án khác: giữ ảo (trái luật chỉ dùng `ui/`).
- QĐ-571-d (nhận việc khi Gọi): bấm "Hiện số để gọi" ở việc chưa ai nhận thì tự gọi `assignCallbackTask` cho mình (theo HV20 "nhận việc tự động khi bấm Gọi"); lỗi nhận (người khác nhanh hơn) hiện cảnh báo vàng nhưng vẫn cho gọi.
- QĐ-571-e (nút `Gọi`): `Button` thêm prop `href` (liên kết ngoài như `tel:`) kèm test, thay vì dựng `<a class="btn">` tay.
- QĐ-571-f (thiếu thành phần): ô "Gọi lại lúc" cần ngày + giờ, `ui/` chưa có DateTimeField nên giữ `<input type="datetime-local">` như cũ (ghi Việc phát hiện thêm). Hộp thoại cũ dùng `Dialog` của `staff/staffData` (CancelDialog, ManualStatusDialog, các hộp tiền) giữ nguyên: không nằm trong danh sách legacy, ngoài phạm vi; nhưng `dialogParts.tsx` đã dùng `Button` của ui.
- QĐ-571-g (phạm vi): "Vượt cân", khiếu nại, bàn giao không làm (chủ shop 29/11). Tên nhóm menu "Vận chuyển" → "Giao hàng" và menu con mở xuống là HV7–HV11 của task khung K1, không làm ở đây (chip/crumb giữ "Vận chuyển").
- QĐ-571-h (e2e): `carriers.spec.ts` thuộc màn Hãng (`screens/carriers`, không nằm trong task này); `van-chuyen*.spec.ts` chỉ dùng role/tên nút, nút giữ nguyên chữ nên không phải sửa. Không chạy Playwright.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Danh sách HVC hủy đơn: chỉ cancel_kind carrier_cancelled, mới nhất trước, phân trang, phạm vi kho/người bán, con trỏ hỏng | `TestListCarrierCancelled` (fulfillment) | `go test -race -count=1 -run '^TestListCarrierCancelled$' ./internal/modules/fulfillment/` | `ok elimaz.com.vn/crm/internal/modules/fulfillment 5.471s` |
| API: 200 đủ trường, kho w2 rỗng, con trỏ hỏng 400 | `TestCarrierCancelledAPI`, `TestShipmentListsAPI` | `go test -race -count=1 -run '^TestCarrierCancelledAPI$|^TestShipmentListsAPI$' ./internal/httpapi/` | `ok elimaz.com.vn/crm/internal/httpapi 2.664s` |
| Hợp đồng quyền/đường của operation mới | `TestM3Contract_Operations` (dòng mới ở `m3Later`, không tính vào 52 của kế hoạch) | ci-task | CI-TASK XANH (github, run 46262690623: static, test 1–6 success) |
| Cổng tĩnh (lint, jscpd, arch) sau khi tách `scopedListRead`, `useNow`, `useClaimCallback`, `NoteField`, hàm phụ của test | cổng tĩnh của ci-task | ci-task | CI-TASK XANH, static success |
| 'Chưa ai nhận' khi trang đầu đều có người nhận mà còn con trỏ: tự lấy trang kế, không báo rỗng (reviewer vòng 1) | `CallbacksPage.test.tsx` ca cuối | `npx vitest run src/screens/ops-lists` | 34/34 pass |
| Cần gọi lại: quá hạn đứng đầu, tên dài, tải thêm theo con trỏ, khung gọi (Hiện số, tel:, tự nhận), kết quả, Lưu và sang đơn tiếp, 409, địa chỉ mới, Nhận việc, Giao cho…, 403/rỗng, bộ lọc, số trên thẻ | `CallbacksPage.test.tsx` (15 ca) | `cd console && npx vitest run src/screens/ops-lists` | 34/34 pass (cả thư mục) |
| Đơn kẹt, Cần xem, Giữ hàng quá hạn, HVC hủy đơn (hàng, rỗng, 403, tải thêm), số đếm menu, route 5 đường | `OtherLists.test.tsx`, `route.test.tsx` | như trên | pass |
| Nút giao hàng trên chi tiết đơn đổi sang `Button`, hành vi giữ nguyên | `ShipmentCard.test.tsx`, `ShippingPanel.test.tsx`, `shipmentRules.test.ts` | `npx vitest run src/screens/shipping src/screens/don src/screens/returns src/screens/payments src/app src/ui` | 538/538 pass |
| `Button href` | `Button.test.tsx` | `npx vitest run src/ui/Button.test.tsx` | pass |
| Gỡ 11 tệp khỏi `eslint-legacy-ui.json`, lint sạch | eslint | `npx eslint src/screens/ops-lists src/screens/shipping src/ui` + `npx tsc --noEmit` | 0 lỗi |

## E2E viết sẵn, chưa chạy

Không viết ca Playwright mới (chủ shop 28/11: không Playwright; màn kiểm bằng vitest). Spec cũ `console/e2e/van-chuyen.spec.ts`, `van-chuyen-sau-gui.spec.ts` dùng role/tên nút nên không đổi; `carriers.spec.ts` không thuộc task này.

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

Task không có trong tệp PLAN; làm theo bảng rà UI 29/11 (dòng M3) + N3 + HV20 như chủ shop giao. Có thêm backend (một đường đọc) vì danh sách HVC hủy đơn cần.

## Việc phát hiện thêm

- Cần `DateTimeField` trong `ui/` (ô "Gọi lại lúc" còn `datetime-local` thô).
- Khung gọi chưa có "Lịch sử cuộc gọi": cần API đọc lịch sử việc gọi lại.
- Thẻ "HVC hủy đơn" chưa có số đếm: thêm vào `ReviewCounts` nếu chủ shop muốn.
- Index cho `ListCarrierCancelledShipments` nếu số vận đơn hãng hủy lớn (hiện ít).
- Menu "Giao hàng" (đổi tên, mục con) là HV7–HV11 của task K1.
- Các hộp thoại tiền/hủy dùng `Dialog` của `staff/staffData`: chuyển sang `FormDialog` ở task riêng.

## Reviewer

Kết luận: ĐẠT (vòng 2). Vòng 1 CẦN SỬA một lỗi: bộ lọc 'Chưa ai nhận' làm bảng rỗng dù còn con trỏ → đã sửa bằng effect tự lấy trang kế (CallbacksPage.tsx) và thêm ca test; vòng 2 kiểm lại: không vòng lặp vô hạn (dừng khi hết trang hoặc lỗi), phần còn lại đúng. Ghi chú không bắt buộc: class cũ `ops-tab`, `cb-row` trong ops.css chưa dùng (dọn ở task khác); bảng có thể nháy trạng thái rỗng một khung hình giữa hai lần tải.

## Gộp vào main

- Xung đột: `console/eslint-legacy-ui.json` (main đã bỏ 5 tệp `ma-giam-gia/*` do Task 573, nhánh bỏ 4 tệp `ops-lists/*` và 7 tệp `shipping/*`) → giữ cả hai phần bỏ, JSON hợp lệ; mã sinh `internal/httpapi/gen/oas_{operations,router,schemas}_gen.go`, `console/src/api/{index,sdk.gen}.ts` → không sửa tay, chạy `make gen` từ `openapi/openapi.yaml` (tự gộp được: thêm `listCarrierCancelledShipments` bên cạnh các operation của main). Các tệp còn lại tự gộp.
- `tests/arch/testdata/*pending*.txt`: không tệp nào ghi `listCarrierCancelledShipments`; operation nằm trong `m3Later()` của `m3contract_test.go`.
- Máy: `go build ./...` qua; `go vet ./internal/httpapi/... ./internal/modules/fulfillment/... ./tests/arch/... ./cmd/crm/...` qua; `npx tsc --noEmit` (console) qua.
- Từ xa: `CRM_CI_POOL_SLOTS=vps=0 CRM_CI_LABEL=integrate-main-571 scripts/ci/merge-test.sh 46f0c11f HEAD <gói: cmd/crm, internal/httpapi, internal/modules/fulfillment, tests/arch> <race: internal/httpapi, internal/modules/fulfillment>` → `REMOTE-TEST XANH https://github.com/quyenld37/elimaz-crm/actions/runs/46266609474`, `MERGE-TEST XANH (github)`, 39 phút máy. Không có test chập chờn.
- Reviewer (phần stage của commit gộp): **ĐẠT**, không có phát hiện phải sửa. Đã đối chiếu 413 operation ở openapi.yaml, routes_gen.go, sdk.gen.ts, index.ts; 11 tệp bỏ khỏi danh sách legacy không còn `<dialog>`/`<table>`/lớp `btn`; không mất phần main nào (`sqlusage_test.go` giữ bản main).
