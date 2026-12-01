# Task 630 — SPX khách hủy khi đang đi: chờ hoàn qua nhóm SPX

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m3-van-chuyen.md` (CS-30/11-1 mục h; brief điều phối 01/12, chủ shop chốt qua phiên điều phối). Loại việc (quy trình mục 3): A

## Phạm vi (brief 01/12)

SPX không có API cho "khách hủy khi hàng đang đi": shop nhắn nhóm chung với SPX, SPX hoàn. Hoàn và hủy SPX miễn phí
(chủ shop hỏi SPX 01/12). Với hãng khai `Capabilities.ReturnByMessage` (SPX): yêu cầu hoàn không gọi 1.12, vận đơn
"Chờ hoàn — nhắn nhóm hãng", việc nhắc ở Cần xem, nút chép nội dung tin, nút "Đã nhắn SPX" (ai, lúc nào). 1.12 giữ cho
vận đơn đang có phiếu 4.5 mở (Cần xem `carrier_ticket`). Hãng khác không đổi. Giao một phần (625), hỏa tốc: không đụng.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): `fulfillment.Capabilities` thêm `ReturnByMessage bool` (thêm
  trường, không phá chỗ dựng — mọi chỗ dựng dùng tên trường); spx `(*Adapter).Capabilities` đặt true; hãng giả nội bộ
  `fake.(*Carrier).SetReturnByMessage` (chỉ test). `ShipmentView` thêm `ReturnByMessage`, `ReturnReason`,
  `ReturnMessagedAt`, `ReturnMessagedBy`. `Service.RequestReturn` thêm tham số `reason string` (1 chỗ gọi:
  `handlers_shipment_cancel.go`; test `return_request_flow_test.go`). Thêm `Service.MarkReturnMessaged`. Không đổi
  `CarrierAdapter`.
- Gói phụ thuộc ngược (go list) của `internal/modules/fulfillment`: cmd/crm, internal/adapters/carrier{,/best,
  /carriertest,/fake,/manual,/spx,/spx/spxtest,/vtp,/vtp/vtptest}, internal/httpapi{,/web}, internal/modules/cash{,
  /internal/formats,/internal/statement}, internal/testkit/{codtest,shiptest}, internal/wiring/webcache,
  tools/fakecarrier/server, tools/loadkit (chỉ thêm trường/ phương thức: biên dịch lại, không đổi hành vi).
- Operation OpenAPI bị chạm, oasdiff: `requestShipmentReturn` thêm thân tùy chọn `{reason?}` (≤ 200 ký tự);
  thêm `markShipmentReturnMessaged` (`POST /api/v1/shipments/{id}/return-request/messaged`, `fulfillment.cancel`,
  IdempotencyKey); `Shipment` thêm trường tùy chọn `returnMessage` (enum `to_message`, `messaged`), `returnByMessage`,
  `returnReason`, `returnMessagedAt`, `returnMessagedBy`, `returnMessagedByName` (getShipment, hai op hoàn). KHÔNG thêm
  giá trị vào enum `returnRequest` (oasdiff báo phá vỡ `response-property-enum-value-added` trên 11 op trả Shipment) —
  trạng thái nhắn nhóm ở trường riêng `returnMessage`. `make oasdiff` qua (không dòng breaking-approved).
- Cần xem: `internal/modules/fulfillment/internal/lists/review.go` (nhãn `return_message`, `delivered_after_return`;
  `Resolvable` false cho `return_message`).
- Chỗ dùng trên màn hình: `ShipmentCard.tsx` (băng "Chờ hoàn" + nội dung tin + nút Chép, Đã nhắn SPX),
  `ReturnRequestDialog.tsx` (câu chữ theo `returnByMessage`, ô lý do), `shipmentRules.ts` (`returnRequestText`,
  hàm dựng nội dung tin), `ReturnMessageBox.tsx` (mới), `ops-lists/opsRules.ts` (nhãn 2 loại Cần xem mới,
  `openOrderOnly`/`orderActionLabel`), `ops-lists/ReviewPage.tsx` (nút mở đơn "Mở đơn để nhắn hãng", không "Đã xử lý").
- Câu sqlc, bảng, pha migration: `0750_fulfillment_return_by_message.sql` (pha mở rộng: nới CHECK `return_request` thêm
  `to_message`, `messaged`; thêm cột NULL `return_reason`, `return_messaged_by`, `return_messaged_at` + GRANT UPDATE cột;
  nới CHECK kind của `shipment_anomalies` thêm `return_message`, `delivered_after_return`). Câu sqlc
  `queries/fulfillment/return_request.sql`: `SetShipmentReturnRequest` (to_message cũng ghi mốc; ghi lý do; xóa
  người/lúc nhắn cũ khi có yêu cầu mới), `ShipmentReturnInfo` (đọc thêm 3 cột); `ShipmentReturnState` không đổi; mới `MarkShipmentReturnMessaged`, `ResolveOpenAnomalyKind`; dùng lại `HasOpenAnomaly` (partial.sql, Task 625).
- Đơn, tồn, tiền: không đổi mã (đơn đi luồng hoàn có sẵn tới "Hoàn" — QĐ-630-2; tiền: CRM không trừ phí hoàn hãng báo,
  chỉ bảng kê ghi phí — QĐ-630-3).
- Test sẽ chạy: fulfillment `-run '^(TestReturnByMessage.*|TestReturnRequest.*)$'`; spx `TestCapabilities*`;
  httpapi `TestRequestShipmentReturn*`, `TestMarkShipmentReturnMessaged*`, errors_snapshot; console vitest
  `ShipmentCard.test.tsx`, `shipmentRules.test.ts`, `opsRules.test.ts`; cả gói ở ci-task.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` (không có hàm chung cho
  "nhắc việc"; Cần xem = `fulfillment.shipment_anomalies` + `openAnomaly`), fulfillment: `lockForCancel`,
  `returnAllowed`, `withReturn`, `openAnomaly`, `publishShipment`, `ResolveAnomaly` (đóng theo id, không theo loại);
  câu đóng việc theo loại có sẵn (`ResolveCancelAnomaly`, `ResolvePartialAnomaly`, `ResolveStaffCancelAnomalies`) mỗi
  câu cứng một loại.
- Dùng lại / viết mới vì: dùng lại `lockForCancel`, `returnAllowed` (mở rộng), `openAnomaly`, `publishShipment`, luồng
  hàng hoàn có sẵn (ApplyTracking → `order.OnShipmentReturning` → kho nhận). Viết mới `ResolveOpenAnomalyKind` (đóng
  việc mở của một loại bất kỳ — chung, không thêm câu cứng thứ năm). Console: `ui/Button`, `ui/FormDialog`,
  `useWriteAction`, `navigator.clipboard` (như các nút chép có sẵn — kiểm `CopyButton` trong `ui/`).

## Soát thiết kế

- 5.1/5.2/5.3: cột, việc Cần xem ở `fulfillment` (chủ); không ghi bảng module khác; đơn chỉ đổi qua API order có sẵn.
- 5.4/5.5/5.6: một transaction, khóa đơn → vận đơn (ADR-46 nhóm 7 → 8, `lockForCancel`) ở yêu cầu hoàn, "Đã nhắn",
  đường hủy đơn (consumer `order.cancel_requested`); nhánh nhắn tay không gọi mạng, không lệnh.
- 5.7: bảng có RLS sẵn, mọi câu trong WithTenant/WriteTx. 5.8: không net/http trong module. 5.9: op mới có
  `x-permission: fulfillment.cancel` + IdempotencyKey, audit `fulfillment.shipment.return_messaged`.
- 5.10, 5.11: không áp dụng (không Valkey, không thư viện mới). 5.12: theo mẫu RequestReturn (Task 622).
- 6.1: hai người bấm "Đã nhắn" cùng lúc → khóa dòng vận đơn; người sau thấy `messaged` → trả vận đơn, không ghi đè
  người/lúc đầu. Yêu cầu hoàn trùng → `ErrReturnRequested` (to_message/messaged tính là đang có yêu cầu).
- 6.2: Idempotency-Key ở hai op; consumer hủy đơn chạy lại → thấy yêu cầu đã có → không làm gì.
- 6.3: thứ tự khóa như trên; ApplyTracking đã khóa đơn → vận đơn trước khi đọc yêu cầu hoàn.
- 6.4–6.9: không áp dụng (không hàng đợi mới, không gọi ngoài, không lịch).
- 6.10: tiền: không thêm bút toán; test chứng minh phí hoàn hãng báo không vào sổ COD.
- 6.11–6.13: không áp dụng (không cache, không tệp, không đếm).

## Quyết định thay chủ shop

- QĐ-630-1 (cơ chế theo hãng): `Capabilities.ReturnByMessage` (SPX true) thay vì if theo tên hãng. Yêu cầu hoàn với hãng
  này: có phiếu 4.5 đang mở (Cần xem `carrier_ticket` mở) → giữ 1.12 như Task 622; không → `return_request =
  to_message`, việc Cần xem `return_message` ("nhắn nhóm hãng"), không lệnh, không gọi mạng. "Đã nhắn SPX" →
  `messaged` + người, lúc; đóng việc nhắc. Hãng báo đang hoàn (6001) mà chưa bấm "Đã nhắn" → tự đóng việc nhắc
  (`carrier_returning`). Phương án khác: cấu hình theo tài khoản hãng (cần màn cấu hình mới) — bỏ, thỏa thuận là của hãng.
- QĐ-630-1b (hủy đơn từ màn đơn khi vận đơn đang đi): hãng `ReturnByMessage`, vận đơn `shipping`/`delivery_failed` →
  thay việc `cancel_conflict` bằng yêu cầu hoàn nhắn tay như trên (đơn ở "Đang hủy" `cancel_requested` tới khi hãng báo
  hoàn → về luồng hoàn có sẵn; giao thành công → đơn "Đã giao" + Cần xem). Vận đơn đang có phiếu 4.5 mở (Cần xem
  `carrier_ticket`) → đường này ghi lệnh 1.12 như nút trên thẻ (QĐ-630-1). Hãng khác: giữ `cancel_conflict`.
- QĐ-630-2 (kết quả cuối của đơn): "Hoàn" (`returned`), không "Đã hủy" — đúng CS-30/11-1 mục (h) chủ shop đã chốt
  30/11 và luồng có sẵn: hàng đã rời kho, có hành trình, có phiếu hoàn; doanh thu không tính đơn hoàn; tỉ lệ hoàn của
  khách tính đơn này (khách hủy lúc hàng đang đi gây chi phí như hoàn); đối soát COD: vận đơn hoàn không thu tiền
  (expected đảo bằng returned như mọi vận đơn hoàn). Không đổi mã.
- QĐ-630-3 (phí hoàn/hủy SPX = 0): CRM vốn không trừ `return_fee_actual` vào sổ COD (phí chỉ vào sổ qua dòng bảng kê);
  SPX không có bảng kê (CS-30/11-1 d) → không có khoản lệch. Phí hoàn SPX báo (2.2) vẫn lưu để tra, KHÔNG hiện trên
  màn (tránh nhân viên hiểu nhầm là bị trừ); ghi vào `docs/carriers/spx.md`: thỏa thuận miễn phí, kế toán không nhập
  phí hoàn/hủy SPX vào bảng kê `elimaz_v1`. Phương án khác: hiện "SPX báo phí hoàn X đ — được miễn" (cần mockup).
- QĐ-630-4 (giao sau yêu cầu hoàn): hãng báo đã giao (4001, cả giao một phần) khi vận đơn có yêu cầu hoàn
  (pending/accepted/to_message/messaged) → việc Cần xem `delivered_after_return` (đơn vẫn theo hãng: "Đã giao", tiền
  thu hộ như thường); việc nhắc `return_message` còn mở thì đóng (`delivered`); nhân viên liên hệ khách/hãng. Nhân viên
  ghi giao một phần (`RecordPartialDelivery`) cũng đi đường này. Áp mọi hãng (chỉ có yêu cầu hoàn khi hãng hỗ trợ).
- QĐ-630-5 (màn, không mockup riêng): băng trạng thái dùng lớp `box` có sẵn trên thẻ vận đơn, nội dung tin trong khối
  chữ nhỏ, hai nút `ui/Button` "Chép nội dung" và "Đã nhắn SPX" (tên hãng lấy từ thẻ). Chỉ thành phần, màu, cỡ chữ có
  sẵn. Việc sau: chủ shop xem câu chữ trên dev.

## Bằng chứng

Lệnh lẻ trên máy (DB chung crm-shared cổng 5600):
`go test -race -count=1 -run '^(TestReturnByMessage_.*|TestReturnRequest_.*|TestCancel_AfterPickup|TestCancel_VC12RejectedPickedUp|TestReturnReceived_TD02|TestPartialDelivery_TD09)$' ./internal/modules/fulfillment/`
→ `ok elimaz.com.vn/crm/internal/modules/fulfillment 4.180s` (gọi là "lệnh F" ở bảng).

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Hãng nhắn nhóm: yêu cầu hoàn không gọi hãng, không lệnh; to_message + lý do + việc nhắc return_message; yêu cầu lần hai → ErrReturnRequested | `TestReturnByMessage_Flow` (fulfillment) | lệnh F | ok |
| Đã nhắn: messaged, người = nhân viên, có lúc; đóng việc nhắc (resolution messaged); bấm lần hai không đổi mốc | `TestReturnByMessage_Flow` | lệnh F | ok |
| 6001 → đang hoàn (phiếu hoàn hãng, đơn confirmed) → 6003 → kho nhận → đơn "Hoàn", tồn vA 5, vB 10 | `TestReturnByMessage_Flow` (`returningIs`, `receiveQty`, `orderIs(returned)`, `stockAll`) | lệnh F | ok |
| Tiền: phí hoàn hãng báo 32.000 chỉ lưu; mọi shipment.status_changed qua cash.Consumer → số dư COD đều 0, không bút toán fee/adjustment | `TestReturnByMessage_Flow` (`ledgerIgnoresReturnFee`) | lệnh F | ok |
| Chưa bấm Đã nhắn mà hãng báo đang hoàn → việc nhắc tự đóng (carrier_returning); Đã nhắn lúc đó → ErrReturnNotAllowed | `TestReturnByMessage_ReturningClosesReminder` | lệnh F | ok |
| Giao thành công sau yêu cầu hoàn (to_message; accepted của 1.12) → Cần xem delivered_after_return kèm trạng thái yêu cầu, đơn "Đã giao", needs_review | `TestReturnByMessage_DeliveredAfterRequest` (2 ca con) | lệnh F | ok |
| Giao sau yêu cầu nhắn nhóm: việc nhắc return_message đóng (delivered); nhân viên ghi giao một phần sau yêu cầu → delivered_after_return mở, việc nhắc đóng (reviewer lượt 1) | `TestReturnByMessage_DeliveredAfterRequest/nhắn_nhóm`, `/nhắn_nhóm,_nhân_viên_ghi_giao_một_phần` | `go test -race -count=1 -run '^(TestReturnByMessage_.*\|TestPartialDelivery_TD09\|TestReturnRequest_Accepted)$' ./internal/modules/fulfillment/` | `ok … 3.077s` |
| Giao bình thường → không có delivered_after_return | `TestReturnByMessage_DeliveredWithoutRequest` | lệnh F | ok |
| Phiếu 4.5 đang mở → vận đơn báo returnByMessage = false (màn nói đúng đường 1.12), vẫn 1.12 (pending, 1 lệnh, hãng nhận, không việc nhắc); Đã nhắn lúc đó → ErrReturnNotAllowed (reviewer lượt 2: `go test -race -count=1 -run '^(TestReturnByMessage_.*\|TestReturnRequest_.*)$'` → `ok … 5.146s`) | `TestReturnByMessage_OpenTicketUsesAPI` | lệnh F | ok |
| Hủy đơn khi đang đi: hãng nhắn nhóm → to_message + nhắc, không cancel_conflict, không lệnh; giao lại sự kiện không mở việc thứ hai; hãng khác → cancel_conflict như cũ | `TestReturnByMessage_OrderCancel` | lệnh F | ok |
| Từ chối: Đã nhắn khi chưa yêu cầu → ErrReturnNotAllowed; lý do 201 ký tự → ErrShipInvalid | `TestReturnByMessage_Refusals` | lệnh F | ok |
| Hãng khác / luồng 1.12 Task 622 không đổi | `TestReturnRequest_Accepted`, `_Failures`, `_NotAllowed`, `_StaleJobIgnored`, `TestCancel_AfterPickup`, `TestCancel_VC12RejectedPickedUp` | lệnh F | ok |
| HTTP: thân reason; returnMessage to_message (không returnRequest), không lệnh; messaged hai lần cùng khóa cùng thân, có tên người; 1 audit return_messaged; Đã nhắn khi chưa yêu cầu → 409 | `TestMarkShipmentReturnMessagedAPI`, `TestRequestShipmentReturnAPI` (httpapi) | `go test -count=1 -run '^(TestMarkShipmentReturnMessagedAPI\|TestRequestShipmentReturnAPI)$' ./internal/httpapi/` | `ok elimaz.com.vn/crm/internal/httpapi 1.232s` |
| SPX khai ReturnByMessage | `TestReturnToSender` (spx) | `go test -count=1 -run '^TestReturnToSender$' ./internal/adapters/carrier/spx/` | `ok … 2.477s` |
| Nhãn Cần xem 2 loại mới; return_message không đóng bằng "Đã xử lý" | `TestLabel_EveryKind`, `TestLabel_UnknownAndResolvable` (lists) | `go test -count=1 ./internal/modules/fulfillment/internal/lists/` | `ok … 0.519s` |
| Console: hộp xác nhận nhắn nhóm (không nói phí hoàn) gửi reason đã bỏ khoảng trắng; băng chờ hoàn có nội dung tin (mã SPX, mã đơn, lý do), Chép nội dung chép đúng tin; lý do lấy từ lý do hủy đơn + ghi chú; Đã nhắn POST có Idempotency-Key; đã nhắn hiện ai, lúc, hết nút; thiếu quyền nút mờ | `ShipmentCard.test.tsx` describe "SPX khách hủy khi hàng đang đi: nhắn nhóm hãng (Task 630)" (6 ca) | `npx vitest run src/screens/shipping/ src/screens/ops-lists/ src/app/errors.test.ts` | `Tests 156 passed (156)` |
| Console: chờ nhắn mà vận đơn đã returning/returned/delivered → không băng, không nút Đã nhắn (máy chủ 409) (reviewer lượt 1) | `ShipmentCard.test.tsx` `it.each` "chờ nhắn mà vận đơn đã %s" (3 ca) | `npx vitest run src/screens/shipping/ src/screens/ops-lists/` | `Tests 142 passed (142)` |
| Console: nhãn Cần xem mới, nút "Mở đơn để nhắn hãng", không "Đã xử lý" | `opsRules.test.ts` | như trên | passed |
| Hợp đồng không phá | apicheck | `make oasdiff` | không dòng CHƯA DUYỆT |
| Cổng tĩnh + toàn bộ test (migration có DROP CONSTRAINT → chạy ALL) | ci-task | ci-task.sh | lượt 1: cổng tĩnh đỏ (nolintlint ×3; jscpd ×2 → gộp `lockReturn`, `Resolvable` dùng `slices.Contains`; prettier `shipmentRules.ts`), test xanh. Lượt 2: `REMOTE-TEST XANH https://github.com/quyenld37/elimaz-crm/actions/runs/46598984810`, `CI-TASK XANH (từ xa trên github, so với điểm tách nhánh 57cc8549…)`. Sau sửa theo reviewer lượt 1: lượt 3 đỏ jscpd (dựng test lặp trong `return_by_message_test.go` → `pickedUpByMessage`, `chatRequested`), test xanh; lượt 4: `REMOTE-TEST XANH https://github.com/quyenld37/elimaz-crm/actions/runs/46602945189`, `CI-TASK XANH` |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- Brief: "đánh dấu vận đơn Chờ hoàn" — trạng thái nhắn nhóm trả ở trường mới `Shipment.returnMessage` thay vì thêm giá
  trị vào enum `returnRequest` (thêm enum ở phần trả về = phá vỡ theo oasdiff). Trong DB vẫn một cột `return_request`.
- Thêm `returnMessagedByName` (tên người bấm "Đã nhắn") để màn hiện "ai" — brief yêu cầu ai, lúc nào.
- Màn "Cần xem": dòng `return_message` có nút "Mở đơn để nhắn hãng" thay "Đã xử lý" (việc đóng bằng Đã nhắn).

## Việc phát hiện thêm

- Có sẵn trước task: màn "Cần xem" vẫn hiện "Đã xử lý" cho `manual_cancel`, `in_doubt_cancel` dù máy chủ không cho đóng
  (`Resolvable` false) — không sửa (ngoài phạm vi).
- Đơn hủy từ màn đơn khi hàng đang đi (hãng nhắn nhóm) ở "Đang hủy" tới khi hãng báo hoàn/giao (luồng có sẵn đưa về
  confirmed rồi đi tiếp). Chủ shop xem câu chữ tin nhắn mẫu ("Shop ELIMAZ nhờ SPX hoàn đơn …") trên dev.

- Hộp hủy đơn `don/CancelDialog.tsx` vẫn nói chung "hãng từ chối thì đơn quay lại Đã xác nhận" cho mọi đơn đã gửi; với
  SPX đang đi, đơn thành yêu cầu hoàn nhắn nhóm (QĐ-630-1b). Câu chữ hộp đó: việc sau (ngoài tệp đã đổi).
- Câu băng "Đã nhắn … chờ hãng chuyển hoàn" vẫn hiện khi vận đơn đã giao (không nút gửi; như băng `accepted` của Task
  622) — chủ shop xem có muốn đổi câu theo trạng thái.

## E2E viết sẵn, chưa chạy

(không có — CRM nội bộ không Playwright; đủ ca ở test gói fulfillment, httpapi, vitest)

## Reviewer

Lượt 1 (hai reviewer song song trên phần đã stage):
- Backend: CẦN SỬA — (1) việc nhắc `return_message` kẹt mở khi hãng vẫn giao (không đường nào đóng được, needs_review luôn
  true); (2) giao một phần do nhân viên ghi không mở `delivered_after_return` dù QĐ-630-4 nói có. Đã sửa:
  `deliveredAfterReturn` đóng việc nhắc (`delivered`) và được gọi cả ở `deliverPartial`; test thêm ca con. Ghi chú đã xử
  lý: QĐ-630-1b ghi rõ ca phiếu 4.5 mở.
- Màn hình (đã đọc hết `ReturnMessageBox.tsx`, `ReturnRequestDialog.tsx`, `ShipmentCard.tsx`, `shipmentRules.ts`,
  `opsRules.ts`, `ReviewPage.tsx`; phần mới của `ShipmentCard.test.tsx`, `opsRules.test.ts`): CẦN SỬA — băng "Chờ hoàn"
  và nút "Đã nhắn" vẫn hiện khi vận đơn đã hoàn/đã giao (máy chủ trả 409). Đã sửa: chỉ vẽ khi `shipping`/`delivery_failed`
  + 3 ca vitest; dọn `navigator.clipboard` sau test.

Lượt 2: backend ĐẠT (hai lỗi lượt 1 sửa đúng; ghi chú: nhánh hủy đơn + phiếu 4.5 mở dùng chung `returnByMessage`, rủi
ro thấp). Màn hình CẦN SỬA (đã đọc hết `ReturnMessageBox.tsx`, `ReturnRequestDialog.tsx`, `ShipmentCard.tsx`,
`shipmentRules.ts`; phần đổi của `opsRules.ts`, `ReviewPage.tsx`, khối test mới): (1) `Shipment.returnByMessage` chỉ
theo capability trong khi đường ghi xét phiếu 4.5 mở → hộp nói "nhắn nhóm" mà thực tế gửi 1.12; (2) ô lý do hiện ở
đường 1.12 dù lý do không gửi hãng. Đã sửa: `withReturn` tính `ReturnByMessage` bằng chính `returnByMessage` (xét
phiếu mở) + câu kiểm ở `TestReturnByMessage_OpenTicketUsesAPI`; ô lý do chỉ hiện khi nhắn nhóm + câu kiểm vitest.

Lượt 3 (toàn bộ phần đã stage, đọc hết `ReturnMessageBox.tsx`, `ReturnRequestDialog.tsx`, `ShipmentCard.tsx`,
`shipmentRules.ts`, `opsRules.ts`, `ReviewPage.tsx`, khối test mới; máy chủ: `handlers_shipment*.go`,
`return_request_command.go`, `apply_effects.go`, `area_partial.go`, `area_cancel.go`, migration, sqlc, openapi): ĐẠT —
hai lỗi lượt 2 sửa đúng, không phát hiện phải sửa. Ghi chú: mục Ảnh hưởng nên nêu `internal/lists/review.go` (2 nhãn,
`Resolvable` thêm `return_message`) — đã có ở bảng bằng chứng; băng "Đã nhắn" khi vận đơn đã giao (đã ở Việc phát hiện
thêm).

Kết luận: ĐẠT
