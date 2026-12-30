# Tích điểm, phần máy chủ (việc 8): plan kỹ thuật

> **Cho phiên code:** mỗi mục "PR" là một nhánh và một pull request. Làm lần lượt, bước nào xong đánh dấu `- [x]`.
> Đọc trước: `luat-chung-3-module.md`, `docs/plan/tich-diem.md` (mục "Cách tính"). Tiến độ ghi ở
> `tien-do-cac-module-con-lai.md`. Tên hàm, số dòng lấy từ `main` ngày 30/12: trước khi code đọc lại, khác thì theo mã.

Trạng thái: **bản 1, 30/12/2026, chờ chủ shop duyệt** cùng `docs/plan/tich-diem.md`.

**Mục tiêu:** đơn giao thành công thì cộng điểm, trả hay hoàn thì trừ lại; nhân viên tiêu điểm của khách để giảm tiền
đơn; khách tự lên, tụt hạng theo tiền mua 12 tháng.

**Cách làm, tóm tắt:**

- **Điểm nằm ở module `promotion`,** cạnh coupon, vì tiêu điểm đi đúng đường của coupon: `order` gọi thẳng `promotion`
  trong cùng transaction (`order` được nhập `promotion`; `promotion` được nhập `customer`; `tests/arch/boundaries_test.go`).
- **Hạng nằm ở module `customer`:** cột `customers.level_id` đã có sẵn từ migration 0201, chưa ai dùng.
- **Sổ điểm chỉ thêm dòng.** Số dư giữ ở một dòng cho mỗi hồ sơ khách, `CHECK (balance >= 0)`. Điểm của một khách là
  tổng số dư các hồ sơ cùng `root_id`. Cách này giống coupon: gộp hay bỏ gộp khách không phải dời dòng nào.
- **Cộng, trừ theo đơn là "tính lại rồi ghi phần chênh",** không cộng dồn theo từng sự kiện. Đây là cách consumer
  `customer_stats` và `affiliate` đang làm, nên sự kiện đến hai lần hay sai thứ tự vẫn ra đúng số.
- **Tiêu điểm là một khoản giảm thứ tư của đơn,** cạnh giảm dòng, chiết khấu, coupon; được chia vào `net_amount` của
  từng món như coupon. Nhờ vậy hoa hồng CTV, tiền thu hộ, tiền phải hoàn tự đúng, không sửa ba module đó.

**Công nghệ:** Go, pgx, sqlc, ogen, goose. Không thêm thư viện.

## Chỗ dễ sai, người soát xem kỹ

1. Hai đơn của một khách lưu cùng lúc, tiêu trùng điểm. `TestRedeem_Parallel` (TD-5).
2. Sự kiện `order.delivered` đến hai lần, cộng điểm hai lần. `TestEarn_Replay` (TD-4).
3. `order.returned` có hai nghĩa: hãng hoàn (đơn sang `returned`) và khách trả đủ hàng (đơn vẫn `delivered`). Xử lý
   theo tên sự kiện là sai; phải đọc lại trạng thái và số hàng trả. `TestEarn_ReturnedTwoMeanings` (TD-4).
4. Trừ điểm khi khách đã tiêu hết: số dư âm. `TestEarn_Shortfall` (TD-4).
5. Ràng buộc `orders_discount_sum_check` và hàm `ord.check_order_totals()` ghi cứng công thức ba khoản giảm; quên sửa
   thì mọi đơn có tiêu điểm bị database từ chối. `TestOrderTotals_WithPoints` (TD-5).
6. Mở lại đơn đã hủy: điểm đã trả về khách, có thể khách đã tiêu vào đơn khác. `TestReopen_PointsGone` (TD-5).
7. Bỏ gộp khách sau khi đã tiêu chung điểm. `TestBalance_AfterUndoMerge` (TD-3).
8. Đổi tỷ lệ tích hay hệ số hạng làm đổi điểm của đơn cũ. `TestEarn_RateSnapshot` (TD-4).
9. Cột Chiết khấu của báo cáo doanh thu đang tính "gộp trừ thực thu": sẽ nuốt luôn phần tiêu điểm.
   `TestRevenue_PointsSplit` (TD-6).

## Thứ tự và cổng chặn

| PR | Việc | Màn nào chờ | Cổng | Model |
|---|---|---|---|---|
| TD-1 | Cài đặt và hai quyền | Việc 1, 7 | Không | Sonnet |
| TD-2 | Hạng khách | Việc 2, 3 | Không | Opus |
| TD-3 | Sổ điểm, số dư, tặng/trừ tay | Việc 3, 4 | TD-1 | Opus |
| TD-4 | Cộng, trừ điểm theo đơn | Việc 3 | TD-1, TD-2, TD-3 | Opus |
| TD-5 | Tiêu điểm trong đơn | Việc 5 | TD-3 | Opus |
| TD-6 | Báo cáo doanh thu, kiểm hoa hồng CTV | Việc 6 | TD-5 | Sonnet |

`promotion`, `order` thuộc `HIGH_RISK_DIRS`; `customer`, `reporting`, `migrations` không thuộc nhưng mọi PR ở đây đều
chạm tiền hoặc database nên **cả sáu PR qua `reviewer`**. PR của Opus gọi `reviewer` với `model: opus`.

Khóa theo ADR-46: `customer` (5) → `order` (7) → `promotion` (10). Hai bảng mới của `promotion` nối vào cuối nhóm 10,
`customer.levels` nối vào cuối nhóm 5; sửa ADR-46 trong PR tạo bảng.

---

## PR TD-1. Cài đặt và hai quyền

**Tệp:** tạo `internal/modules/promotion/loyalty_settings.go` và test, `internal/httpapi/handlers_loyalty.go` và test,
`migrations/08xx_loyalty_permissions.sql`; sửa `openapi/openapi.yaml`, `internal/modules/identity/{permissions.go,
roles.go, functions.tsv}`, `docs/quyen.md`, `docs/plan/phan-quyen-bang-khop.md`.

```go
type LoyaltySettings struct {
    Enabled        bool
    EarnUnit       int64 // số đồng cho 1 điểm; mặc định 10000
    RedeemValue    int64 // 1 điểm đáng bao nhiêu đồng; mặc định 100
    MinRedeem      int   // mặc định 100
    MaxRedeemPct   int   // 1..100; mặc định 20
    SkipDiscounted bool  // không tích cho đơn có chiết khấu hoặc coupon
    SkipRedeemed   bool  // không tích cho đơn có tiêu điểm
}
func GetLoyaltySettings(ctx context.Context, tx pgx.Tx) (LoyaltySettings, int64, error)
func PutLoyaltySettings(ctx context.Context, tx pgx.Tx, version int64, s LoyaltySettings) error
```

- Lưu ở `platform.settings`, khóa `loyalty`, như `shop.profile` (`fulfillment/shop_profile.go`). Chưa có → số mặc định,
  `Enabled = false`, version 0.
- Giới hạn: `EarnUnit` 1.000 đến 10.000.000; `RedeemValue` 1 đến 100.000; `MinRedeem` 1 đến 1.000.000; `MaxRedeemPct`
  1 đến 100. Sai → 422 kèm tên ô.
- API `getLoyaltySettings`: `GET /api/v1/settings/loyalty`, `x-authenticated` (form lên đơn cần đọc). `putLoyaltySettings`:
  `PUT`, quyền `promotion.loyalty.manage`, lệch version → 409. Audit ghi số cũ, số mới.
- **Quyền `promotion.loyalty.manage`:** dòng `…/cai-dat-tich-diem` của `functions.tsv` đang `locked`, mặc định
  `controller cs_lead`. Đổi thành `ready`, gắn khóa này, **giữ mặc định của Nhanh** (Kiểm soát viên, Trưởng nhóm CSKH).
- **Quyền `customer.points.adjust`:** Nhanh không có dòng riêng. Khai như các khóa chỉ chủ shop (`ownerOnly`,
  `functions.go:133`); chủ shop cấp thêm cho ai thì cấp ở màn Phân quyền. Không thêm dòng vào `functions.tsv`
  (`TestFunctions_CountsMatchNhanh` đếm dòng theo Nhanh).
- Migration cấp `promotion.loyalty.manage` cho nhóm quyền đã bị sửa tay, theo mẫu `0870_unlocked_screens_permissions.sql`.

- [ ] **Bước 1: test thất bại.** `TestLoyaltySettings_Default`, `_RoundTrip`, `_Conflict`, `_Bounds` (0, âm, quá trần),
  `_OtherTenant`, `_PermissionRequired`; `TestPermissionsList`, `TestPermissionsDoc_MatchesCode`,
  `TestDefaultRoles_Content`, `TestFunctions_States` cập nhật theo hai khóa mới.
- [ ] **Bước 2:** vet → sửa → `make gen` → `go build ./...` → reviewer ĐẠT → commit → pull request → CI xanh → đánh ✅.

## PR TD-2. Hạng khách

**Tệp:** tạo `migrations/08xx_customer_levels.sql`, `internal/modules/customer/levels.go` và test,
`queries/customer/levels.sql`, `internal/httpapi/handlers_customer_levels.go` và test; sửa `queries/customer/stats.sql`,
`internal/modules/customer/{stats.go,module.go}`, `queries/customer/customers_base.sql` (và các query danh sách),
`openapi/openapi.yaml`, ADR-46.

```sql
CREATE TABLE customer.levels (
  id uuid PRIMARY KEY DEFAULT uuidv7(), tenant_id uuid NOT NULL REFERENCES platform.tenants (id),
  position smallint NOT NULL CHECK (position BETWEEN 1 AND 5),   -- 1 thấp nhất
  name text NOT NULL, min_spent bigint NOT NULL CHECK (min_spent >= 0),
  multiplier_pct int NOT NULL CHECK (multiplier_pct BETWEEN 100 AND 1000),  -- 150 = ×1,5
  version bigint NOT NULL DEFAULT 1, created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
  UNIQUE (tenant_id, id), UNIQUE (tenant_id, position));
ALTER TABLE customer.customers ADD COLUMN spent_12m bigint NOT NULL DEFAULT 0;
-- kèm platform.enable_tenant_rls, GRANT, và GRANT UPDATE (level_id, spent_12m) ON customer.customers
```

```go
type Level struct { ID uuid.UUID; Position int; Name string; MinSpent int64; MultiplierPct int; Customers int64; Version int64 }
func ListLevels(ctx context.Context, tx pgx.Tx) ([]Level, error)                 // chưa có thì tự tạo 5 hạng mặc định
func UpdateLevel(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, in LevelInput) error
func PickLevel(levels []Level, spent12m int64, delivered int64) *Level           // hàm thuần
func CurrentLevel(ctx context.Context, tx pgx.Tx, customerID uuid.UUID) (*Level, error) // tính tươi, không đọc cột lưu sẵn
```

- **5 hạng mặc định:** Phổ thông 0 ×1 · Bạc 2.000.000 ×1,5 · Vàng 5.000.000 ×2 · Kim cương 10.000.000 ×2,5 ·
  Private 20.000.000 ×3. Mức tiền là số tạm của plan module, sửa được qua API.
- **`spent_12m`** = tiền hàng thực trả (`order_items.net_amount`, không ship) của đơn giao thành công có ngày giao
  trong 365 ngày gần nhất, trừ phần khách trả và phần không nhận. Tính trong `ComputeGroupStats`
  (`queries/customer/stats.sql:5`), ghi lên hồ sơ gốc cùng chỗ `SetRootStats`; hồ sơ con về 0 như các số khác.
  Khác `total_spent` ở hai điểm: có cửa sổ 12 tháng, và không tính ship.
- **`PickLevel`:** chưa có đơn giao thành công → `nil`. Có → hạng cao nhất mà `MinSpent <= spent12m`. Hạng 1 luôn có
  `MinSpent = 0` (API không cho sửa số này).
- **Lên hạng ngay:** `recompute` (`stats.go:138`) gọi `PickLevel` rồi ghi `level_id` cùng lúc ghi số liệu.
- **Tụt hạng:** việc nền `customer.levels_nightly`, mỗi 24 giờ, từng lô 1.000 khách gốc có `spent_12m > 0`, tự xếp lô
  kế; chép cách làm của `customer.tag_rules_nightly` (`tagrules.go:357-420`). `schedules.Schedule` chỉ có `Every`, nên
  "mỗi đêm" thật ra là mỗi 24 giờ kể từ lần đồng bộ lịch đầu tiên.
- **`CurrentLevel` tính tươi** từ đơn, không đọc `level_id`. TD-4 dùng hàm này để hệ số của một đơn không phụ thuộc
  consumer nào chạy trước. Hệ quả đã ghi vào plan module: đơn làm khách lên hạng thì đơn đó tích theo hạng mới.
- **Sửa hạng:** `min_spent` phải tăng dần theo `position`; sai → 422 `level_order`. Lệch version → 409. Sửa xong xếp
  việc tính lại, như `applyRulesSoon` (`groups.go:272`).
- **API:** `listCustomerLevels` (`GET /api/v1/customer-levels`, `customer.read`), `updateCustomerLevel` (`PATCH`,
  `promotion.loyalty.manage`), `recalcCustomerLevels` (`POST …/recalc`, `promotion.loyalty.manage`, 202; đang chạy thì
  trả lại lần đang chạy nhờ `DedupeKey`).
- **Danh sách và chi tiết khách:** thêm `level {id, name, position}`, `spent12m`, `spentToNextLevel` (hạng cao nhất →
  `null`); `listCustomers`, `countCustomers` thêm lọc `levelId`. Hồ sơ con đọc theo hồ sơ gốc.

- [ ] **Bước 1: test thất bại.** `TestPickLevel` (bảng ca: 0 đơn → nil; 1 đơn 50.000đ → hạng 1; đúng mốc 2.000.000;
  thiếu 1đ; trên mốc cao nhất). `TestLevels_SeedOnce` (gọi hai lần vẫn 5 dòng). `TestLevels_UpdateOrder`.
  `TestLevels_Conflict`. `TestStats_Spent12m` (đơn 13 tháng trước không tính; ship không tính; trả một món trừ đúng
  phần; hai hồ sơ gộp cộng lại). `TestStats_LevelUpOnDelivery`. `TestLevelsNightly_Downgrade` (đơn trôi khỏi cửa sổ →
  tụt hạng; chạy lại không đổi gì). `TestLevels_OtherTenant`. `TestCustomers_FilterLevel`.
- [ ] **Bước 2:** như TD-1, reviewer `model: opus`.

## PR TD-3. Sổ điểm, số dư, tặng/trừ tay

**Tệp:** tạo `migrations/08xx_promotion_points.sql`, `internal/modules/promotion/points.go` và test,
`queries/promotion/points.sql`, `internal/httpapi/handlers_points.go` và test; sửa `openapi/openapi.yaml`,
`internal/httpapi/errors_promotion.go`, ADR-46, handler danh sách và chi tiết khách.

```sql
CREATE TABLE promotion.point_accounts (
  tenant_id uuid NOT NULL REFERENCES platform.tenants (id), customer_id uuid NOT NULL,
  balance int NOT NULL DEFAULT 0 CHECK (balance >= 0), updated_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, customer_id),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES customer.customers (tenant_id, id));
CREATE TABLE promotion.point_entries (
  id uuid PRIMARY KEY DEFAULT uuidv7(), tenant_id uuid NOT NULL REFERENCES platform.tenants (id),
  customer_id uuid NOT NULL, order_id uuid NULL,
  kind text NOT NULL CHECK (kind IN ('earn','earn_reversal','redeem','redeem_release','adjust')),
  points int NOT NULL,                         -- phần định ghi: dương là cộng
  shortfall int NOT NULL DEFAULT 0 CHECK (shortfall >= 0),   -- phần trừ không thực hiện được vì hết điểm
  earn_unit bigint NULL, multiplier_pct int NULL,            -- chụp lại ở dòng earn đầu tiên của đơn
  reason text NULL, actor_id uuid NULL, created_at timestamptz NOT NULL,
  UNIQUE (tenant_id, id), CHECK (points <> 0), CHECK (shortfall = 0 OR points < 0));
CREATE INDEX ON promotion.point_entries (tenant_id, customer_id, created_at DESC);
CREATE INDEX ON promotion.point_entries (tenant_id, order_id) WHERE order_id IS NOT NULL;
-- không GRANT UPDATE, DELETE trên point_entries: sổ chỉ thêm dòng
```

Số dư thật đổi = `points + shortfall`. Ví dụ khách còn 40 điểm, đơn bị hoàn cần trừ 90: ghi `points = -90`,
`shortfall = 50`, số dư về 0.

```go
type PointsBalance struct { Points int; Value int64 } // Value = Points × RedeemValue
func Balance(ctx context.Context, tx pgx.Tx, customerID uuid.UUID) (int, error)             // cộng cả nhóm root_id
func Balances(ctx context.Context, tx pgx.Tx, customerIDs []uuid.UUID) (map[uuid.UUID]int, error)
func AdjustPoints(ctx context.Context, tx pgx.Tx, in AdjustInput) (int, error)             // trả số dư mới
func ListPointEntries(ctx context.Context, tx pgx.Tx, customerID uuid.UUID, after Cursor, limit int) ([]PointEntry, error)
// dùng nội bộ module, TD-4 và TD-5 gọi:
func credit(ctx, tx, customerID, orderID, kind, points, snap) error
func debit(ctx, tx, members []uuid.UUID, orderID, kind, points, allowShortfall bool) (applied int, err error)
```

- **Nhóm khách:** `customer.GroupMembers` (`customer.go:93`). `debit` khóa mọi dòng `point_accounts` của nhóm theo thứ
  tự `customer_id` (`FOR UPDATE`), cộng lại, rồi trừ lần lượt: hồ sơ của chính đơn trước, các hồ sơ khác sau. Mỗi hồ sơ
  bị trừ là một dòng sổ. `credit` cộng vào hồ sơ được chỉ định, tạo dòng account nếu chưa có.
- **`AdjustPoints`:** `points` khác 0, trị tuyệt đối tối đa 100.000; `reason` bắt buộc, tối đa 200 ký tự. Trừ quá số dư
  → `ErrPointsInsufficient` (không dùng shortfall cho thao tác tay). Chạy được cả khi chương trình đang tắt.
- **`ListPointEntries`:** đọc dòng của cả nhóm, mới nhất trước; cột số dư sau mỗi dòng tính bằng hàm cửa sổ trên
  `points + shortfall`.
- **API:**
  - `listCustomerPointEntries`: `GET /api/v1/customers/{id}/point-entries`, `customer.detail`; thiếu
    `order.read` thì dòng không có mã đơn (sửa sau review 30/12).
  - `adjustCustomerPoints`: `POST /api/v1/customers/{id}/points/adjust`, `customer.points.adjust`, có `IdempotencyKey`.
    Lỗi `points_insufficient` (409, kèm số đang có). Audit ghi ở lớp HTTP (`h.audit`): số điểm, lý do; không ghi SĐT.
  - `getCustomer` thêm `points`; `listCustomers` thêm `points` cho từng dòng. Handler gọi `promotion.Balances` rồi ghép,
    vì `customer` không được nhập `promotion`.
- **Lỗi mới:** `ErrPointsInsufficient` → `errors_promotion.go` → `x-error-codes` → `errors_snapshot_test.go`.

- [ ] **Bước 1: test thất bại.** `TestAdjust_GiveThenTake`, `_TakeTooMuch`, `_ReasonRequired`, `_Cap`, `_Idempotent`,
  `_Parallel` (hai lệnh trừ cùng lúc, tổng không âm), `_AuditNoPhone`. `TestBalance_Group` (hai hồ sơ gộp).
  `TestBalance_AfterUndoMerge` (gộp, tiêu chung, bỏ gộp: không hồ sơ nào âm). `TestDebit_SpreadsOverMembers`.
  `TestDebit_Shortfall`. `TestEntries_RunningBalance`. `TestEntries_AppendOnly` (UPDATE, DELETE bị database từ chối).
  `TestPoints_OtherTenant`. Một test `rapid`: chuỗi cộng, trừ ngẫu nhiên → mọi lúc `sum(balance) = sum(points +
  shortfall)` và không số dư nào âm.
- [ ] **Bước 2:** như TD-1, reviewer `model: opus`.

## PR TD-4. Cộng, trừ điểm theo đơn

**Tệp:** tạo `internal/modules/promotion/points_earn.go` và test, `queries/promotion/points_orders.sql`; sửa
`internal/modules/promotion/module.go` (đăng ký consumer), `tests/arch/sqlusage_test.go` (view của `ord` được đọc),
`docs/views.md` nếu thêm cột vào view.

```go
// EarnTarget là hàm thuần: đơn này, lúc này, đáng được bao nhiêu điểm.
func EarnTarget(o OrderForPoints, s LoyaltySettings, snap EarnSnapshot) int
type OrderForPoints struct { Status string; Delivered bool; GoodsNet, ReturnedNet int64; HasDiscount, HasRedeem bool }
type EarnSnapshot struct { EarnUnit int64; MultiplierPct int }
```

- **Consumer `promotion_points`,** đăng ký trong `Background` của module như `affiliate` (`affiliate/module.go`). Nghe:
  `order.delivered`, `order.returned`, `order.partially_returned`, `order.delivery_reversed`, `order.cancelled`,
  `order.updated`. Thứ tự `OrderStrict` theo đơn.
- **Mỗi lần chạy, không nhìn tên sự kiện:**
  1. Đọc đơn qua view của `ord` (cùng nguồn `affiliate` đang đọc, `queries/affiliate/orders.sql:14`): trạng thái, đã
     giao chưa, tổng `net_amount` của hàng đã giao, phần đã trả.
  2. Lấy `snap` từ dòng `earn` đầu tiên của đơn. Chưa có: chương trình đang tắt → dừng, không ghi gì; đang bật → chụp
     `EarnUnit` hiện tại và hệ số từ `customer.CurrentLevel`.
  3. `target = EarnTarget(...)`. `đã ghi` = tổng `points` các dòng `earn`, `earn_reversal` của đơn (không cộng
     `shortfall`). `chênh = target − đã ghi`.
  4. `chênh > 0` → `credit` kind `earn`. `chênh < 0` → `debit` kind `earn_reversal`, `allowShortfall = true`.
     `chênh = 0` → không làm gì.
- **`EarnTarget`:** đơn không ở trạng thái đã giao → 0. `SkipDiscounted` và đơn có chiết khấu hoặc coupon → 0.
  `SkipRedeemed` và đơn có tiêu điểm → 0. Còn lại: `(GoodsNet − ReturnedNet) / EarnUnit × MultiplierPct / 100`, chia
  nguyên, làm tròn xuống một lần ở cuối: `(tiền × hệ số) / (EarnUnit × 100)`.
- **Chương trình tắt sau khi đơn đã được cộng:** vẫn trừ lại khi trả, hoàn (đã có `snap`). Tắt chỉ chặn cộng mới.
- **Trả lại điểm đã tiêu khi hãng hoàn hàng** nằm ở TD-5, không ở đây.
- **Làm khác đoạn trên (30/12):**
  - Lần cộng đầu của đơn chỉ xảy ra khi xử lý `order.delivered`. Nếu không, đơn giao lúc chương trình tắt sẽ được cộng
    bù ở lần trả hàng hay thu tiền sau khi bật lại.
  - Khi cộng lại, `đã ghi` tính cả `shortfall`: khách đã tiêu điểm của đơn rồi đơn bị đảo và giao lại thì không được
    cho thêm phần đã tiêu. Khi trừ vẫn không tính `shortfall`.
  - Đơn đã cộng rồi thì không xét lại hai công tắc "không tích": bật công tắc sau đó không làm mất điểm của đơn cũ.
  - Chiết khấu gồm cả giảm giá trên dòng (kể cả giảm của chiến dịch web).
  - Sổ có thêm cột `cause` (migration 0888): `returned`, `carrier_return`, `cancelled`, `delivery_reversed`; API trả
    trường tùy chọn `cause`.

- [ ] **Bước 1: test thất bại.** `TestEarnTarget` (bảng ca: 450.000đ ×2 → 90; 9.999đ → 0; 450.000đ ×1,5 → 67; đơn hủy
  → 0; hai công tắc). `TestEarn_Delivered`. `TestEarn_Replay` (cùng sự kiện hai lần → một dòng). `TestEarn_Disabled`.
  `TestEarn_RateSnapshot` (đổi `EarnUnit` và hệ số sau khi cộng, rồi trả một món → trừ theo số cũ).
  `TestEarn_PartialReturn`. `TestEarn_ReturnedTwoMeanings` (hãng hoàn → về 0; khách trả đủ → về 0; khách trả một phần →
  còn lại đúng phần). `TestEarn_PartialDelivery`. `TestEarn_DeliveryReversed`. `TestEarn_Shortfall`.
  `TestEarn_LevelIncludesThisOrder` (đơn làm khách qua mốc Bạc tích ×1,5). `TestEarn_OtherTenant`.
- [ ] **Bước 2:** như TD-1, reviewer `model: opus`.

## PR TD-5. Tiêu điểm trong đơn

PR nặng nhất. Chạm `order` (pricing, tạo, sửa, hủy, mở lại, hãng hoàn) và ràng buộc của `ord.orders`.

**Tệp:** tạo `migrations/08xx_order_points.sql`, `internal/modules/promotion/points_redeem.go` và test,
`internal/modules/order/create_points.go` và test; sửa `internal/modules/order/internal/pricing/pricing.go` và test,
`order/{create_m2.go,edit.go,cancel.go,reopen.go,returns_qty.go,webquote.go}`, `queries/ord/{create.sql,edit.sql}`,
`openapi/openapi.yaml`, `internal/httpapi/{handlers_order.go,handlers_order_edit.go,errors_promotion.go}`.

**Migration** (một tệp; dòng `-- contract:` đặt trên hai lệnh `DROP CONSTRAINT`):

```sql
ALTER TABLE ord.orders
  ADD COLUMN points_redeemed int NOT NULL DEFAULT 0 CHECK (points_redeemed >= 0),
  ADD COLUMN points_discount bigint NOT NULL DEFAULT 0 CHECK (points_discount >= 0);
-- contract: thay công thức ba khoản giảm bằng bốn khoản; đơn cũ có points_discount = 0 nên vẫn đạt
ALTER TABLE ord.orders DROP CONSTRAINT orders_discount_sum_check,
  ADD CONSTRAINT orders_discount_sum_check
    CHECK (discount_total = line_discount_total + order_discount + coupon_discount + points_discount);
CREATE OR REPLACE FUNCTION ord.check_order_totals() ...  -- tổng allocated_order_discount = order_discount + coupon_discount + points_discount
GRANT UPDATE (points_redeemed, points_discount) ON ord.orders TO crm_app;
```

**Pricing** (`pricing.go:39,53,61,125`):

- `Input` thêm `PointsDiscount int64`; `Totals` thêm `PointsDiscount`.
- `GrandTotal = Subtotal − (LineDiscountTotal + OrderDiscount + CouponDiscount + PointsDiscount) + ShippingFee`.
- `Allocate` chia `OrderDiscount + CouponDiscount + PointsDiscount` vào các dòng, như đang chia hai khoản đầu.
- `ManualDiscountBP` (`:165`) không tính điểm, như đang không tính coupon.
- Sáu chỗ gọi `Compute`: `create_m2.go:582`, `create_coupon.go:53`, `edit.go:489` và `:501`, `webquote.go:133` và `:141`.
  Hai chỗ của `webquote.go` truyền 0 (website chưa tiêu điểm).

**Phía `promotion`:**

```go
type RedeemInput struct { OrderID, CustomerID uuid.UUID; Points int; GoodsAfterDiscounts int64 }
type RedeemLimits struct { Balance, MaxPoints int; Value int64 } // để màn hiện "Dùng tối đa"
func PointsLimits(ctx, tx, customerID uuid.UUID, goodsAfterDiscounts int64) (RedeemLimits, LoyaltySettings, error)
func SetOrderRedeem(ctx, tx, in RedeemInput) (discount int64, err error) // đặt số điểm tiêu của đơn về đúng in.Points
func ReleaseOrderRedeem(ctx, tx, orderID uuid.UUID) error               // = SetOrderRedeem với 0, không kiểm luật
```

- `SetOrderRedeem` cũng "tính lại rồi ghi phần chênh": đọc tổng `redeem` + `redeem_release` của đơn; muốn tiêu thêm →
  `debit` kind `redeem` (không cho shortfall); muốn tiêu ít hơn → `credit` kind `redeem_release` về đúng các hồ sơ đã bị
  trừ, hồ sơ bị trừ sau cùng trả trước.
- **Luật khi `Points > 0`:** chương trình bật (`points_disabled`); `Points >= MinRedeem` (`points_below_min`);
  `Points × RedeemValue <= GoodsAfterDiscounts × MaxRedeemPct / 100` (`points_over_limit`, kèm số tối đa); đủ số dư
  (`points_insufficient`, kèm số đang có). `GoodsAfterDiscounts = Subtotal − LineDiscountTotal − OrderDiscount −
  CouponDiscount`.
- Khóa: đơn đã bị khóa trước (nhóm 7), `point_accounts` khóa sau (nhóm 10). Không khóa `customer.customers`.

**Phía `order`,** đi đúng các chỗ coupon đang đi:

| Lúc | Coupon đang làm | Điểm làm |
|---|---|---|
| Tạo đơn | `applyCoupon` (`create_coupon.go:29`) sau `create_m2.go:222` | `applyPoints` ngay sau coupon, vì trần 20% tính trên tiền sau coupon |
| Sửa đơn | `editRun.applyCoupon` (`edit.go:785`), `changeCoupon` (`:812`) | `editRun.applyPoints` sau coupon; món hoặc coupon đổi thì kiểm lại trần |
| Hủy, nháp hết hạn, xóa đơn | `cancelAll` → `Release` (`cancel.go:263`) | `ReleaseOrderRedeem` cùng chỗ |
| Hãng hoàn hàng về kho | `releaseCarrierCoupon` (`returns_qty.go:257`) | `ReleaseOrderRedeem` cùng chỗ |
| Khách trả hàng, đổi hàng, giao một phần | Không trả coupon | Không trả điểm đã tiêu |
| Mở lại đơn | `reopenMoney` (`reopen.go:108`); không dùng lại được thì client gửi `dropCoupon` | Tiêu lại đúng số cũ; không đủ điểm → từ chối `points_insufficient`, client gửi lại kèm `dropPoints` |

- Chỉ sửa được số điểm khi đơn còn sửa được tiền (`order/internal/state/editable.go`: nháp, mới, đã xác nhận, chưa có
  vận đơn). Đúng điều "đơn đã gửi hãng không đổi điểm tiêu" của plan module.
- Đơn của khách mới tạo cùng lúc mà gửi `pointsRedeemed > 0` → 409 `points_insufficient` kèm `balance` 0 (đơn nào cũng có
  khách nên không có ca `customer_id` rỗng).
- `cod_amount` tự đúng nhờ `orders_cod_prepaid_check` (`grand_total − prepaid_total`).

**API:**

- `CreateOrderRequest` (`:16509`), `UpdateOrderRequest` (`:22765`): thêm `pointsRedeemed` (int, tối đa 10.000.000).
  Trong `updateOrder`: không gửi = giữ nguyên, `0` = bỏ. Yêu cầu mở lại đơn thêm `dropPoints`.
- Đơn trả về (`:16808-16822`): thêm `pointsRedeemed`, `pointsDiscount`, `pointsEarned` (tổng dòng earn của đơn, 0 khi
  chưa giao).
- Mới `previewOrderPoints`: `POST /api/v1/orders/points-preview`, quyền `order.create`, chỉ tính, `x-idempotency: exempt`
  (theo mẫu `pickShippingFee`). Gửi `customerId`, tiền hàng sau các khoản giảm; nhận `balance`, `maxPoints`, `value`,
  `minRedeem`, `enabled`, `pointsToEarn` (ước tính theo hạng hiện tại).
- Bốn lỗi mới → `errors_promotion.go` → `x-error-codes` → `errors_snapshot_test.go`.

- [ ] **Bước 1: test thất bại.** `pricing`: `TestCompute_Points`, `TestAllocate_ThreeDiscounts` (tổng chia đúng từng
  đồng, không dòng nào âm), test `rapid` hiện có của pricing mở rộng thêm khoản thứ tư. `TestOrderTotals_WithPoints`
  (database nhận đơn có điểm; lệch 1đ bị từ chối). `TestRedeem_Create`, `_BelowMin`, `_OverLimit` (đúng 20% nhận, hơn 1
  điểm từ chối), `_Insufficient`, `_Disabled`, `_NoCustomer`, `_GroupBalance` (tiêu điểm của hồ sơ đã gộp).
  `TestRedeem_Parallel` (hai đơn cùng tiêu 300 khi khách có 400 → đúng một đơn thành công).
  `TestRedeem_EditLower`, `_EditHigher`, `_EditItemsBreaksLimit`, `_EditCouponBreaksLimit`, `_EditLockedAfterShipment`.
  `TestRedeem_Cancel`, `_CarrierReturn` (điểm quay lại đúng hồ sơ), `_CustomerReturnKeeps`.
  `TestReopen_Points`, `TestReopen_PointsGone` (từ chối; gửi `dropPoints` thì mở được, tiền đơn tăng lại).
  `TestRedeem_Idempotent` (gửi lại cùng `Idempotency-Key` không trừ hai lần). `TestRedeem_RetryTx` (thân chạy lại không
  cộng dồn). `TestRedeem_LockOrder` (chạy song song tạo đơn và tặng/trừ tay, không deadlock).
  `TestWebQuote_Unchanged`.
- [ ] **Bước 2:** như TD-1, reviewer `model: opus`.

## PR TD-6. Báo cáo doanh thu, kiểm hoa hồng CTV

**Tệp:** sửa `internal/modules/reporting/{revenue.go,revenue_dynsql.go,sales_lines_dynsql.go}` và test,
`openapi/openapi.yaml` (`SalesRevenueRow` `:30613`), `docs/views.md` nếu view thêm cột; thêm test ở
`internal/modules/affiliate`.

- `SalesRevenueRow` thêm `points`: tổng `points_discount` của các đơn tính doanh số trong dòng đó, đã trừ phần ứng với
  hàng trả (chia theo tỷ lệ `net_amount` trả trên `net_amount` của đơn, cùng cách báo cáo đang trừ hàng trả). Đơn được giảm hết tiền hàng (`net_amount` bằng 0) thì chia theo giá bán.
- `discount` đổi thành `gộp − thực thu − points`. `revenue` không đổi (đã là thực thu). Vậy
  `delivered − discount − points = revenue`.
- `getSalesDiscountsReport` (`discounts_dynsql.go`): không sửa ở đợt này; ghi vào mục Chưa làm.
- **Hoa hồng CTV:** không sửa mã. `EligibleAmount` (`affiliate/orders.go:344`) đọc `net_amount`, mà `net_amount` đã trừ
  phần điểm sau TD-5. Thêm một test để khóa điều này lại.

- [x] **Bước 1: test thất bại.** `TestRevenue_PointsSplit` (đơn 500.000đ, coupon 50.000đ, điểm 30.000đ → discount 50.000,
  points 30.000, revenue 420.000). `TestRevenue_PointsAfterReturn`. `TestRevenue_NoPointsUnchanged` (số cũ không đổi).
  `TestAffiliate_BaseAfterPoints` (hoa hồng 10% của đơn trên = 42.000đ).
- [ ] **Bước 2:** như TD-1.

---

## Chưa làm ở đợt này

- Website tiêu, xem điểm (`webquote.go` truyền 0). Chờ tài khoản khách trên web.
- Tin báo cộng điểm, lên hạng: sự kiện `points.earned` chưa phát, thêm khi làm module Tin tự động.
- Gộp khách đang khóa màn; mã đã chịu được gộp và bỏ gộp (TD-3).
- Báo cáo mã giảm giá (`getSalesDiscountsReport`) chưa tách điểm; cột Chiết khấu của Bán chạy (`listTopSellers`) còn gồm điểm.
- Mẫu in: tổng giảm giá trên phiếu đã gồm điểm vì đọc `discount_total`; từ khóa riêng `{__TIEU_DIEM__}` chưa thêm.
- Điểm hết hạn, đổi quà, chương trình theo danh mục: khóa theo plan module.

## Đã đổi so với plan module, cần chủ shop biết

| Plan module viết | Plan kỹ thuật làm | Vì sao |
|---|---|---|
| Hệ số theo hạng lúc đơn giao thành công | Hạng tính **gồm cả đơn đó** | Để kết quả không phụ thuộc việc nào chạy trước trong máy |
| Cài đặt tích điểm: Giám đốc, Cửa hàng trưởng | **Kiểm soát viên, Trưởng nhóm CSKH** | Đúng mặc định của Nhanh ở dòng "Cài đặt tích điểm" |
| Tặng/trừ điểm: thêm Trưởng nhóm CSKH | **Chỉ chủ shop,** cấp thêm ở màn Phân quyền | Nhanh không có dòng quyền riêng; để chặt trước |
| Khách trả hàng thì trả lại điểm đã tiêu (không nói rõ) | **Không trả;** chỉ trả khi hủy đơn hoặc hãng hoàn hàng | Đi theo cách coupon đang làm |
