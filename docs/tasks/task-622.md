# Task 622 — SPX hợp nhất

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Phạm vi hợp nhất (chủ shop 30/11: gộp tất cả vào một task)

129 đã vào main riêng. Task 622 = task-618 (đổi địa chỉ 1.11, giao lại 1.12) + task-620 (130: hủy, hành trình, nhãn, webhook 4.1; 620: webhook 4.2–4.7) + task-619 (khung webhook theo ứng dụng) + PHẦN B (tiền/khai giá/hoàn: giá trị khai đường Tự gửi hãng, "Khách hủy — yêu cầu hoàn" 1.12 op 1, xem trước phí 2.3, báo in lại nhãn sau 1.11).

## Nhật ký lượt A (Sonnet): PHẦN A, webhook, không tiền

- Gộp `task-620` vào nhánh (xung đột `docs/carriers/spx.md`, `spx/adapter.go`, `errors.go`, `spxtest/server.go`: giữ đủ hai bên; Capabilities hợp 129+130+618; `kindWrite` (618) và `kindCancel` (130) cùng có, `afterSend` cho tạo/hủy → `errUnknown`, ghi → `errUnknownWrite`; máy chủ giả có cả `update_order`/`confirm_order` và `cancel`/`labels`/`fee`; hàm trợ giúp của 130 đổi tên `parcelOf`, `mutate` để khỏi trùng `byTracking`, `update` của 618; `orderOut` giữ routes của 130 và `detail` của 618).
- Gộp `task-619` bằng `git apply --3way` (không thể `git merge` khi đang giữa một lần gộp): xung đột `config.go` (SPX + CarrierAppRouteKeys: giữ cả hai), `docs/danh-muc-dung-chung.md`.
- Phần 620 dở: `webhook_kinds.go` (phân loại 4.1–4.7, `AppWebhook()` bật cờ 619 cho SPX); test `TestSplitWebhook_Kinds`, `TestAppWebhook`; thêm `TestSignal_CarrierTicket`, `TestSplitSignals_SkipAndTicket` ở fulfillment.
- Commit lượt A: hook cổng commit đòi dấu duyệt và `guard-bash.sh` cấm `--no-verify`; không vượt hook. Xem "Dừng để hỏi".

## Ảnh hưởng

Phần A (619/130/618/620, đã gộp): xem mục Ảnh hưởng của `task-619.md`, `task-130.md`, `task-618.md`, `task-620.md`
(giữ nguyên, đối chiếu lại sau khi gộp). Dưới đây là phần B (lượt B).

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): `fulfillment.CarrierAdapter` thêm phương thức
  `ReturnToSender(ctx, acc, trackingCode) (UpdateResult, error)` (hiện thực: `fulfillment.Unsupported` → ErrNotSupported
  — nhúng ở best, vtp, manual, spx, hãng giả nội bộ `fulfillment/internal/carriers/fake`; `internal/adapters/carrier/fake.Client`
  không nhúng → thêm phương thức trả ErrNotSupported); `fulfillment.Capabilities` thêm `ReturnToSender bool` (chỗ đọc:
  `handlers_carrier_accounts.go` map từng trường — không thêm trường API); `ShipmentView` thêm `ReturnRequest`,
  `ReturnRequestable`, `ReturnFeeActual`; `Tracking` thêm `ReturnFeeActual`; thêm `Service.RequestReturn`,
  `ReturnCommand`/`NewReturnCommand`/`ReturnKind`, `ErrReturnNotAllowed`, `ErrReturnRequested`; spx: `(*Adapter).ReturnToSender`
  (1.12 operation 1), `Capabilities().ReturnToSender = true`, `spxtest.(*Server).SetReturnFee` (chỉ test), `actualFee` đọc thêm `return_shipping_fee` (2.2).
  `AutoDispatch`: `quoteTarget` và `ship` truyền giá trị khai = `GrandTotal` (không đổi chữ ký).
- Sửa cổng tĩnh sau ci-task lượt 1 (cấu trúc, không đổi hành vi): `config.Load` tách `imagerEndpoint` (funlen),
  `spx/webhook_kinds.go` gom `codes`/`keyed` (jscpd), `spx/confirm.go` `confirm(op, what)` (jscpd), test HTTP dùng
  chung `newCarrierAPIEnv` (`shipment_cancel_test.go`), `TestSplitWebhook_Kinds` tách ca lỗi sang
  `TestSplitWebhook_KindsBadBody`, `TestReturnRequest_Failures` tách `returnFailsOnce` (gocognit).
- Đăng ký lệnh mới `command.shipment.return` qua `returnsHandlers` → `cmd/crm` (`TestWireM3_KeepsM1Parts` thêm loại lệnh).
- Gói phụ thuộc ngược (go list): `internal/modules/fulfillment` ← cmd/crm, internal/adapters/carrier{,/best,/carriertest,/fake,
  /manual,/spx,/spx/spxtest,/vtp,/vtp/vtptest}, internal/httpapi{,/web}, internal/modules/cash{,/internal/formats,
  /internal/statement}, internal/testkit/{codtest,shiptest}, internal/wiring/webcache, tools/fakecarrier/server, tools/loadkit.
- Operation OpenAPI bị chạm, oasdiff: thêm `requestShipmentReturn` (`POST /api/v1/shipments/{id}/return-request`,
  `fulfillment.cancel`, `IdempotencyKey`); `Shipment` thêm trường tùy chọn `returnRequest`, `returnRequestable`,
  `returnFeeActual` (chỉ thêm, không phá); `x-error-codes` thêm `shipment_return_not_allowed`, `shipment_return_requested`.
- Chỗ dùng trên màn hình: `console/src/screens/shipping/ShipmentCard.tsx` (nút "Khách hủy — yêu cầu hoàn", hộp xác nhận
  `ReturnRequestDialog.tsx` mới dựng bằng `ui/Dialog`), `shipmentRules.ts` (chữ trạng thái yêu cầu hoàn),
  `ops-lists/opsRules.ts` (nhãn loại Cần xem `return_request_failed`), `app/errors.ts` (2 mã lỗi mới).
- Câu sqlc, bảng, pha migration: migration `0747_fulfillment_return_request.sql` (pha mở rộng: thêm cột NULL
  `return_request`, `return_requested_at`, `return_fee_actual` vào `fulfillment.shipments` + GRANT UPDATE cột; nới CHECK kind
  của `shipment_anomalies` thêm `return_request_failed`). Câu sqlc: `queries/fulfillment/return_request.sql` (mới:
  `ShipmentReturnState`, `ShipmentReturnInfo`, `ReturnRequestTarget`, `SetShipmentReturnRequest`); `create.sql` không
  đổi (ShipmentView đọc yêu cầu hoàn, phí hoàn bằng câu riêng `ShipmentReturnInfo` chỉ khi vận đơn đã rời shop: đường
  Ship phải chạy được trên schema cũ của test dữ liệu M1 — `TestMigrateM1CashData`, shiptest); `shipments.sql`
  (cập nhật sau tra: `return_fee_actual`); `address.sql` (`SetShipmentShipTo` bỏ `label_printed_at` — B4).
- Test sẽ chạy: spx (`TestReturnToSender*`, `TestTrack*` phí hoàn), fulfillment (`TestReturnRequest*`,
  `TestAutoDispatch*DeclaredValue*`, `TestAddressChange*Label*`), httpapi (`TestRequestShipmentReturn*`, `errors_snapshot`),
  console vitest (`ShipmentCard.test.tsx`, `opsRules`/`errors.test.ts`); cả gói ở ci-task.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` (commands.CommandKind,
  commands.Outcome, queue.TerminalHook, db.Savepoint), trong fulfillment: `RedeliverCommand`, `UpdateAddressCommand`
  (mẫu lệnh gọi hãng + OnDone/OnTerminal), `lockForCancel` (khóa đơn → vận đơn), `commandAccount`, `classifyCreateError`,
  `targetFailed`, `openAnomaly`, `publishShipment`; spx: `confirmBody`/`confirmData`/`opSuccess` của 1.12 (Task 618).
- Dùng lại / viết mới vì: dùng lại toàn bộ các hàm trên; viết mới `ReturnCommand` (khác Redeliver: có trạng thái yêu cầu
  trên vận đơn, OnDone/OnTerminal ghi kết quả + Cần xem). spx `ReturnToSender` dùng chung thân 1.12 với `Redeliver`
  qua hàm `confirm(op)` (gộp vì cùng API, cùng lý do đổi). Giao diện: `ui/Dialog`, `ui/Button`, `useWriteAction`.

## Soát thiết kế

- 5.1/5.2/5.3: cột mới nằm ở `fulfillment.shipments` (chủ: fulfillment); không ghi bảng module khác; đơn chỉ đổi qua
  luồng hoàn có sẵn (`order.OnShipmentReturning` do ApplyTracking gọi khi hãng báo hoàn).
- 5.4/5.5/5.6: yêu cầu hoàn = một transaction (khóa đơn → vận đơn theo ADR-46 nhóm 7 → 8, ghi `pending` + lệnh
  `command.shipment.return` cùng tx); gọi SPX chỉ trong Execute của lệnh, ngoài transaction; không rõ đã gửi → in_doubt,
  `AutoRetryNotSent=false`, `Lookup` = unknown → không tự gửi lại; OnTerminal ghi `failed` + Cần xem.
- 5.7: bảng có sẵn RLS; mọi câu trong WithTenant/WriteTx. 5.8: module không nhập net/http. 5.9: op mới có
  `x-permission: fulfillment.cancel` + `IdempotencyKey`, audit `fulfillment.shipment.return_request`.
- 5.10, 5.11: không áp dụng (không Valkey, không thư viện mới). 5.12: theo mẫu Redeliver/UpdateAddress.
- 6.1: hai người bấm cùng lúc → khóa dòng vận đơn (FOR UPDATE) rồi kiểm `return_request` ∉ {pending, accepted} →
  người sau 409 `shipment_return_requested`; OnDone chỉ đổi khi còn `pending` (lệnh cũ không ghi đè).
- 6.2: Idempotency-Key; DedupeKey lệnh `return:<shipmentId>:<lần>` (mỗi lần bấm sau khi thất bại là một lệnh mới).
- 6.3: khóa đơn rồi vận đơn (lockForCancel) ở cả HTTP, OnDone, OnTerminal. 6.6/6.8: lệnh theo lịch của commands;
  6.7: 429 → classifyCreateError (not_sent → thất bại, Cần xem, nhân viên bấm lại; không vòng lặp).
- 6.10: tiền: phí hoàn `int64` đồng (làm tròn như `actualFee`), giá trị khai = `GrandTotal` int64; không sổ tiền mới.
- 6.12: payload lệnh chỉ có mã vận đơn; chi tiết Cần xem chỉ mã lỗi `[a-z0-9_]` (safeCode), không SĐT/địa chỉ.
- 6.13: kiểm phạm vi kho dưới khóa (shipAuthorize fulfillment.cancel); nút ẩn/mờ chỉ là phụ.
- 6.4, 6.5, 6.9, 6.11: theo mặc định nền tảng (WriteTx thử lại, READ COMMITTED + khóa dòng); không vùng rapid mới
  (không đổi tồn/sổ tiền).

## Quyết định thay chủ shop

- QĐ-622-A1: QĐ-620-1…6 giữ nguyên (xem `docs/tasks/task-620.md`); 4.5 phiếu trạng thái 1/2/lạ → việc Cần xem `carrier_ticket`, 3/4 → chỉ tra lại.
- QĐ-622-A2: `latest_shipping_fee` nằm trong nhóm trường nhận 4.6 nhưng xét sau `status_code` (4.1 luôn có status_code); mẫu 4.6 của tài liệu chỉ có trường đó.
- QĐ-622-A3: SPX khai `AppWebhook()` = true (tài liệu 4.x: URL gắn cho cả APP). Tài khoản nhận qua `CARRIER_SPX_APP_ROUTE_KEY` (619).
- QĐ-622-B1 (giá trị khai ở Tự gửi hãng) — **đã thay bởi Task 623** (chủ shop 30/11: khai = tiền hàng
  `Subtotal − DiscountTotal`, không gồm phí ship, cả Tự gửi lẫn ô điền sẵn của màn gửi hàng): = `GrandTotal` của đơn (tổng đơn), đúng như màn gửi hàng điền sẵn
  (`SendForm.initialForm`: khai giá = `o.grandTotal`) và QĐ-618-2; áp cho cả báo phí lẫn gửi, mọi hãng (như nhân viên
  bấm gửi với giá trị mặc định). Phương án khác: tổng tiền hàng sau giảm (subtotal − giảm giá) — khác màn gửi tay, cần
  thêm trường ở `order.Snapshot`; đổi dễ (một chỗ trong `auto_dispatch_run.go`).
- QĐ-622-B2a (chờ hoàn): yêu cầu hoàn ghi ở cột mới `shipments.return_request` (pending/accepted/failed), KHÔNG tự đổi
  trạng thái vận đơn: hãng nhận → băng "chờ hãng chuyển hoàn"; trạng thái `returning` (= "chờ hoàn"/đang hoàn) chỉ đến
  từ tra 1.3/webhook (B10, chủ shop 30/11 mục g). Phương án khác: đặt `returning` ngay khi 1.12 trả 1 — trái B10.
- QĐ-622-B2b (đơn trong lúc chờ hoàn): đơn giữ "Đã xác nhận" tới khi hàng về (không thành "đã hủy" trước) — phần
  này đúng mục (h). Trạng thái CUỐI của đơn khi hàng về: xem "Dừng để hỏi" (chưa đổi, giữ luồng có sẵn).
- QĐ-622-B2c (điều kiện nút): vận đơn `shipping` hay `delivery_failed` (hàng đã rời shop, chưa xong), tài khoản api,
  hãng khai `ReturnToSender`, có mã hãng, chưa có yêu cầu pending/accepted; không chặn theo mã trạng thái riêng của SPX
  (tài liệu 1.12 không nói). Chờ thu gom → hủy thường (1.4). Quyền `fulfillment.cancel` (như hủy vận đơn).
- QĐ-622-B2d (thất bại): mọi lỗi chắc (từ chối, 13403–13406, chưa gửi 13407/429/5xx đọc) và không rõ (quá giờ) →
  `failed` + Cần xem `return_request_failed` kèm mã; không tự gửi lại (AutoRetryNotSent=false, Lookup unknown); nhân
  viên bấm lại tạo lệnh mới (khóa `return:<vận đơn>:<lần>`; payload mang mốc `return_requested_at` của lần đó nên
  lệnh lần cũ kết thúc muộn không gọi hãng, không ghi đè lần mới). Rủi ro (reviewer nhóm 1): mã 13404 "no reviewing
  status ticket" gợi ý 1.12 có thể chỉ nhận khi có phiếu 4.5 đang xem → nhiều yêu cầu có thể ra Cần xem; đã ở câu hỏi
  SPX cuối `docs/carriers/spx.md`, cần thử ở môi trường thử SPX (chờ server thử).
- QĐ-622-B2e (phí hoàn): `return_shipping_fee` của 2.2 (cùng lần gọi lấy phí thực tế) → cột `return_fee_actual`,
  trả ra `Shipment.returnFeeActual`; chưa hiện trên màn (việc sau: dòng "Phí hoàn" ở thẻ vận đơn cần mockup).
- QĐ-622-B2f (màn, không có mockup riêng): nút "Khách hủy — yêu cầu hoàn" đặt cùng hàng nút có sẵn của thẻ vận đơn
  (mockup `docs/mockups/m3/don-van-chuyen.html` trạng thái D), hộp xác nhận dùng `ui/FormDialog`, băng trạng thái dùng
  lớp `box` có sẵn — chỉ thành phần, màu, cỡ chữ đã có (brief yêu cầu nút trên màn vận đơn). Việc sau: chủ shop xem lại
  câu chữ, vị trí trên dev.
- QĐ-622-B4 (in lại nhãn): hãng nhận địa chỉ mới (cả xác nhận tay) → bỏ `label_printed_at` của vận đơn; màn kho đang có
  cột "Nhãn" / lọc "chưa in" nên vận đơn hiện "Chưa in" để in lại. Áp mọi hãng (nhãn đã in mang địa chỉ cũ). Không tự in.
- QĐ-622-M (gộp main): nhánh đang giữa lần gộp task-620 (MERGE_HEAD) nên không chạy được `git merge main` lần hai; nội
  dung main (6 commit, gồm 129 bản đã duyệt, 607, 613) được gộp vào chỉ mục bằng `git merge-tree` (cùng thuật toán gộp
  ba bên), giải xung đột giữ đủ hai bên, rồi commit gộp (cha: task-618 + task-620). Điều phối gộp task-622 vào main thì
  phần của main trùng hệt hai bên → không xung đột.

## Dừng để hỏi

- **B2 — trạng thái cuối của đơn khi khách hủy sau khi hàng đã đi (kế hoạch CS-30/11-1 mục h: "đơn bán chỉ thành hủy
  khi hàng về (6003)").** Đã làm: đơn KHÔNG thành hủy trước khi hàng về (giữ "Đã xác nhận" suốt lúc chờ hoàn); hàng về
  thì kho nhận bằng luồng hàng hoàn có sẵn và đơn thành **"Hoàn" (`returned`)** như mọi đơn hãng chuyển hoàn. CHƯA
  làm: cho đơn này thành **"Đã hủy"** thay "Hoàn". Lý do giữ lại: phải đổi máy trạng thái đơn của module order (vùng
  rủi ro cao; nhánh confirmed → cancelled khi có vận đơn hiện hành, tồn đã nhập lại bởi phiếu hoàn) và ảnh hưởng số
  đếm `returned_count`/tỷ lệ hoàn của khách — cần chủ shop chọn: (a) giữ "Hoàn" (khách hủy sau khi đi tính như hoàn);
  (b) "Đã hủy" + không tính vào tỷ lệ hoàn (một task riêng ở order: `ReceiveReturn` của phiếu `carrier_return` mà vận
  đơn có `return_request` → cancelled). Dễ đảo ngược: dữ liệu `return_request` đã lưu để làm (b) về sau.

- (Lượt A, đã xử lý ở lượt B) cổng commit đòi dấu duyệt → commit sau reviewer.
- **B3 — xem trước phí đổi địa chỉ (SPX 2.3) CHƯA LÀM.** Lý do: (1) lõi chỉ gọi hãng trong lệnh nền (Execute, ngoài
  transaction); "xem trước khi xác nhận" cần hoặc gọi hãng đồng bộ trong yêu cầu HTTP (trái mẫu đang dùng cho mọi lời
  gọi hãng), hoặc lưu địa chỉ mới (dữ liệu cá nhân) vào một bảng chờ + lệnh nền + màn hỏi lại kết quả — đều là đổi thiết
  kế; (2) tài liệu 2.3 tự mâu thuẫn: `deliver_post_code` cột bắt buộc "Y" nhưng mô tả "For VN: Optional", thân cần cả
  địa chỉ người gửi đầy đủ. Không bịa. Cần chủ shop chọn: (a) bảng `address_fee_estimates` + lệnh nền + màn hỏi lại
  (an toàn, ~1 task), hay (b) bỏ, chỉ hiện phí đổi địa chỉ sau khi SPX tính (2.2/4.6). Trong lúc chờ: đổi địa chỉ vẫn
  chạy như cũ, không chặn.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Phần A (619/130/618/620): bằng chứng ở `task-619.md`, `task-130.md`, `task-618.md`, `task-620.md`; chạy lại sau khi gộp | cả gói `./internal/adapters/carrier/...` | `go test -count=1 ./internal/adapters/carrier/...` | `ok` carrier, carriertest, fake, manual, spx, vtp |
| B2 adapter: 1.12 operation 1, thân 4 trường, kết quả 1/2, mã 13403/13405 → từ chối, 13407 → chưa gửi, quá giờ → không rõ, Capabilities.ReturnToSender | `TestReturnToSender` | `go test -count=1 -run '^(TestReturnToSender\|TestTrackReturnFee)$' ./internal/adapters/carrier/spx/` | trước khi viết mã: biên dịch FAIL (`ReturnToSender undefined`); sau: `ok … spx 4.675s` |
| B2 phí hoàn 2.2 `return_shipping_fee` (0 → nil, làm tròn) | `TestTrackReturnFee` | như trên | `ok` |
| B2 phí hoàn ghi vào `return_fee_actual`, trả ra ShipmentView | `TestApply_FeeAndCODCollected` | `go test -count=1 -run '^TestApply_FeeAndCODCollected$' ./internal/modules/fulfillment/` | `ok` |
| B2 luồng: pending → một lệnh → hãng nhận → accepted; bấm lần hai 409; đơn vẫn confirmed; gọi hãng 1 lần | `TestReturnRequest_Accepted` | `go test -count=1 -run '^(TestReturnRequest_.*)$' ./internal/modules/fulfillment/` | `--- PASS` |
| B2 thất bại (op_result 2, từ chối, chưa gửi, không rõ) → failed + Cần xem `return_request_failed` có lý do; không tự gửi lại; bấm lại được | `TestReturnRequest_Failures` (4 ca con) | như trên | 4 × `--- PASS` |
| B2 chờ thu gom / hãng không hỗ trợ → ErrReturnNotAllowed, không lệnh | `TestReturnRequest_NotAllowed` | như trên | `--- PASS` |
| B2 lệnh lần cũ kết thúc muộn không ghi đè lần mới | `TestReturnRequest_StaleJobIgnored` | như trên | `ok … fulfillment 3.262s` |
| B2 HTTP: 403 thiếu fulfillment.cancel; 409 not_allowed; cùng khóa → cùng thân, 1 lệnh, 1 audit; khóa khác 409 requested | `TestRequestShipmentReturnAPI` | `go test -count=1 -run '^(TestRequestShipmentReturnAPI\|TestDomainErrorSnapshot.*\|TestErrorCodes.*)$' ./internal/httpapi/` | `--- PASS` (cả `TestErrorCodes_DeclaredInContract`, `TestDomainErrorSnapshot`) |
| B2 Cần xem có nhãn tiếng Việt cho loại mới | `TestLabel_EveryKind` | `go test -count=1 -run TestLabel_EveryKind ./internal/modules/fulfillment/internal/lists/` | `ok` |
| B2 màn: nút khi returnRequestable, hộp xác nhận, POST có khóa; không nút khi không được; mờ khi thiếu quyền; 3 băng trạng thái; câu cho 2 mã lỗi | `ShipmentCard.test.tsx` "Khách hủy — yêu cầu hoàn" (6 ca), `errors.test.ts` | `npx vitest run src/screens/shipping/ src/app/errors.test.ts src/screens/ops-lists`; `npx tsc --noEmit`; `npx eslint <6 tệp>` | `Test Files 9 passed`, `Tests 129 passed`; tsc, eslint không lỗi |
| B1 Tự gửi hãng khai giá trị = tổng đơn (báo phí và gửi) | `TestAutoDispatchFlow` (thêm kiểm `declared_value`, `quoteFake.lastDeclared`) | `go test -count=1 -run '^TestAutoDispatchFlow$' ./internal/modules/fulfillment/` | `--- PASS` |
| B4 hãng nhận địa chỉ mới → `label_printed_at` NULL ("Chưa in") | `TestAddress_DH15CarrierAccepts` (thêm kiểm) | `go test -count=1 -run '^TestAddress_DH15CarrierAccepts$' ./internal/modules/fulfillment/` | `--- PASS` |
| Phần A 620 (adapter): phân loại 4.1–4.7 theo trường, 4.2/4.3 Skip, phiếu 4.5 lý do đã che số, AppWebhook | `TestSplitWebhook_Kinds`, `TestAppWebhook`, `TestSplitWebhook`, `TestVerifyWebhook` | `go test -count=1 -v -run '^(TestSplitWebhook_Kinds\|TestAppWebhook\|TestSplitWebhook\|TestVerifyWebhook)$' ./internal/adapters/carrier/spx/` (bản đã gộp main) | 4 × `--- PASS` |
| Phần A 619: URL chung về đúng tài khoản/tenant, chữ ký sai 401, thiếu biến → dead | `TestWebhookApp_RoutesToConfiguredAccount`, `TestWebhookApp_RouteUnset` | `go test -count=1 -v -run '^(TestWebhookApp_.*)$' ./internal/adapters/carrier/` | 2 × `--- PASS` |
| Phần A 619/130: biến khóa tuyến, bí mật webhook SPX | `TestLoadCarrierAppRouteKeys`, `TestLoadSPXWebhookSecret` | `go test -count=1 -v -run '^(TestLoadCarrierAppRouteKeys\|TestLoadSPXWebhookSecret)$' ./internal/platform/config/` | 2 × `--- PASS` |
| Phần A 620 lõi: phiếu 1/2 mở một Cần xem, 3/4 không; Skip đếm; tách URL chung | `TestSignal_CarrierTicket`, `TestSplitSignals_SkipAndTicket`, `TestSplitAppSignals` | `go test -count=1 -v -run '^(TestSignal_CarrierTicket\|TestSplitSignals_SkipAndTicket\|TestSplitAppSignals)$' ./internal/modules/fulfillment/` | 3 × `--- PASS` |
| Nối: nguồn `spx` ở production, đủ loại lệnh gồm `command.shipment.return` | `TestWireM3_KeepsM1Parts` | `go test -count=1 -run '^TestWireM3' ./cmd/crm/` | `ok … cmd/crm 1.240s` |
| Màn Cần xem: nhãn `carrier_ticket`, `return_request_failed` | `opsRules.test.ts` | `npx vitest run src/screens/ops-lists` | `Tests 40 passed` |
| ci-task lượt 1 (cây d5b392a): đỏ ở lint (funlen×2, gocognit, nolintlint), jscpd (5 bản sao), `TestMigrateM1CashData` (đường Ship đọc cột 0747 trên schema trước 0303), `TestWireM3_KeepsM1Parts` (thiếu loại lệnh mới) | — | `ci-task.sh` (github run 46378494842) | `CI-TASK ĐỎ` — đã sửa cả năm nhóm (xem Ảnh hưởng), chạy lại ở dòng dưới |
| ci-task lượt 2: đỏ ở lint `exhaustive` (switch trạng thái trong `withReturn`) và jscpd (hàm `markErr` 6 dòng trùng `customer/merge.go`); job test (2) hủy ở bước lấy mã (hạ tầng GitHub) | — | ci-task (github run 46380592376) | `CI-TASK ĐỎ` — sửa: điều kiện `if` thay switch, bỏ `markErr`; chạy lại lượt 3 |
| ci-task lượt 3 (cây aac5ce97, cổng tĩnh đủ + test ALL vì đổi testkit so với điểm tách) | toàn bộ gói | ci-task (github run 46382347883) | `REMOTE-TEST XANH`, `CI-TASK XANH` (static, test 1–6 success) |
| Đường Ship chạy trên schema cũ (test dữ liệu M1) | `TestMigrateM1CashData` | `go test -count=1 -run '^TestMigrateM1CashData$' ./internal/modules/cash/` | `ok … cash 1.890s` |
| Thân lỗi 4.4/4.5/4.7 → lỗi | `TestSplitWebhook_KindsBadBody` | `go test -count=1 ./internal/adapters/carrier/spx/` | `ok` |
| Gộp main bằng merge-tree: sạch, mã sinh khớp, build/vet | — | `git merge-tree --write-tree <tạm> main` (rc 0); `make gen` (không chênh); `go build ./...`; `go vet` gói đổi | rc=0; BUILD-VET-OK |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- B3 (2.3 xem trước phí) chưa làm — xem "Dừng để hỏi".
- Gộp main bằng `git merge-tree` thay `git merge main` (QĐ-622-M).
- B2: đơn kết thúc "Hoàn" chứ chưa "Đã hủy" — xem "Dừng để hỏi".

## Việc phát hiện thêm

- Việc sau (màn): dòng "Phí hoàn" (`returnFeeActual`) ở thẻ vận đơn — cần mockup.
- Việc sau (order, nếu chủ shop muốn): đơn khách hủy sau khi đi kết thúc "Đã hủy" thay "Hoàn" (QĐ-622-B2b).
- Việc sau: phiếu 4.5 thứ hai (mã khác) khi việc `carrier_ticket` còn mở không cập nhật chi tiết việc (ON CONFLICT).
- Việc sau: `carriertest.Run` chưa có ca chung cho `ReturnToSender` (khai false → ErrNotSupported).
- Việc sau (nếu chủ shop muốn): giao một phần SPX (`allow_partial_delivery`), 1.10 voucher — ngoài phạm vi (brief).

## Reviewer

Kết luận: ĐẠT (lượt cuối, agent reviewer, trên phần đã stage so với main).

- Lượt 1 (3 reviewer theo nhóm, đọc HẾT tệp): CẦN SỬA — (1) `wire_m3_test.go` thiếu `command.shipment.return`;
  (2) QĐ-622-B2b trái mục (h) → chuyển trạng thái cuối "Đã hủy" sang "Dừng để hỏi"; (3) thiếu bằng chứng 619/620 trên
  bản đã gộp → thêm 6 dòng. Ghi chú đã xử lý: chú thích cũ (`inbound.go`, `area_inbound.go`, `contract_test.go`,
  `Execute`), `spx.md` cũ (giá trị khai gửi tự động, webhook 619/4.2–4.7), `opsRules.test.ts`, RUNBOOK bí mật SPX, test
  lệnh cũ kiểm số Cần xem. Ghi chú để lại (không ảnh hưởng tính đúng): rủi ro 13404 (câu hỏi SPX), `carriertest`
  chưa có ca ReturnToSender, `safeReason` không lọc số viết cách, truy vấn phụ mỗi vận đơn đã rời shop.
- Lượt 2 (toàn bộ diff, đọc hết các tệp sửa sau lượt 1): ĐẠT. Sau đó ci-task lượt 2 đỏ (exhaustive, jscpd `markErr`) →
  sửa `return_request_command.go`, ci-task lượt 3 xanh, reviewer lượt 3 xác nhận phần sửa: ĐẠT.

Tệp reviewer đã đọc (lượt 1, đọc hết cả tệp trừ khi ghi "diff"):
- Nhóm 1: `internal/adapters/carrier/spx/` adapter.go 101, errors.go 224, client.go 142, cancel.go 74, confirm.go 77,
  track.go 184, update.go 326, labels.go 112, webhook.go 89, webhook_kinds.go 203, lookup.go 62, order.go 287,
  adapter_test.go 645, cancel_test.go 118, contract_test.go 16, labels_test.go 102, phone9_test.go 37, return_test.go 71,
  track_test.go 127, update_test.go 306, webhook_test.go 235, spxtest/server.go 991, testdata/webhook_*.json (diff),
  `carriertest/testdata/spx/webhook.json` 27, `fake/ops.go` (diff + 195–239), `docs/carriers/spx.md` 368,
  `docs/tasks/task-130.md` 162, `task-618.md` 141, `task-620.md` 103, tài liệu SPX 1.3, 1.11, 1.12, 2.2, 4.1–4.7,
  G-Order status code.
- Nhóm 2: `internal/modules/fulfillment/internal/inbound/inbound.go` 211, `area_inbound.go` 91,
  `internal/adapters/carrier/webhook_app_test.go` 107, `migrations/0746` 10, `0747` 21, `docs/tasks/task-618/619/620/622/130`;
  diff: `adapters/carrier/webhook.go` 61, `platform/config/config.go` 753 (300–600 + diff), `cmd/crm/wire_m3.go` 127,
  `wire_m3_test.go` 130, `config/carrier_secrets_test.go` 61, `config/spx_test.go` 106, `adapters/carrier/webhook_test.go`
  293, `fulfillment/inbound_signal_test.go` 249, `webhook_source.go` 125, `webhook_source_test.go` 156, `types.go` 227,
  `internal/lists/review.go` 70, `review_test.go` 64, `console/.../opsRules.ts` 133, `docs/RUNBOOK.md`,
  `docs/danh-muc-dung-chung.md`, `docs/tasks/task-129.md` 187.
- Nhóm 3: `docs/tasks/task-622.md`, `fulfillment/return_request_command.go` 286, `return_request_flow_test.go` 185,
  `httpapi/shipment_return_test.go` 74, `migrations/0747`, `0746`, `queries/fulfillment/return_request.sql` 23,
  `console/.../ReturnRequestDialog.tsx` 48, `area_callbacks.go` 25; diff: `adapter.go`, `unsupported.go`, `errors.go`,
  `area_create.go`, `area_returns.go`, `apply_run.go`, `apply_test.go`, `refresh_status.go`, `auto_dispatch_run.go`,
  `auto_dispatch_run_test.go`, `address_flow_test.go`, `internal/carriers/fake/adapter.go`, `handlers_shipment.go`,
  `handlers_shipment_cancel.go`, `errors_fulfillment.go`, `errors_snapshot_test.go`, `routes_gen.go`, `openapi.yaml`,
  `create.sql`, `shipments.sql`, `address.sql`, `ShipmentCard.tsx`, `ShipmentCard.test.tsx` (260–319), `shipmentRules.ts`,
  `app/errors.ts`, `cmd/crm/wire_m3.go`.
- Lượt 2: đọc hết `task-622.md` 191, `return_request_command.go` 297, `return_request_flow_test.go` 194,
  `webhook_kinds.go` 214, `confirm.go` 70; `config.go` 290–369, 570–594; diff đã stage so với main của mọi tệp còn lại
  (fulfillment, SQL/migration, adapter, cấu hình/nối, httpapi, console, openapi, RUNBOOK, danh mục).
