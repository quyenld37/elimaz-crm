# Bán tại quầy, phần máy chủ (việc A9): plan kỹ thuật

> **Cho phiên code:** mỗi mục "PR" là một nhánh và một pull request. Làm lần lượt, bước nào xong đánh dấu `- [x]`.
> Đọc trước: `luat-chung-3-module.md` (mục "Mọi PR máy chủ"), `docs/plan/kenh-ban.md` Phần A,
> `console/src/screens/quay/pendingApi.ts` (hợp đồng màn hình đang chờ). Tiến độ ghi ở `tien-do-cac-module-con-lai.md`.
> Tên hàm, số dòng lấy từ `main` ngày 30/12 (`ece730072`): trước khi code đọc lại, khác thì theo mã và ghi vào đây.

Trạng thái: **bản 1, 30/12/2026.** Chủ shop đã duyệt `docs/plan/kenh-ban.md` bản 2 và chốt giao diện A1 đến A8.

**Mục tiêu:** các màn bán tại quầy đang chạy bằng dữ liệu giả chạy được bằng máy chủ thật: mở ca, bán, trả, đổi, kết
ca; tồn, tiền, báo cáo, hồ sơ khách ra đúng số.

## Cách làm, tóm tắt

- **Hóa đơn quầy là một đơn hàng bình thường:** `channel = 'store'`, `order_type = 'ship'`, đi hết `new → confirmed →
  delivered` trong một transaction. Không thêm trạng thái, không thêm loại đơn. Nhờ vậy doanh thu, giá vốn, thống kê
  khách, phiếu trả dùng lại mã đang chạy.
- **Module mới `internal/modules/pos`, schema `pos`.** Nó giữ ca, chi phí trong ca, phần riêng của hóa đơn quầy (ca,
  khách đưa, tiền thừa) và điều phối lệnh bán, lệnh trả. `pos` được nhập `order`, `cash`, `customer`, `catalog`; không
  module nào nhập `pos` (`tests/arch/boundaries_test.go`). Không nhét vào `cash` vì lệnh bán phải khóa ca trước khách
  và đơn, trái vị trí nhóm 9 của `cash`.
- **Tồn đi đúng đường của đơn:** `inventory.Writer.Reserve` với `AllowNegative = false` → `StartTransitByItems` →
  `ConsumeByItems`, cùng transaction. Không thêm `doc_type`: giá vốn (`inventory.order_item_costs_v`) đọc theo
  reservation và `doc_type = 'order'`. Kiểu "Bán lẻ" ở Kho suy từ `channel` của đơn.
- **Tiền thu ghi vào `cash.payments`** bằng `cash.RecordPayment` (`cash`, `bank_transfer`, `exchange_credit`) lúc đơn
  còn `confirmed`, rồi mới chuyển `delivered`. `cod_amount` vì thế bằng 0, đơn không vào đối soát COD.
- **Số của ca tính lúc đọc** từ `pos.sales`, `pos.returns`, `pos.shift_expenses` theo `shift_id`; kết ca thì chép số
  đó vào dòng ca, sau đó không đổi nữa.
- **"Khách lẻ" là một hồ sơ hệ thống cho mỗi tenant** (`orders.customer_id` là NOT NULL; bỏ ràng buộc này phải sửa mọi
  câu nối bảng khách). Hồ sơ có cờ `is_walk_in`, không hiện ở danh sách khách, không tính thống kê, không báo trùng.
  Với người dùng: bán cho khách lẻ không sinh hồ sơ nào, đúng plan.

**Công nghệ:** Go, pgx, sqlc, ogen, goose. Không thêm thư viện.

## Chỗ dễ sai, người soát xem kỹ

1. Hai máy cùng bán món cuối cùng: một bên phải nhận `out_of_stock`, tồn không âm. `TestSell_LastUnitParallel` (Q-3).
2. Bấm Lưu hai lần, hoặc `WriteTx` chạy lại: một hóa đơn, một lần trừ tồn, một lần ghi thu. `TestSell_Replay` (Q-3).
3. Kênh nào khác `web` hiện được bán âm (`staffOrder`, `create_m2.go:84`). `store` phải bị chặn.
   `TestSell_NoOversell` (Q-3).
4. Kết ca trong lúc máy khác đang lưu hóa đơn: hóa đơn hoặc vào ca trước khi kết, hoặc bị từ chối `shift_closed`;
   không có hóa đơn nào gắn vào ca đã kết mà thiếu trong số kết ca. `TestClose_RaceWithSale` (Q-3).
5. Thứ tự khóa mới: ca (4a) → khách (5) → đơn (7) → `cash` (9) → `promotion` (10) → tồn (11). `RecordPayment` chạy sau
   `Reserve` trong cùng transaction: đọc xem nó có khóa dòng có sẵn nào của nhóm 9 không; có thì đổi thứ tự gọi hoặc
   dừng, báo. `TestSell_NoDeadlockWithOrderEdit` (Q-3).
6. Đơn `delivered` không có vận đơn: `OnShipmentEvent`, đối soát COD, tự gửi hãng, danh sách "chờ gửi" không được nhặt
   nó. `TestStoreSale_InvisibleToFulfillment` (Q-3).
7. Tiền trả hàng mở hai lần: consumer `cash/internal/refunds/consumer.go:65` tự mở khoản phải hoàn khi có phiếu trả;
   lệnh trả tại quầy chi hoàn ngay. `TestPosReturn_RefundOnce` (Q-4).
8. Một phiếu trả bị trừ tiền vào hai hóa đơn mới. `TestExchange_CreditOnceParallel` (Q-4).
9. Đơn đổi hàng của quầy không được sinh hoa hồng CTV: `order_type = 'exchange'` lọt qua hai chốt chặn khi đơn gốc có
   CTV (`affiliate/orders.go:638`). Hóa đơn quầy luôn là `ship`, kênh `store`. `TestAffiliate_StoreSaleNoCommission` (Q-3).
10. Nhân viên bị giới hạn theo Page chỉ thấy đơn có `channel_account_id` khớp: hóa đơn quầy sẽ biến mất với họ.
    Hóa đơn quầy xem theo quyền `pos.sell`, không theo Page. `TestListPosSales_PageLimitedStaff` (Q-3).
11. Cảnh báo đơn trùng (`order/duplicates.go:142`) sẽ gắn cờ khách mua hai hóa đơn liền nhau. Bỏ qua kênh `store`.
    `TestDuplicates_SkipStore` (Q-3).
12. Số ca dùng giờ Việt Nam cho "ca hôm qua" (`shift_stale`); lưu UTC. `TestShift_StaleAtMidnightVN` (Q-2).

## Khác với `pendingApi.ts`, nối màn (Q-6) sửa theo máy chủ

| Màn hình đang gửi | Máy chủ |
|---|---|
| `unitPrice` đã trừ chiến dịch, không gửi mã chiến dịch | Máy chủ tự tính chiến dịch (`AutoCampaign`), so `unitPrice`; khác → 409 `campaign_changed`. Giá thu ngân gõ tay phải kèm `priceTyped: true` ở dòng (cần `order.price`) |
| Tổng tiền hay giảm mã khác số máy chủ | 409 `quote_changed` (mã sẵn có), chưa kèm số mới: màn hình tải lại giá |
| Thu thừa hơn tổng (không phải tiền thừa ở `tendered`) | 422 `invalid_input` |
| `returnCredit` trong `payment` của lệnh bán | Q-4 nhận ở cấp ngoài của thân: `returnCredit {returnId, amount}`, không nằm trong `payment` |
| Hóa đơn Khách lẻ | `customerName` rỗng, không có `customerId`, `customerCode`, `customerPhone` |
| `insufficient_stock` | Dùng mã sẵn có của đơn: 409 `out_of_stock` |
| `return_exceeds` | Dùng mã sẵn có: 422 `return_qty_exceeds` |
| Nút đổi hàng ở phiếu trả của ca khác (`PosReturn.shiftId` khác ca đang mở) | 409 `return_credit_other_shift`; Q-6 ẩn hoặc khóa nút này |
| `sellerId` (NV bán hàng) | Ghi vào `orders.care_by`; `SellerID` của máy chủ là người bán (merchant) |
| `note` | Một dòng `ord.order_notes` |
| Khách mới có giới tính, ngày sinh, nguồn, địa chỉ, ghi chú | Nhận đủ. Giới tính vào cột mới `customer.customers.gender` (`female`, `male`, `other`), ngày sinh vào hồ sơ: chỉ ghi khi tạo khách mới. Địa chỉ gõ tay không có mã tỉnh, xã (sổ địa chỉ giao bắt buộc có) nên thành ghi chú khách "Địa chỉ: …". Khách lẻ (không SĐT, không tên) thì bỏ qua: Q-6 nhắc nhân viên khi có gõ các ô này mà thiếu tên |
| Giảm tay ở dòng đang ăn giá chiến dịch | 400 `invalid_input`, như form đơn (ADR-56 điều 3). Q-6 khóa ô chiết khấu dòng ở dòng có chiến dịch |
| Khách lẻ dùng mã có giới hạn lượt mỗi khách | 422 `coupon_rejected`, lý do sẵn có `customer_limit` (thêm lý do mới là đổi phá vỡ hợp đồng ở mọi API). Q-6: hóa đơn không có khách mà gặp lý do này thì hiện "Mã giới hạn lượt mỗi khách: nhập SĐT khách để dùng". Nút Kiểm tra (`checkCoupon`) chưa biết hóa đơn là Khách lẻ nên vẫn báo dùng được; lúc Lưu mới từ chối |
| `tendered`, tiền thừa, `shiftId` | `pos.sales` |
| Hình thức hoàn (`method`) của phiếu trả | `pos.returns` |

Mã lỗi mới: `shift_not_open`, `shift_stale`, `shift_already_open`, `shift_closed`, `shift_changed`, `payment_short`,
`refund_mismatch`, `return_credit_used`, `return_credit_exceeds`. Trước khi thêm `note_required`, `fee_exceeds`,
`sale_fully_returned`: tìm mã cùng nghĩa đang có, có thì dùng lại.

## Thứ tự và cổng chặn

| PR | Việc | Cổng | Model |
|---|---|---|---|
| Q-1 | Kênh `store` (ba quyền chuyển sang Q-2, Q-3, Q-4) | Không | Sonnet |
| Q-2 | Sổ ca: mở, chi phí, kết, lịch sử; quyền `pos.shift` (và `pos.sell` nếu có API nhận) | Q-1 | Opus |
| Q-3 | Lệnh bán, danh sách và chi tiết hóa đơn; quyền `pos.sell` | Q-2 | Opus |
| Q-4 | Trả hàng tại quầy, trừ tiền trả vào hóa đơn mới; quyền `pos.return` | Q-3 | Opus |
| Q-5 | Kiểu phiếu kho, mẫu in "Hóa đơn bán lẻ" | Q-3 | Sonnet |
| Q-6 | Nối màn, xóa `pendingApi.ts` và bộ giả | Q-4, Q-5 | Opus |
| Q-7 | Chạy thử trọn luồng trên trang thật | Q-6, chủ shop OK deploy | Opus |

Cả Q-1 đến Q-5 chạm tiền, đơn, tồn, quyền hoặc database: **đều qua `reviewer`**; PR của Opus gọi `reviewer` với
`model: opus`. Migration: lúc viết plan số lớn nhất trên `main` là 0882; 0883, 0884 đang nằm ở nhánh Tích điểm chưa
gộp. Mỗi PR lấy số kế tiếp chưa dùng trên `origin/main` lúc mở nhánh và kiểm lại trước khi gộp.

Khóa theo ADR-46: thêm nhóm **4a `pos`**: `pos.shifts` → `pos.returns`, đứng sau `catalog`, trước `customer`. Mọi lệnh
ghi của quầy khóa dòng ca trước tiên (`FOR UPDATE`). `pos.sales`, `pos.shift_expenses` chỉ chèn. Sửa ADR-46 trong PR
tạo bảng (Q-2).

---

## PR Q-1. Kênh `store`

**Tệp:** migration mới (nới CHECK kênh của `ord.orders` ở 0117 và của mã giảm giá ở 0206, theo cách 0540 nới
`doc_type`); `internal/modules/order/order.go`; `internal/modules/promotion/manage.go`; `internal/modules/reporting/
{dashboard.go, filter.go, labels.go, overview.go}`; `openapi/openapi.yaml`, `openapi/breaking-approved.yaml`; console:
`screens/don/{OrderDetail.tsx, linkFilters.ts}`, `screens/reports/ledger/ledgerData.ts`,
`screens/reports/overview/overviewRules.ts`.

- Kênh `store`, nhãn "Cửa hàng". `POST /api/v1/orders` **không** nhận `store`: whitelist của form đơn giữ nguyên, chỉ
  lệnh bán của `pos` (Q-3) tạo được. Test: `TestCreate_StoreChannelRefused`.
- Báo cáo: `store` vào danh sách kênh của Tổng quan, Doanh thu, Kênh bán. Chưa có đơn nào nên số bằng 0; test ca rỗng.
- **Ba quyền `pos.*` không làm ở Q-1:** chuyển sang Q-2 (`pos.shift`, `pos.sell` nếu có API nhận) / Q-3 (`pos.sell`) /
  Q-4 (`pos.return`), vì `TestFunctionRows_*` đòi dòng mở của bảng tích phải có API nhận khóa.
- [x] Test viết trước: `TestCreate_StoreChannelRefused`, `TestOverview_StoreChannelRow`.
- [x] `make gen`, `go build ./...`, `go vet ./...`; console `tsc`, `eslint`, `vitest` các thư mục đã sửa.
- [ ] `reviewer`, mở pull request, CI xanh.

Mỗi quyền thêm trọn bộ ở PR có API đầu tiên dùng nó: `permissions.go`, `roles.go`, dòng `functions.tsv`,
`docs/quyen.md`, `phan-quyen-bang-khop.md`, migration backfill cho `cashier`, `store_manager`, `cs_lead`, `director`
đã chỉnh tay (mẫu 0878), dữ liệu giả bảng quyền (`console/qa/matrixKeys.ts`, `matrixData.ts`).

- Tên: `pos.sell` (Bán tại quầy: lập và xem hóa đơn), `pos.return` (Trả hàng tại quầy), `pos.shift` (Kết ca: mở ca,
  chi phí, kết ca, lịch sử, Báo cáo kết ca). Cả bốn vai trò trên có cả ba.
- Mỗi khóa chỉ đứng chính ở một dòng bảng tích (`TestFunctions_KeysUnique`): `pos.sell` mở ở "Thêm hóa đơn bán lẻ"
  (ba dòng Danh sách, Chi tiết, In hóa đơn bán lẻ vẫn khóa, đi theo khóa này); `pos.return` ở "Trả hàng từ hóa đơn bán
  lẻ"; `pos.shift` ở dòng CRM thêm "Kết ca" (`crm/ban-tai-quay`). Hai dòng của Nhanh phải tích thêm cho đủ bốn nhóm, nên
  tổng ô Giám đốc đổi từ 175 lên 177 (sau cả Q-3 và Q-4).

## PR Q-2. Sổ ca

**Tệp:** migration `pos` (schema, `pos.shifts`, `pos.shift_expenses`, RLS, GRANT); `internal/modules/pos/{shift.go,
shift_test.go}`, `queries/pos/*.sql`, `sqlc.yaml`; `internal/httpapi/{handlers_pos_shift.go, errors_pos.go}`;
`openapi/openapi.yaml`; `tests/arch/boundaries_test.go`; `docs/adr/0046-thu-tu-khoa.md`; `docs/danh-muc-dung-chung.md`
nếu có hàm dùng chung.

```sql
pos.shifts (id, tenant_id, opened_at, opened_by, opening_cash bigint CHECK (>= 0),
            closed_at, closed_by, counted_cash, close_note,
            -- chép lúc kết, NULL khi ca còn mở:
            sale_count, revenue, cash_sales, bank_sales, cash_refunds, bank_refunds, expenses)
UNIQUE (tenant_id) WHERE closed_at IS NULL            -- một cửa hàng, một ca mở
pos.shift_expenses (id, tenant_id, shift_id, at, amount bigint CHECK (> 0), reason, by)   -- chỉ chèn
```

Đường API như `pendingApi.ts`: `GET /pos/shifts/current`, `POST /pos/shifts`, `GET /pos/shifts/{id}`,
`POST /pos/shifts/{id}/expenses`, `POST /pos/shifts/{id}/close`, `GET /pos/shifts` (kèm `summary` của mọi ca khớp bộ
lọc). Tất cả cần `pos.shift`, riêng `GET /pos/shifts/current` cần `pos.sell` hoặc `pos.shift`.

- Tiền mặt cuối ca = tiền đầu ca + tiền mặt bán − trả hàng tiền mặt − chi phí. Ở Q-2 chưa có bán, trả: hàm tính tổng
  nhận hai nguồn đó qua câu SQL trả 0 dòng, Q-3 và Q-4 nối bảng vào.
- Kết ca: khóa dòng ca, tính lại; `expectedCash` khác số vừa tính → 409 `shift_changed`; chênh lệch khác 0 mà thiếu ghi
  chú → 422; ca đã kết → 409 `shift_closed`. Lý do chi phí, ghi chú kết ca không vào log, audit.
- Quyền: thêm `pos.shift` trọn bộ (và `pos.sell` nếu có API ở Q-2 nhận khóa này), kèm migration backfill; xem mục Q-1.
- `shift_stale`: ca mở trước 00:00 hôm nay giờ Việt Nam. Ca cũ vẫn thêm chi phí và kết được; chỉ bán, trả bị chặn (Q-3).
- **Khác plan khi làm (30/12):**
  - Cột chi phí là `spent_at`, `spent_by` (plan ghi `at`, `by`); JSON vẫn là `at`, `byName`.
  - Mở ca bằng `INSERT … ON CONFLICT DO NOTHING` trên index một ca mở: 0 dòng là 409 `shift_already_open`, không làm hỏng
    transaction.
  - `GET /pos/shifts/{id}` chỉ trả ca đang mở; ca đã kết → 404, như dữ liệu giả. Các lệnh ghi trả 201.
  - `GET /pos/shifts/current` khai `x-authenticated`, handler tự đòi `pos.sell` hoặc `pos.shift`. Nhờ vậy `pos.sell` mở luôn
    ở Q-2 (`handlerRows` ở `function_rows_test.go`); Q-3 có route đòi `pos.sell` thì bỏ dòng đó.
  - Migration: 0886 (sổ ca), 0887 (điền quyền). Ô mặc định của Giám đốc là 176, lên 177 khi Q-4 mở `pos.return`.
  - Bốn mã lỗi mới có câu ở `console/src/app/errors.ts`, vì `errors.test.ts` đòi mọi mã trong `openapi.yaml` có câu.
  - Số sai kiểu (như `amount: 0`) bị chặn ở lớp hợp đồng → 400, dữ liệu giả trả 422.
- [x] Test viết trước (test cần database chỉ chạy trên CI): `TestOpen_SecondRefused`, `TestOpen_Parallel` (hai máy cùng mở, một bên 409),
  `TestExpense_ClosedShift`, `TestClose_Changed`, `TestClose_NoteRequired`, `TestClose_Replay`,
  `TestShift_StaleAtMidnightVN`, `TestShifts_OtherTenantHidden`, `TestListClosed_SummaryEmpty` (coalesce).
- [x] `reviewer` (opus), mở pull request, CI xanh.

## PR Q-3. Lệnh bán, danh sách và chi tiết hóa đơn

**Tệp:** migration (`pos.sales`; cột `customer.customers.is_walk_in`); `internal/modules/pos/{sell.go, sales_read.go}`
và test; `internal/modules/order/` (một hàm công khai cho đơn tại quầy, xem dưới); `internal/modules/customer/`
(hồ sơ khách lẻ, loại khỏi danh sách và thống kê); `internal/modules/order/duplicates.go`;
`internal/httpapi/handlers_pos_sale.go`; `openapi/openapi.yaml`.

```sql
pos.sales (order_id PK → ord.orders, tenant_id, shift_id → pos.shifts, cashier_id,
           cash bigint, bank_transfer bigint, return_credit bigint, tendered bigint, change bigint)   -- chỉ chèn
```

Trình tự của `pos.Sell` trong một `WriteTx`:

1. Khóa ca (`FOR UPDATE`): chưa mở → `shift_not_open`; `shift_stale`.
2. Khách: có `customerId` thì dùng; có SĐT thì `customer` tìm hoặc tạo; không có gì thì hồ sơ khách lẻ.
3. `order.Writer.Create` với `Channel = store`, `AutoCampaign`, không địa chỉ, không phí ship, `AllowNegative = false`.
   So `unitPrice`, `couponDiscount`, `grandTotal` màn hình gửi với số máy chủ tính: khác → `campaign_changed`,
   `coupon_rejected`, hoặc 409 kèm số mới.
4. Kiểm tiền: `cash + bankTransfer (+ returnCredit ở Q-4) = grandTotal`, không thì `payment_short`;
   `tendered >= cash`. `cash.RecordPayment` cho từng hình thức khác 0.
5. `order`: `new → confirmed → delivered` qua `applyTransition`; tồn `StartTransitByItems` rồi `ConsumeByItems`.
6. Chèn `pos.sales`.

- **Hàm mới của `order`:** đường `confirmed` hiện đòi địa chỉ, `delivered` đòi vận đơn. Thêm một hàm công khai riêng
  cho đơn `store` (kiểm đúng `channel = 'store'`, không vận đơn) thay vì nới điều kiện chung. Sự kiện `order.created`,
  `order.confirmed`, `order.delivered` vẫn phát để thống kê khách và các consumer khác chạy như thường.
- Quyền: thêm `pos.sell` trọn bộ nếu Q-2 chưa thêm, kèm migration backfill; xem mục Q-1.
- **Quyền máy chủ tự chặn:** giảm giá tay khác 0 mà thiếu `order.discount`, hoặc `unitPrice` khác giá đang chạy mà
  thiếu `order.price` → 403 (dùng lại `createOrderAllowed`).
- **Đọc:** `GET /pos/sales` (lọc mã, SĐT, khách, sản phẩm, ngày; con trỏ) và `GET /pos/sales/{id}` trả `PosBill` như
  `pendingApi.ts`: từng dòng có `netTotal`, `returnedQty`, `refunded`; thanh toán; phiếu trả; lịch sử. SĐT trong bộ
  lọc không vào log. SQL dựng lúc chạy đặt ở `*_dynsql.go` kèm test PostgreSQL thật.
- [x] Test: các ca ở mục "Chỗ dễ sai" có ghi Q-3, thêm `TestSell_ShiftNotOpen`, `TestSell_ShiftStale`,
  `TestSell_PaymentShort`, `TestSell_SplitPayment`, `TestSell_Coupon`, `TestSell_CampaignChanged`,
  `TestSell_DiscountForbidden`, `TestSell_WalkIn_NoProfileListed`, `TestSell_CustomerStats`, `TestSell_RevenueAndCost`
  (doanh thu và giá vốn vào báo cáo đúng ngày), `TestGetPosSale_OtherTenant`.
  Mã viết trước test, không đúng thứ tự plan; test cần database chỉ chạy trên CI.
- **Khác plan khi làm (30/12):**
  - Migration 0889. `pos.sales` thêm cột `sold_at` (giờ bán, dùng cho lọc và lật trang).
  - Đọc hóa đơn ở `internal/queries/pos_sales_dynsql.go`, không phải `pos/sales_read.go`: `pos` không được đọc bảng của
    `promotion`. Ba view mới: `pos.sales_v`, `pos.shifts_v`, `ord.order_notes_v`.
  - `order.CreateStoreSale` tạo đơn `confirmed` thẳng, không qua `new`; ba sự kiện vẫn phát đủ.
    `order.CompleteStoreSale` chuyển `confirmed → delivered`, chỉ nhận đơn kênh `store` đã thu đủ tiền.
  - Giảm giá theo đúng luật đơn nhân viên lên (ADR-56): dòng ăn giá chiến dịch không giảm tay thêm; chiết khấu cả hóa đơn
    (`orderDiscount`) vẫn được khi có dòng chiến dịch, cần `order.discount`, chia về mọi dòng theo tiền sau giảm.
  - Khách chỉ có tên cũng tạo hồ sơ khách (không SĐT). Khách lẻ dùng chung một hồ sơ ẩn nên mã có giới hạn
    "mỗi khách mấy lượt" bị từ chối với khách lẻ; mã không giới hạn thì dùng bình thường.
  - Phiếu trả của đơn online trên hóa đơn quầy bị chặn: 422 `return_not_allowed`.
- **Để lại cho Q-4:** đường trả hàng riêng của quầy (đường online chặn kênh `store`); ghi `return_credit` (`InsertSale` chưa
  nhận cột này); thay phần tiền hoàn trong câu `ShiftTotals`; tính `returnState`, `returnedQty`, `refunded`, `returns`.
- **Tích điểm (TD-4 gộp trước):** hóa đơn quầy của khách có hồ sơ được cộng điểm như đơn thường; Khách lẻ thì không
  (`customer.IsWalkIn` ở `promotion/points_earn.go`, `TestEarn_StoreSale`).
- [ ] `reviewer` (opus), mở pull request, CI xanh.

## PR Q-4. Trả hàng tại quầy, đổi hàng

**Tệp:** migration (`pos.returns`); `internal/modules/pos/{return.go, return_test.go}`; `internal/modules/cash/`
(chi hoàn ngay kèm hình thức); `internal/httpapi/handlers_pos_return.go`; `openapi/openapi.yaml`; ADR-46.

```sql
pos.returns (return_id PK → ord.returns, tenant_id, shift_id, cashier_id,
             method CHECK IN ('cash','bank_transfer'), refund_amount bigint,
             credit_used_by → ord.orders NULL)        -- khóa dòng khi trừ tiền vào hóa đơn mới
```

Trình tự `pos.Return`: khóa ca → khóa đơn gốc (phải là hóa đơn quầy, `delivered`) → `order.CreateReturn` kiểu
`customer_return` → `ReceiveReturnQty` nhập lại đủ số, hàng bán được → chi hoàn → chèn `pos.returns`.

- Tiền trả cho dòng lấy theo `net_amount` của dòng (đã chia chiết khấu hóa đơn và mã giảm giá), nhân tỷ lệ số trả;
  máy chủ tính lại, khác `refundAmount` màn hình gửi → `refund_mismatch`. Phí trả hàng không vượt tiền hàng trả.
- Chi hoàn: đọc `cash/internal/refunds/consumer.go` trước. Lệnh trả mở và đóng khoản phải hoàn ngay trong transaction;
  consumer chạy sau phải thấy khoản đã có và không mở thêm (ca 7).
- Đơn trả (đơn gương, ADR-52) chép kênh `store` của đơn gốc nên doanh thu kênh Cửa hàng tự giảm.
- Đổi hàng: `POST /pos/sales` có `returnCredit {returnId, amount}`. Khóa dòng `pos.returns` ngay sau khi khóa ca; đã
  dùng → `return_credit_used`; `amount` lớn hơn tiền trả của phiếu → `return_credit_exceeds`. Ghi `amount` bằng
  `cash.RecordPayment` hình thức `exchange_credit`. Phiếu chi hoàn đã ghi đủ lúc lưu phiếu trả, nên số ca tính
  `exchange_credit` là tiền thu cùng hình thức với phiếu trả: tiền trong ca chỉ đổi đúng phần chênh.
- `GET /pos/returns` trả `PosReturn` như `pendingApi.ts`.
- Quyền: thêm `pos.return` trọn bộ, kèm migration backfill; xem mục Q-1.
- [x] Test viết trước: `TestPosReturn_Partial`, `TestPosReturn_QtyExceeds`, `TestPosReturn_FullyReturned`,
  `TestPosReturn_RefundMismatch`, `TestPosReturn_RefundOnce`, `TestPosReturn_Restock`, `TestPosReturn_ShiftTotals`,
  `TestPosReturn_OnlineOrderRefused`, `TestExchange_CreditOnceParallel`, `TestExchange_CreditExceeds`,
  `TestExchange_ShiftCashOnlyDelta`, `TestPosReturn_Replay`.
- [ ] `reviewer` (opus), mở pull request, CI xanh.

**Mã khác plan, thêm so với plan (30/12):**

- `pos.returns` có thêm `returned_at` (giờ lập, để danh sách đi theo index). Migration 0891 (bảng, `pos.returns_v`, `ord.returns_v`
  nối `reason`), 0892 (điền `pos.return` cho vai trò đã chỉnh tay); số 0890 để cho pull request 381.
- Đường riêng của quầy là `order.Writer.CreateStoreReturn`; `CreateReturn` vẫn từ chối kênh `store`, còn đường quầy từ chối
  đơn kênh khác, cả hai bằng `return_not_allowed`. Nhập kho dùng `ReceiveReturn` (đủ số, bán được), chạy sau khi chi tiền để
  giữ thứ tự khóa tiền (9) → tồn (11).
- Chi hoàn: `cash.Service.PayReturnNow` mở nghĩa vụ `customer_return` rồi chi đủ. Consumer chèn nghĩa vụ theo khóa duy nhất
  (đơn, nguồn, phiếu trả) nên thấy đã có và không mở thêm. Phí bằng tiền hàng thì không có nghĩa vụ, không có phiếu chi.
- `exchange_credit`: `RecordPayment` chỉ nhận ba hình thức của nhân viên, nên thêm `cash.Service.RecordReturnCredit` dùng chung phần
  thân. Không cần `replacement_order_id`; đường đổi hàng online giữ nguyên.
- Lệnh trả không có khóa nghiệp vụ riêng: gửi lại do lớp `Idempotency-Key` chặn (`TestPosReturn_Replay` ở `internal/httpapi`).
- Mã lỗi mới: `refund_mismatch`, `return_credit_used`, `return_credit_exceeds`, `return_credit_other_shift`, `fee_exceeds`, `sale_fully_returned`. `return_exceeds` của màn
  → `return_qty_exceeds`, không kèm `saleLineId`, `returnable`.
- Đơn trả làm giảm báo cáo Doanh thu (`reporting.SalesRevenue`, theo ngày nhận hàng trả). Tổng quan cộng đơn theo ngày tạo và không
  trừ hàng trả, như với đơn online.
- Phiếu trả chỉ trừ được vào hóa đơn mới trong cùng ca; khác ca → 409 `return_credit_other_shift`
  (`TestExchange_CreditOtherShiftRefused`), vì tiền phiếu đó đã ghi là chi ở ca cũ. Đây là mặc định an toàn, chờ chủ shop
  chốt; muốn bỏ thì gỡ điều kiện `otherShift` ở `pos/sell.go`.

## PR Q-5. Kiểu phiếu kho, mẫu in

**Tệp:** `internal/queries/stock_moves_dynsql.go` và test, `openapi/openapi.yaml` (`StockMoveSource`, `PrintKind`);
migration (CHECK của `fulfillment.print_template_versions` thêm `hoadon`); `internal/modules/fulfillment/
{print_validate.go, print_keywords.json}`.

- Kho: dòng sổ `doc_type = 'order'` của đơn kênh `store` mang kiểu `retail` ("Bán lẻ"); dòng nhập trả của phiếu trả
  thuộc đơn `store` mang kiểu `retail_return` ("Trả hàng"). Lọc được theo hai kiểu.
- Mẫu in: thêm loại `hoadon`, từ khóa lấy theo `console/src/screens/quay/billSheet.ts` (`billValues`).
- [x] Test viết trước: `TestStockMoves_RetailKinds` (kể cả lọc), `TestPrintTemplate_HoadonKind`.
- [ ] `reviewer`, mở pull request, CI xanh.

**Mã khác plan, thêm so với plan (30/12):**

- Migration 0895 (0894 đã thuộc Hóa đơn điện tử, gộp trước).
- Kiểu phiếu suy từ `channel = 'store'` của đơn gốc, không đọc `pos`. Không đổi sổ, không đổi khóa phiếu.
- Tiền của phiếu `retail`, `retail_return` là tiền bán: ai xem được phiếu đều thấy, như phiếu giao hàng
  (`TestMoveAccess_SalePrice`).
- Nhãn "Bán lẻ", "Trả hàng" thêm vào `console/src/shared/moveLine.ts` (kiểu sinh đổi thì `tsc` đòi đủ nhãn). Ô lọc Kiểu
  ở Kho vẫn khóa hai dòng này, Q-6 mở.
- Q-6: lọc bằng `source=retail`, `source=retail_return`; loại mẫu `hoadon`, từ khóa máy chủ gửi kèm (bỏ `BILL_KEYWORDS`),
  thêm `hoadon` vào `SavedPrintKey`, `SAVED_KINDS` và `serverParity.test.ts`.

## PR Q-6. Nối màn

Thay `pendingApi.ts` bằng client sinh; đổi quyền tạm sang `pos.sell`, `pos.return`, `pos.shift`; ánh xạ mã lỗi theo
bảng "Khác với `pendingApi.ts`"; mở khóa sửa mẫu "Hóa đơn bán lẻ" và hai kiểu phiếu ở Kho; thêm nhãn kênh Cửa hàng ở
chi tiết đơn; bỏ `qa/fakeQuay.ts` khỏi đường chạy thật (giữ cho `dev:gia`). Kiểm: `tsc`, `eslint`, `vitest`; xem ở
1512, 768, 375.

Đã làm 30/12. Khác plan: nhãn kênh Cửa hàng ở chi tiết đơn đã có từ Q-1; Báo cáo kết ca (và trang Báo cáo chứa nó) theo
`pos.shift` như route, không theo quyền Doanh thu; màn Trả hàng cần thêm `pos.sell` vì mở, tìm hóa đơn đọc `/pos/sales`.
Danh sách chỗ màn khác bản đã chốt: `../kenh-ban.md`, việc A9.

## Q-7. Chạy thử trọn luồng trên trang thật

Cần chủ shop OK deploy. Trên `crm.elimaz.com.vn` bằng Chrome của chủ shop: mở ca → bán tiền mặt → bán chuyển khoản có
mã giảm giá → trả một món → đổi một món → kết ca. Đối tay: tồn từng mã, tiền mặt cuối ca, Tổng quan, Báo cáo Doanh
thu, sổ kho, hồ sơ khách. Ghi kết quả vào `docs/bang-chung/kenh-ban/README.md`.

## Ghi chú từ reviewer Q-1 (30/12), làm ở Q-3, Q-4

- `internal/modules/order/returns.go:393` chép kênh đơn gốc sang đơn đổi: luồng đổi hàng online (`order.return`) trên
  một hóa đơn `store` sẽ bị `Create` từ chối bằng lỗi đầu vào chung. Q-3 chặn rõ (hóa đơn quầy chỉ trả, đổi qua
  `pos`), có test.

## Ghi chú từ reviewer Q-3 (30/12)

- Đã làm ở Q-4 (`TestStoreSale_InvisibleToFulfillment`, `TestReconcile_IgnoresStoreSale`, `TestAutoDispatch_SkipsStoreSale`,
  `TestSell_ReplayRetryAndParallel`): `TestStoreSale_InvisibleToFulfillment` gọi cả `OnShipmentEvent`, đối soát COD, tự gửi hãng;
  `TestSell_Replay` thêm ca hàm chạy lại giữa chừng và hai yêu cầu cùng khóa chạy song song.
- Q-6: SĐT chưa có hồ sơ thì màn bắt nhập tên trước khi Lưu (máy chủ từ chối bằng lỗi đầu vào chung); gửi cả
  `customerId` lẫn SĐT của khách khác thì hóa đơn lập cho khách đã chọn, không có cảnh báo.
