# Task 681 — Sửa đơn web có mã không giảm thừa

Yêu cầu: `docs/yeu-cau/2026-12-05-sua-don-web-co-ma.md` (chủ shop OK 05/12/2026, phương án A). Cỡ việc: vừa, vùng tiền
và đơn.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không ký hiệu xuất nào của module đổi. Mã sinh nội bộ order:
  `store.SetOrderItemWebCampaignParams` thêm `NoCoupon` (1 chỗ gọi, `web.go`); câu mới `store.NoCouponItemIDs` (1 chỗ
  gọi, `edit.go`). Hàm không xuất: `editRun.applyCoupon` đổi chữ ký (1 chỗ gọi, `run`); tách `editRun.changeCoupon` (nhánh
  đổi mã, giữ nguyên thân, để qua gocognit); thêm `editRun.couponBase`, `noCouponItems`.
- Gói phụ thuộc ngược (go list): 13 gói nhập `internal/modules/order`; không gói nào dùng trường mới.
- Operation OpenAPI bị chạm, oasdiff: không (openapi.yaml không đổi).
- Chỗ dùng trên màn hình: không đổi màn hình. Màn Lên đơn → Sửa đơn web có mã gọi API sửa đơn như cũ, nhận tiền mới.
- Câu sqlc, bảng, pha migration: `queries/ord/items.sql` thêm câu NoCouponItemIDs (ListOrderItems không đổi, để test
  dựng lược đồ cũ vẫn đọc được đơn); `queries/ord/web_orders.sql`
  SetOrderItemWebCampaign ghi thêm cột. Bảng `ord.order_items` thêm `no_coupon boolean NOT NULL DEFAULT false`
  (migration `0753`, pha mở rộng: thêm cột, GRANT UPDATE cột, điền đơn cũ qua view `promotion.web_campaigns_v`).
  `models.go` của mọi gói store đổi vì sqlc sinh lại kiểu `OrdOrderItem` (chỉ thêm trường).
- Test sẽ chạy: `go test -race ./internal/modules/order/...` (cả gói: vùng rủi ro cao), cổng kiểm ci-task.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` không có hàm nền mã; trong
  module order có `couponBases` (webquote.go) và `pricing.Allocate`, đúng hai hàm lúc tạo đơn web dùng
  (`create_coupon.go`). `promotion.Detach` (trả lượt), `promotion.Reprice` (tính lại, có trần), `AddNote` (ghi chú
  đơn). Test: helper có sẵn của `web_test.go`, `edit_test.go`, `returns_test.go`, `shiphooks_test.go`; chạy lại đoạn
  điền của migration theo mẫu `catalog/variant_order_test.go` (TestVariantPositionBackfill).
- Dùng lại / viết mới vì: dùng lại toàn bộ; chỉ viết mới `editRun.couponBase` (chọn dòng được áp theo cờ đã lưu, khác
  lúc tạo đọc từ báo giá) và migration.

## Soát thiết kế

Mục 5:
- 5.1, 5.2: cờ thuộc dòng đơn → bảng `ord.order_items` của order; chỉ order ghi.
- 5.3: migration đọc cài đặt chiến dịch qua view công bố `promotion.web_campaigns_v`, không đọc bảng promotion.
- 5.4: gỡ mã, trả lượt, ghi chú cùng transaction sửa đơn (`promotion.Detach` là public API).
- 5.5, 5.6: không áp dụng: không có việc sau commit, không gọi ra ngoài.
- 5.7: test chạy trong tenant; migration điền từng tenant với `set_config(..., true)` (RLS ép cả chủ bảng); không bảng mới.
- 5.8: không chạm HTTP. 5.9: không có đường ghi mới. 5.10, 5.11: không áp dụng.
- 5.12: theo đường ghi sửa đơn có sẵn (`edit.go`), lỗi bọc một lần.

Mục 6:
- 6.1: đơn khóa FOR UPDATE và kiểm version như cũ; không đường mới. 6.2: không áp dụng (sửa đơn có version).
- 6.3: thứ tự khóa không đổi: Detach/Reprice khóa dòng mã (nhóm 10) như nhánh cũ; ghi chú chèn dòng mới của đơn đã khóa.
- 6.4, 6.5, 6.9: không đổi. 6.6–6.8: không áp dụng (không việc nền, không gọi ngoài).
- 6.10: tiền `int64`; phần chia mã bằng `pricing.Allocate` (Σ = mã, 0 ≤ phần ≤ nền dòng); test kiểm Σ phần chia = mã và
  net = gộp − giảm dòng − phần chia cho mọi dòng.
- 6.11: TestEdit_Invariants (rapid) chạy lại qua; chưa có rapid riêng cho đơn web có dòng cấm mã (Việc phát hiện thêm).
- 6.12: ghi chú chỉ có mã giảm giá, không dữ liệu cá nhân. 6.13: không đổi quyền.

## Giao diện

không áp dụng (không chạm `console/src`).

## Bằng chứng

Lệnh A: `go test -race -run 'TestEditWebCoupon|TestEdit_|TestCreateFromWeb|TestReturnItemsQty' -v ./internal/modules/order/`
(máy, PostgreSQL dev 5442). Lệnh B: `go test -race ./internal/modules/order/...` (máy). Lệnh C: cổng ci-task, run GitHub
47552945601.

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Ca 1: B lên 2 → mã 40.000, tổng 710.000, A không gánh mã | TestEditWebCoupon_Ca1_MoreB | A | trước khi sửa: `mã 75000 (mong 40000), tiền hàng 675000 (mong 710000)`; sau: `--- PASS` |
| Ca 2: thêm C 300.000 → mã 50.000, tổng 800.000 | TestEditWebCoupon_Ca2_AddC | A | trước: `mã 85000 (mong 50000)`; sau: `--- PASS` |
| Ca 3: A lên 2 → mã 20.000, tổng 880.000 | TestEditWebCoupon_Ca3_MoreA | A | trước: `mã 90000 (mong 20000)`; sau: `--- PASS` |
| Ca 4: trần 30.000, B lên 2 → mã 30.000 | TestEditWebCoupon_Ca4_Cap | A | trước: `áo A (cấm mã) gánh 14000 của mã`; sau: `--- PASS` |
| Ca 5: sau ca 1 trả A → hoàn 350.000 | TestEditWebCoupon_Ca5_ReturnA | A | trước: `hoàn trả A: 315000, mong 350.000`; sau: `--- PASS` |
| Ca 6: sau ca 1 trả 1 B → hoàn 180.000 | TestEditWebCoupon_Ca6_ReturnOneB | A | `--- PASS` (trước khi sửa cũng ra 180.000 do trùng số: phần chia sai 75.000 × 400/750 = 40.000 cho 2 B) |
| Ca 7: áp GIAM10 lúc sửa → 20.000 | TestEditWebCoupon_Ca7_AddCode | A | trước: `mã 55000 (mong 20000)`; sau: `--- PASS` |
| Ca 8: chỉ còn A → gỡ mã, trả lượt, ghi chú | TestEditWebCoupon_Ca8_OnlyA | A | trước: `còn 1 lượt mã active`, `lượt dùng mã chưa trả: 1`, `ghi chú gỡ mã: 0`; sau: `--- PASS` |
| Ca 9: đơn web không dòng cấm mã → như cũ (mã 75.000); đơn tay như cũ | TestEditWebCoupon_Ca9_NoBlockedLines; TestEdit_Coupon | A | `--- PASS` cả hai |
| Đơn cũ điền cờ theo cài đặt hiện tại (câu hỏi 3) | TestEditWebCoupon_BackfillOldOrders | A | trước: `column "no_coupon" ... does not exist`; sau: `--- PASS` |
| Không vỡ test lược đồ cũ, sửa đơn, tạo đơn web | cả gói order | A, B | `ok elimaz.com.vn/crm/internal/modules/order 144.452s` |
| Cổng kiểm đầy đủ | lint, kiến trúc, toàn bộ test | C | `static: success`; `ok .../internal/modules/order 298.415s`; đỏ duy nhất `FAIL elimaz.com.vn/crm/tests/deploy` (10 test TestPool_*/TestMergeTest_*, đỏ sẵn trên main, xem Việc phát hiện thêm) |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

- Màn Sửa đơn không tự nhân giảm chiến dịch khi đổi số lượng dòng chiến dịch (`OrderForm.tsx` giữ số giảm dòng đã
  nhập): ca 3 ra tổng 880.000 khi nhân viên gõ lại giảm 300.000 cho 2 áo. Test gửi đúng 300.000. Chủ shop quyết có sửa
  màn hình không (ngoài phạm vi "không đổi màn hình").
- Dòng đơn web thuộc chiến dịch cấm mã đã **xóa** trước bản này không được đánh dấu (view công bố bỏ chiến dịch đã
  xóa): sửa các đơn đó vẫn tính như cũ.
- Chưa có test sinh ngẫu nhiên (rapid) cho sửa đơn web có dòng cấm mã; 10 ca cố định đang phủ.
- Đơn cũ đã bị giảm thừa do sửa trước bản này: chưa lập danh sách (cần chạy trên máy chủ, chưa có OK).
- `tests/deploy` đỏ sẵn trên `main` (không do task này; nhánh không đổi `tests/`, `scripts/`): 10 test `TestPool_*`,
  `TestMergeTest_*` mong bể blacksmith/ubicloud mà `pool.py` đã tắt mặc định ("chỉ GitHub", 05/12). Chạy ở máy:
  `go test ./tests/deploy/ -run 'TestPool_FastestFreeFirst|TestPool_SlotsOverride'` → FAIL `chọn "github", muốn
  "ubicloud"`. Phiên điều phối sửa test hoặc pool.
## Dừng để hỏi

Cổng commit không thấy dấu duyệt dù reviewer (opus) kết luận `## Kết luận: ĐẠT` ba lần cho cùng mã băm phần đã stage
`9da343eb2a1970c4987596d9a3617bda32feabc5`. Nhật ký `.git/worktrees/task-681/crm-review/log` ghi cả ba lần
`verdict=KHONG msg_chars=0`: hook SubagentStop (`review_stamp.py`) đọc được 0 ký tự, vì reviewer trả báo cáo qua kênh
hand-back của agent con (lần ba đã nhờ viết thêm văn bản thường, vẫn 0). Không sửa hook, không vượt cổng. Chờ phiên điều
phối hoặc chủ shop: sửa hook đọc được báo cáo hand-back, hoặc cho cách commit khác. Mọi phần khác đã xong và đã stage.

Đã giải quyết 06/12/2026: phiên điều phối sửa `review_stamp.py` (đọc báo cáo hand-back) và `stamp_check.py` trên `main`
(a84aea06); chạy lại reviewer rồi commit.

## Reviewer

Kết luận: ĐẠT (agent `reviewer`, model opus, Open Code Review chế độ ủy quyền, 06/12/2026). Soát 26/26 tệp đã stage:
phần chia mã không vượt nền (Allocate không panic), có giảm cấp đơn thì Σ phần chia = giảm cấp đơn + mã, thứ tự khóa
ADR-46 không đổi, chạy lại trong RetryTx an toàn, migration đúng pha mở rộng và chỉ đọc view công bố. Phát hiện phải
sửa: không có. Ghi chú không bắt buộc (không sửa, chủ shop quyết):
1. Đơn **cũ** được điền cờ: sửa chỉ địa chỉ/ghi chú giao vẫn tính lại mã; nếu chiến dịch đổi từ "cho áp mã" sang "cấm
   mã" sau lúc đặt, mã có thể giảm bớt hoặc bị gỡ khi chỉ sửa địa chỉ. Đúng với đề xuất "đơn cũ theo cài đặt hiện tại"
   đã duyệt; muốn chặn thì chỉ tính lại khi dòng hoặc giảm cấp đơn đổi (ước 5 dòng + 1 test).
2. Nhánh đơn web có thêm giảm cấp đơn chưa có test riêng (reviewer tính tay thấy đúng).
3. Ca 6 qua cả trước bản sửa vì trùng số (đã ghi ở bảng bằng chứng).
4. Đơn web tạo bằng bản cũ trong khe giữa lúc chạy migration và lúc mã mới chạy giữ `no_coupon = false`; đoạn điền
   chạy lại an toàn (`NOT i.no_coupon`) nếu deploy không làm cùng lúc.
