# Task 693 — Luồng xử lý đơn theo bước (bản 2)

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

Yêu cầu: `docs/yeu-cau/2026-12-14-luong-xu-ly-don.md` (15 ca). Mockup: `docs/mockups/ux-1412/luong-don.html` bản 2, chủ shop
chốt 14/12/2026 ("okay ra soát kĩ rồi xử lý toàn bộ luồng"). Nền: Task 684, 690 (BulkBar, WorkPanel, OrderQuickView).

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): `orderview.GroupLabels` (đổi nội dung: `awaiting_pickup` từ nhóm ship sang pack; chỗ gọi ngoài gói: `httpapi/handlers_counts.go` duy nhất, qua `GroupOf` thì không ai gọi ngoài gói); mới `orderview.PackStep`, `PackSteps`, `PackStepOf`; `queries.OrderFilter.PackStep`, `queries.OrderCountsResult.PackSteps/ToPackUnprinted`, `queries.OrderListRow.ResendNeeded` (trường mới, bên dùng cũ không đổi).
- Gói phụ thuộc ngược (go list): `orderview` được nhập bởi httpapi, httpapi/web, modules/order, modules/order/internal/state, modules/reporting, queries, queries/weborders — chỉ httpapi đọc `GroupLabels`; nhãn (`Label`) không đổi nên các gói kia không đổi hành vi.
- Operation OpenAPI bị chạm, oasdiff: `listOrders` thêm tham số tùy chọn `packStep`; `countOrders` thêm `packSteps`, `toPackUnprinted` (tùy chọn); `OrderListItem.resendNeeded` (tùy chọn); schema mới `OrderPackStep`. Chỉ thêm, không thu hẹp.
- Chỗ dùng trên màn hình: `screens/don/OrderList.tsx` (ô con, thanh nút theo tab, luật chọn, hủy vận đơn hàng loạt), `screens/don/labels.ts` (`rowChip`, `PACK_STEP_TEXT`; người gọi `rowChip`: OrderList, OrderQuickView, OrderDetail, DuplicatePairs — chỉ OrderList truyền trường mới), `screens/warehouse/ShipmentsToPackPage.tsx` (luật chọn), `ui/WorkPanel.tsx` (`usePickQueue` mới), `ui/BulkBar.tsx` (variant primary), `qa/check-ui.ts` (CRM_QA_CLICK bấm được tab).
- Câu sqlc, bảng, pha migration: không có; SQL dựng lúc chạy ở `orders_dynsql.go`, `order_counts_dynsql.go` (câu con có index `shipments_order_created`).
- Test sẽ chạy: `go test ./internal/queries/...`, `go test -run 'Order|Count|Nhanh' ./internal/httpapi/`, `npx vitest run src/screens src/ui`, tsc, eslint, check-ui /don.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` (orderview, queries), `OrderLabelCond` (dựng điều kiện ô con từ điều kiện nhãn, không viết SQL mới cho nhãn), bộ lọc `LabelPrinted` có sẵn (lọc "Chưa in nhãn"), `ui/BulkBar` `more`/`variant`, `useWriteAction`, `BulkReportView`, `pickingAction`.
- Dùng lại / viết mới vì: ô con suy từ ba trục (`PackStepOf` gọi `Label`, `GroupOf`) nên không có trạng thái mới; số đếm cộng trong vòng đọc sẵn của `OrderCounts` (thêm một cột nhóm). `usePickQueue` viết mới trong `ui/` vì hai màn (Đơn, Kho) cùng luật "một chỗ bấm"; màn Kho giữ phần chọn có trần 200 dòng của nó, chỉ áp luật mở/đóng khung.

## Soát thiết kế

Mục 5 (khớp kiến trúc): 5.1–5.12 — đọc nằm trong `internal/queries` (gói đọc), SQL dựng lúc chạy chỉ ở `*_dynsql.go` có test trên PostgreSQL thật (`order_pack_steps_dynsql_test.go`, kế hoạch không Seq Scan `TestOrderListPlans`/`TestOrderCountPlans` qua); ô lạ → `ErrInvalidOrderFilter` → 400 (một chỗ đổi lỗi có sẵn); handler mỏng; client sinh; mọi ghi qua `useWriteAction` (Idempotency-Key mỗi vận đơn). Không thêm quyền, route, bảng; quyền hủy vận đơn vẫn máy chủ kiểm từng vận đơn (`fulfillment.cancel` ở kho).
Mục 6 (đồng thời): không áp dụng cho đọc; hủy vận đơn hàng loạt gọi lệnh có sẵn tuần tự từng vận đơn, mỗi lần một khóa, kết quả từng đơn ở khung kết quả (không tự gửi lại).

## Giao diện

- Loại: M: mockup `docs/mockups/ux-1412/luong-don.html` bản 2, chủ shop chốt 14/12/2026.
- Việc chính: tab Đóng gói 3 ô con có số (Chưa gửi hãng → Chờ đóng gói → Chờ SPX lấy) + lọc "Chưa in nhãn"; thanh chọn nhiều theo tab/ô (một nút chính, còn lại vào ⋯); tab chỉ để xem không có ô tích; một chỗ bấm (1 đơn → khung, từ 2 → thanh); chip "Cần gửi lại", "Chưa in nhãn", "Đã in nhãn", "Đã đóng gói"; hủy vận đơn hàng loạt có hỏi lại + lý do.
- Bớt: nút Gửi SPX/In nhãn/Đã đóng gói/In phiếu nhặt ở tab không liên quan; "Giao cho…" khỏi hàng nút chính; ô tích ở 5 tab xem; nhãn con của nhóm Đóng gói (thay bằng ô con).
- Ảnh trước/sau: sau `docs/tasks/anh-693/dong-goi-1512.png`, `dong-goi-390.png` (check-ui, hồ sơ thường).
- check-ui: /don bấm tab Đóng gói, 1512 và 390 × thuong, ten120: 1512 không lỗi; 390 báo khung cuộn ngang của thanh tab (có từ trước) và hàng ô con (cùng kiểu cuộn ngang của hàng nhãn con có sẵn).
- impeccable: critique một lượt trong phiên trên ảnh check-ui theo DESIGN.md và mockup: khớp bố cục bản 2; 0 lỗi nặng; nhẹ: hàng ô con cuộn ngang ở 390 (như hàng nhãn con cũ).

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Ca 1, 2, 3, 4, 5: ô con suy từ ba trục (đơn đã lấy hàng không thuộc ô nào, sang nhóm Đang chuyển); Chờ thu gom thuộc Đóng gói | `orderview` › `TestPackStepOf`, `TestPackStepOf_MatchesGroup`, `TestGroups_CoverLabels` | `go test ./internal/queries/orderview/` | ok |
| Ca 1–3, 6, 13: đếm từng ô = số dòng danh sách lọc ô đó; chưa in nhãn; ResendNeeded; ô lạ lỗi | `TestOrderPackSteps` | `go test ./internal/queries/` | ok (cả gói) |
| Kế hoạch truy vấn không Seq Scan sau khi thêm câu con | `TestOrderListPlans`, `TestOrderCountPlans` | như trên | ok |
| HTTP: nhãn con nhóm pack/ship, packSteps đúng thứ tự cộng bằng nhóm, packStep lọc, ô lạ 400 | `TestOrderAPI_NhanhGroups` | `go test -run 'Order\|Count\|Nhanh' ./internal/httpapi/` | ok |
| Ca 7, 8, 9: một chỗ bấm | `WorkPanel.test.tsx` › usePickQueue (4 test); `OrderList.test.tsx` › "tích 1 đơn → mở khung…" | `npx vitest run src/ui src/screens/don` | qua |
| Ca 10, 11: nút theo tab/ô | `OrderList.test.tsx` › "ca 10, 1, 2…", 3 test "ca 11: …" | như trên | qua |
| Ca 12: tab xem không ô tích | "ca 12: tab chỉ để xem…" | như trên | qua |
| Ca 6, 11: ô con có số, mở ô đầu còn đơn, packStep, chip | "ca 1, 11: tab Đóng gói có 3 ô con…"; `labels.test.ts` › "Task 693: chip…" | như trên | qua |
| Ca 13: hủy vận đơn hàng loạt; yêu cầu hủy chờ hãng không báo "Đã hủy"; chip "Chờ hãng hủy" | "ca 13: hủy 2 vận đơn…", "ca 13: hãng xác nhận hủy ngay…", "dòng có vận đơn đang chờ hãng hủy…" | như trên | qua |
| Ca 14: gửi SPX bị từ chối một đơn (thiếu địa chỉ): khung kết quả ghi lý do, nút mã đơn, đơn ở lại Chưa gửi hãng; hãng chưa trả lời: không tự gửi lại | "ca 14 (SPX từ chối một đơn thiếu địa chỉ)…", "ca 14 (SPX không trả lời một đơn)…" | như trên | qua |
| Ca 15: hủy vận đơn khi hãng đã lấy hàng (409 shipment_not_cancellable): báo lý do, không đếm vào đã hủy / đã gửi yêu cầu hủy | "ca 15 (hủy vận đơn khi hãng đã lấy hàng)…" | như trên | qua |
| Màn Kho cùng luật chọn | `ShipmentsToPackPage.test.tsx` | `npx vitest run src/screens/warehouse` | thư mục warehouse 39 test qua |
| Không vỡ màn khác | cả `src/screens`, `src/ui` | `npx vitest run src/screens src/ui` (sau lần sửa cuối) | 241 tệp, 2890 test qua |
| Kiểu, lint, định dạng | — | `npx tsc --noEmit`, `npx eslint src/screens/don src/screens/warehouse src/ui`, prettier, gofmt, go vet | không lỗi |
| Cổng CI của task | — | `scripts/agent/ci-task.sh` | CI-TASK XANH, run 49346611560 (lần 1 run 49340034604 đỏ: lint funlen/gocognit 2 test, jscpd 2 đoạn test, 1 test Hộp chat lệch giờ qua nửa đêm; lần 2 run 49343264556 đỏ: jscpd 1 đoạn test — đã sửa hết) |

## Test bị xóa hoặc tắt

- `OrderList.test.tsx`: các test chọn lẫn trạng thái ở tab Tất cả ("ca 1, 2", "ca 9" hai test, "ca 15" phần một đơn, "Giao cho…" một đơn, D3 phần tích ô) viết lại theo luồng mới (tab Tất cả chỉ để xem; một đơn làm ở khung). Không test nào bị tắt.
- `ShipmentsToPackPage.test.tsx`: 3 test đổi chỗ "còn 1 đơn đã chọn ở thanh" thành "mở đơn đó ở khung".

## Khác kế hoạch

- Ca 10 bỏ "Hủy đơn" hàng loạt ở ⋯ tab Xác nhận: không có lệnh hủy nhiều đơn, hủy đơn trả hàng về kho nên giữ làm từng đơn ở khung (đã có). ⋯ chỉ có Giao cho….
- Ca 5 (đóng gói trước rồi gửi): chỉ hiển thị đúng ô; không thêm nút "Đã đóng gói" cho đơn chưa có vận đơn (máy chủ hiện chỉ cho đóng gói đơn chờ thu gom).
- Hủy vận đơn hàng loạt hỏi thêm ô "Lý do" (máy chủ bắt buộc lý do, mockup chưa vẽ). Hủy qua hãng có thể chỉ là yêu cầu (SPX tay, gọi hãng chạy nền): khung kết quả tách "Đã hủy" với "Đã gửi yêu cầu hủy, chờ hãng xác nhận"; đơn còn vận đơn chờ hủy hiện chip "Chờ hãng hủy" (mockup vẽ "Cần gửi lại" ngay, không đúng với máy chủ).

## Việc phát hiện thêm

- Hàng tab và hàng ô con cuộn ngang ở 390 (check-ui "soát"; cùng kiểu với hàng nhãn con cũ).
- `ResendNeeded` đúng cả khi vận đơn cũ bị hãng từ chối tạo (`create_rejected`); khung đơn hiện ghi chú riêng cho ca đó, chip danh sách vẫn "Cần gửi lại".
- "Chờ SPX lấy" gọi tên SPX; nếu sau này dùng tự giao/hãng khác thì đổi thành "Chờ hãng lấy".
- `usePickQueue.change(fn)`: `cur` là bản chọn lúc render. Nếu tích thêm đơn trong lúc "Đã đóng gói" đang chạy (bảng chưa khóa theo `pack.pending`, có từ trước) thì đơn mới tích bị bỏ chọn khi xong; không mất dữ liệu.

## Reviewer

Lần 2 (16/12, agent `reviewer` của dự án, model Opus, chạy trong phiên phụ mở ở worktree): CẦN SỬA, 2 phát hiện về bằng chứng: ca 14 trỏ nhầm test (thiếu test hãng từ chối kèm lý do), ca 15 không có test. Đã thêm 2 test "ca 14 (SPX từ chối một đơn thiếu địa chỉ)…" và "ca 15 (hủy vận đơn khi hãng đã lấy hàng)…", sửa bảng bằng chứng (thêm ca 4 vào dòng ô con). Ghi chú `usePickQueue.change` chép vào Việc phát hiện thêm.

Lần 1: Kết luận: ĐẠT sau khi sửa (agent `feature-dev:code-reviewer`, model Opus, đọc các tệp đổi; agent `reviewer` của dự án không có trong phiên này vì phiên mở ở thư mục gốc).

- Đã soát: SQL ô con khớp `PackStepOf` mọi tổ hợp trục (packing_status NOT NULL); số đếm = danh sách; câu con ResendNeeded lọc tenant, seller, đơn; ô lạ 400; OpenAPI chỉ thêm; `usePickQueue` không bao giờ có khung và thanh cùng lúc; quyền `fulfillment.cancel` khớp route; mỗi vận đơn một Idempotency-Key; màn Kho cùng luật, giữ trần 200.
- Phải sửa (đã sửa): hủy vận đơn hàng loạt báo "Đã hủy" khi máy chủ chỉ ghi yêu cầu hủy (SPX tay) → tách "Đã hủy" / "Đã gửi yêu cầu hủy, chờ hãng xác nhận", chip "Chờ hãng hủy", thêm 2 test. Bảng bằng chứng (ci-task, chạy lại cả bộ sau lần sửa cuối, số test màn Kho) và dòng duyệt của tệp yêu cầu đã cập nhật.
- Ghi chú không chặn: ResendNeeded cả với vận đơn bị hãng từ chối tạo (ghi ở Việc phát hiện thêm); bỏ "Hủy đơn" hàng loạt (ghi ở Khác kế hoạch, cần chủ shop OK).
