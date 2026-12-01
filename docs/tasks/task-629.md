# Task 629 — SPX mặc định hãng tới lấy + hỏa tốc

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: thêm trường `fulfillment.Options.DropOff` (bool; "shop chủ động chọn mang ra bưu cục"); `Options` được chuyển kiểu sang `optionsDoc`, `quoteOptions` (cùng thứ tự trường) nên thêm đúng vị trí ở cả ba; `InputHash` nối thêm `|do=1` chỉ khi DropOff. Không đổi ký hiệu nào khác. Hàm không xuất ra: `spx.newOrder` (collect_type), `spx.CreateShipment` / `spx.quoteOne` (khung giờ 1.1 cho hỏa tốc), `carrierOptionsIn/Out` (httpapi).
- Gói phụ thuộc ngược: `fulfillment` ← `httpapi`, `adapters/carrier/*`, `cmd/crm`; `adapters/carrier/spx` ← `cmd/crm`, `carriertest`. Hãng khác (vtp, fake, manual) không đọc `DropOff` → hành vi không đổi.
- OpenAPI: schema `CarrierOptions` thêm `dropOff` (boolean, tùy chọn) — chỉ thêm, không phá hợp đồng; operation createCarrierAccount, updateCarrierAccount, listCarrierAccounts, requestShippingQuotes, createShipment (cùng schema). Mã lỗi adapter `spx_instant_dropoff`, `spx_handover` không nằm trong x-error-codes (như `spx_instant_cod`).
- Màn hình: `console/src/screens/carriers/CarrierAccountDetail.tsx` (ô "Giao hàng cho hãng" trong thẻ Thông tin tài khoản, PATCH defaultOptions), `shipping/SendForm.tsx` (ô chọn theo lần gửi + dòng "Theo tài khoản"), `carriers/CarrierAccountForm.tsx` (không đổi: tài khoản SPX mới để trống = hãng tới lấy, QĐ-629-2). Test: SendForm.test.ts, CarrierAccountDetail.test.tsx.
- Không có câu sqlc, bảng, migration mới (`default_options` là JSONB, trường mới tùy chọn; tài khoản cũ không bị sửa dữ liệu).
- Test: gói `internal/adapters/carrier/spx` (-run các test mới + hỏa tốc), `internal/modules/fulfillment` (-run InputHash, requestOptions), `internal/httpapi` (-run CarrierOptions), vitest SendForm + CarrierAccountDetail; ci-task chạy cả gói.

## Tái dùng

- Đã kiểm `docs/danh-muc-dung-chung.md` và grep `Pickup`, `collectPickup`, `pickupWindow`, `requestOptions`: không có hàm chung cho "chọn hình thức giao hàng cho hãng".
- Dùng lại `pickupWindow` (1.1 theo service_type), `rejected`, `checkInstant`, mẫu ô select của SendForm (`Giao một phần`) và `patchOf` của màn tài khoản. Viết mới: một hàm `wantsPickup(options)` trong spx và hằng mã lỗi `spx_instant_dropoff`.

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

5.x: không thêm gói, không đổi ranh giới module (mặc định theo hãng nằm trong adapter SPX, lõi chỉ chuyển một cờ). 5.x tiền: không áp dụng (không đổi số tiền). Quyền: PATCH tài khoản giữ nguyên `fulfillment.carrier_account.manage`. 6.x đồng thời: không áp dụng — không thêm ghi/khóa; PATCH tài khoản đã có `version`. Rủi ro đổi hành vi: SPX tài khoản cũ default {} trước đây collect_type 2, nay 1 theo quyết định chủ shop 01/12 (QĐ-629-1); hãng khác không đổi.

## Quyết định thay chủ shop

- QĐ-629-1: SPX chỉ gửi collect_type 2 (mang ra bưu cục) khi `Options.DropOff` = true (người dùng hoặc tài khoản chọn rõ). Mọi trường hợp còn lại (kể cả default {} và `pickup` false) là hãng tới kho lấy. Vì sao: chủ shop chốt "mặc định của shop là SPX tới kho lấy"; `Pickup` bool không phân biệt được "chưa chọn" với "chọn mang ra", nên thêm `DropOff` thay vì đổi nghĩa `Pickup` (phá hãng khác). Khác: đổi `Pickup` thành chuỗi tri-state (phải đổi mọi adapter, mã sinh, dữ liệu cũ); migration sửa tài khoản cũ (đổi dữ liệu thật, không cần).
- QĐ-629-2: không migration. Tài khoản SPX cũ và mới (default {}) tự là hãng tới lấy nhờ quy tắc trên; màn hiện "Hãng tới kho lấy" cho SPX khi chưa chọn. Hãng khác: ô để "Theo mặc định của hãng" khi chưa chọn, hành vi cũ.
- QĐ-629-3: hỏa tốc + DropOff → chặn trước mạng `spx_instant_dropoff`; báo phí không chỉ định dịch vụ + DropOff → bỏ dòng hỏa tốc (như đơn không hợp hỏa tốc), không báo lỗi cả lần so phí.
- QĐ-629-4: màn tài khoản chỉ thêm ô "Giao hàng cho hãng" (các tùy chọn khác dễ gây đổi nhầm vì PATCH thay cả khối `defaultOptions`; giữ nguyên các khóa khác khi lưu).

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Hỏa tốc 1.2 luôn collect_type 1 + khung 1.1 service 2 | TestInstantAlwaysPickup | go test -race -count=1 ./internal/adapters/carrier/spx/ | ok (cả gói) |
| Hỏa tốc 2.1 (chỉ hỏa tốc, và hai dịch vụ) collect 1 + khung | TestInstantAlwaysPickup | như trên | ok |
| Chọn mang ra bưu cục + hỏa tốc: chặn trước mạng, mã riêng; báo phí hai dịch vụ còn dòng tiêu chuẩn | TestInstantDropOffRejected | như trên | ok, 0 lần gọi mạng |
| Mặc định hãng tới lấy (Options rỗng / chỉ payer / pickup) | TestHandoverDefaultsToPickup | như trên | ok |
| Chỉ DropOff mới collect_type 2, báo phí cũng vậy | TestHandoverDropOff, TestCreateWithRef, TestUpdateAddressDropOff | như trên | ok |
| Băm báo phí đổi khi DropOff | TestInputHash | go test -race -count=1 -run '^TestInputHash$' ./internal/modules/fulfillment/ | ok |
| dropOff vào-ra hợp đồng HTTP | TestCarrierOptionsDropOffRoundTrip | go test -race -count=1 -run TestCarrierOptionsDropOffRoundTrip ./internal/httpapi/ | ok |
| Màn tài khoản: ô sửa mặc định, PATCH giữ khóa khác, SPX chưa chọn = tới lấy, manual không có ô | 4 test mới trong CarrierAccountDetail.test.tsx | cd console && npx vitest run src/screens/carriers src/screens/shipping src/app/errors.test.ts | 11 tệp, 168 test qua |
| Form gửi hãng: ô "Giao hàng cho hãng", dòng "Theo tài khoản" | SendForm.test.ts (toParams handover), ShippingPanel.test.tsx (3 ô "Theo tài khoản") | như trên | qua |
| tsc, eslint | | cd console && npx tsc --noEmit && npx eslint src/screens/carriers src/screens/shipping | sạch |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- Test cũ đổi theo quyết định chủ shop: adapter_test.go (ca drop off nay đặt DropOff), update_test.go (TestUpdateAddressDropOff), ShippingPanel.test.tsx (2 → 3 ô "Theo tài khoản"). Không xóa, không tắt test.
- E2E viết sẵn, chưa chạy: không có (chủ shop: không e2e/Playwright).

## Việc phát hiện thêm

- `create.go:58` còn chú thích cũ "không → 2 (drop off)" (reviewer nhắc, chỉ là chú thích): sửa ở lần chạm sau để không làm mất dấu duyệt.
- 2.1 tiêu chuẩn nay gửi collect_type 1 không kèm pickup_time (trước đó mặc định 2): chưa gọi thật, chờ server thử của hệ mới / lần crm-thu kế tiếp rồi ghi vào bảng "Khác tài liệu" của spx.md.
- Ô "Giao hàng cho hãng" hiện cả với hãng không phải SPX nhưng chỉ SPX đọc (hint có ghi "SPX:"); cân nhắc chỉ hiện cho SPX.
- Giao diện hai ô mới chưa có mockup riêng (chủ shop chốt hành vi 01/12, dùng đúng mẫu ô select hiện có, không thêm màu/kiểu).

## Reviewer

Kết luận: ĐẠT (reviewer, 01/12). Không có phát hiện phải sửa. Tệp màn hình đã đọc nguyên tệp: console/src/screens/carriers/CarrierAccountDetail.tsx, CarrierAccountDetail.test.tsx, console/src/screens/shipping/SendForm.tsx; SendForm.test.ts và ShippingPanel.test.tsx đọc dạng diff. CI từ xa xanh: run 46563669475 (static + 6 test).

## Gộp vào main

- Nhánh `task-629` tách từ `cd3b8545` (main sau Task 626); main đã thêm Task 627, 628. `git merge --no-ff --no-commit task-629`: **không xung đột tệp**. Tệp hai bên cùng sửa và git tự gộp: `spx/create.go`, `spx/errors.go`, `spx/quote.go`, `spx/update_test.go`, `fulfillment/types.go`, `docs/carriers/spx.md`.
- Soát nghĩa chỗ hai bên gặp nhau: Task 628 đổi `classifyFail(kind, f)` (nhận cả dòng lỗi) trong create/quote; Task 629 thêm gọi `pickupWindow` cho hỏa tốc ở `quoteOne` — lỗi trả nguyên như các lời gọi đọc khác của báo phí (đường đọc, không có rủi ro gửi trùng); ở `CreateShipment` giữ `asNotSent(err)` của main, điều kiện đổi sang `CollectType == collectPickup` của 629. Mã lỗi mới `spx_instant_dropoff`, `spx_handover` không trùng hằng nào của 628.
- OpenAPI chỉ nhánh 629 đổi; `make gen` sau khi gộp không sinh chênh lệch.
- Máy: `go build ./...` qua; `go vet` cmd/crm, httpapi, spx, fulfillment qua.
- Test từ xa: tree `c5e2dbca`, gói cmd/crm, internal/httpapi, adapters/carrier/spx, modules/fulfillment, tests/arch (-race: httpapi, spx, fulfillment): `MERGE-TEST XANH (github)`, run https://github.com/quyenld37/elimaz-crm/actions/runs/46574829031 — static 13m19s success, test (1)–(5) success, 45 phút máy. Không có test chập chờn.
- Reviewer (bản gộp, lượt 1): **ĐẠT**, không phát hiện phải sửa. Đã soát: `pickupWindow` dùng `kindRead` nên lỗi sau gửi thành "chưa gửi" (không `in_doubt`), trả nguyên ở báo phí là đúng; `CreateShipment` giữ `asNotSent` của 628; mã lỗi mới không trùng; mã sinh khớp openapi.yaml; test của 628 (`TestExceptionTable`, `TestCreateGenericFailure`, `TestGenericCodes`) không phụ thuộc nghĩa cũ "Pickup false = drop off" (`createReq` đặt `Pickup: true`).
- Việc phát hiện thêm (từ reviewer, không làm ở lượt gộp): Task 628 xếp SPX 13101 vào "thất bại chung, gửi lại an toàn", nhưng SPX thật trả 13101 ("line collect ability not support") cho hỏa tốc + `collect_type` 2, là lỗi vĩnh viễn. Bản gộp chặn ca này trước khi gọi mạng; nếu sau này có đường khác gửi hỏa tốc với `collect_type` 2 thì lệnh sẽ gửi lại mãi. Ghi chú nhỏ: mục Tái dùng nhắc `wantsPickup(options)` nhưng mã đặt thẳng trong `newOrder`.
