# Khuyến mãi, phần máy chủ (việc 5): plan kỹ thuật

> **Cho phiên code:** mỗi mục "PR" là một nhánh và một pull request. Làm lần lượt, bước nào xong đánh dấu `- [x]`.
> Đọc trước: `luat-chung-3-module.md`. Tiến độ ghi ở `tien-do-cac-module-con-lai.md`. Tên hàm lấy từ `main` ngày 25/12: trước khi code đọc lại, khác thì theo mã.

**Mục tiêu:** một danh sách chương trình như Nhanh, gồm cả mã dùng chung lẫn đợt nhiều mã; mỗi mã trong đợt dùng được n lần; sửa, tắt, xóa được cả đợt.

**Cách làm:** đợt mã có thêm trạng thái, hạn và version. Mã trong đợt vẫn mang điều khoản của chính nó, nên đường áp mã lúc lên đơn **không đổi**; sửa đợt thì ghi xuống các mã trong cùng transaction. **Công nghệ:** Go, pgx, sqlc, ogen, goose. **Spec:** `docs/plan/khuyen-mai.md` việc 1, 2, 3, 5; `docs/luong-nhanh/khuyen-mai.md`. **Làn:** B.

## Chỗ dễ sai, người soát xem kỹ

1. Tắt đợt đúng lúc khách đang đặt đơn bằng mã của đợt. `TestBatchDisable_RaceWithRedeem` (KM-2).
2. Đổi mức giảm của đợt đã có người dùng. `TestUpdateBatch_LockedAfterUse` (KM-2).
3. Hạ số lần sử dụng xuống dưới số đã dùng. `TestUpdateBatch_MaxUsesBelowUsed` (KM-2).
4. Số đếm trên tab khác số dòng trong tab, hoặc sang trang bị sót, bị lặp. `TestPrograms_CountMatchesList`, `TestPrograms_Paging` (KM-3).
5. Sửa hay xóa nhầm đợt do website tạo. `TestBatch_WebOwnedReadOnly` (KM-2).

## Thứ tự và cổng chặn

| PR | Việc | Màn nào chờ | Cổng |
|---|---|---|---|
| KM-1 | Số lần sử dụng, tự nhập nhiều mã | Việc 2 | Không |
| KM-2 | Sửa, tắt, xóa một đợt | Việc 1, 2 | KM-1 |
| KM-3 | Danh sách gộp, trạng thái từng mã | Việc 1, 3 | KM-2 |

Quyền: đọc `promotion.read`, ghi `promotion.manage`, không thêm khóa mới.

---

## PR KM-1. Số lần sử dụng, tự nhập nhiều mã

**Model:** Opus. **Tệp:** sửa `internal/modules/promotion/batch.go` và test, `queries/promotion/manage.sql`, `internal/httpapi/handlers_promotion.go`, `openapi/openapi.yaml`.

```go
type CouponTemplate struct { …; MaxUses *int32 } // nil trong template cũ đọc là 1
type BatchInput struct { …; Codes []string }     // khác rỗng: tự nhập, không dùng Prefix, Quantity, BoundPhones
```

- `InsertCouponsBulk` nhận `max_uses` thay số 1 ghi cứng. Mã mới: 1 đến 1.000.000 lần. Đợt của website vẫn là 1.
- **Tự nhập nhiều mã** (thấy trên Nhanh 25/12: mỗi dòng một mã, tối đa 10.000): `codes` 1 đến 10.000 mã, dạng của mã lẻ đang dùng (3 đến 32 ký tự, chữ không dấu, số, gạch ngang). Trùng nhau trong danh sách hoặc trùng mã đã có → 409 `code_taken` (mã sẵn có), kèm tối đa 20 mã trùng, không tạo mã nào.
- Đợt nhân viên tạo tối đa 20.000 mã như Nhanh; đợt của website giữ giới hạn cũ.
- Không đặt `perCustomerLimit`; đơn hủy trả lại lượt: giữ `release_on_cancel` mặc định đúng.

- [x] **Bước 1: test thất bại.** `TestCreateBatch_MaxUses` (đợt 3 mã, mỗi mã 2 lần: lần 3 bị từ chối; hủy một đơn → dùng lại được). `TestCreateBatch_OldTemplate` (template thiếu `max_uses` đọc ra 1). `TestCreateBatch_Codes` (2 mã; khác hoa thường coi là trùng). `TestCreateBatch_CodesTaken` (1 trong 3 mã đã có → không mã nào được tạo). `TestCreateBatch_Limit` (20.000 nhận, 20.001 → 400 `invalid_input`). `TestCreateBatch_Idempotent`.
- [x] **Bước 2:** vet → sửa → `make gen` → `go build ./...` → reviewer ĐẠT (`model: opus`) → commit → pull request → CI xanh → báo điều phối đánh ✅.

## PR KM-2. Sửa, tắt, xóa một đợt

**Model:** Opus. **Tệp:** tạo `migrations/08xx_coupon_batch_manage.sql`, `internal/modules/promotion/batch_manage.go` và test; sửa `queries/promotion/manage.sql`, `internal/httpapi/{handlers_promotion,errors_promotion}.go`, `openapi/openapi.yaml`.

- Migration: `coupon_batches` thêm `status` (`active`, `disabled`), `version`, `updated_at`, `valid_from`, `valid_to`; điền từ `template`. Cấp quyền UPDATE các cột sửa được và DELETE cho `crm_app`.

```go
type BatchPatch struct { Name *string; Status *string; ValidFrom, ValidTo *time.Time; MaxUses *int32; DiscountKind *string; Value *int64; MaxDiscount **int64; MinSubtotal *int64 }
func (w Writer) UpdateBatch(ctx context.Context, tx pgx.Tx, a Actor, id uuid.UUID, version int64, p BatchPatch) (Batch, error)
func (w Writer) DeleteBatch(ctx context.Context, tx pgx.Tx, a Actor, id uuid.UUID, version int64) error
```

- API: `updateCouponBatch` (`PATCH /api/v1/coupon-batches/{id}`), `deleteCouponBatch` (`DELETE`). Đường dẫn theo đúng nhóm `getCouponBatch` đang có.
- Khóa: đợt trước, rồi các mã của đợt theo `id` tăng dần (ADR-46 nhóm 10). Đường dùng mã khóa từng dòng mã, nên hoặc đơn vào trước, hoặc thấy mã đã tắt.
- Chưa mã nào dùng → sửa được mọi ô, trừ số lượng, tiền tố, danh sách mã. Đã có mã dùng (`used_count > 0` hoặc từng có lượt) → chỉ tên, hạn cuối, số lần sử dụng, trạng thái; ô khác → 409 `coupon_locked_after_use`, cùng luật với mã lẻ.
- Số lần sử dụng mới nhỏ hơn số đã dùng của bất kỳ mã nào → 422 `max_uses_below_used` (sẵn có).
- Bật lại đợt: chỉ bật các mã do lần tắt đợt đó tắt. Mã nhân viên đã tắt riêng trước đó giữ nguyên tắt, đánh dấu bằng cột `coupons.disabled_by_batch`.
- Xóa: chỉ khi chưa mã nào dùng và chưa mã nào trao. Ngược lại → 409 `coupon_locked_after_use`, màn gợi ý tắt.
- Đợt có `purpose` khác `manual` → 409 `batch_managed_by_website`.
- Kèm hai điểm chủ shop duyệt 25/12: chọn bật hay tắt ngay lúc tạo (`status` ở `createCoupon`, `createCouponBatch`); bỏ trần giảm bằng `maxDiscount: null` ở `updateCoupon`, `updateCouponBatch`. `UpdateBatch` trả đợt trước và sau, `DeleteBatch` trả đợt trước khi xóa, để ghi audit.
- Audit một dòng cho cả đợt, không một dòng mỗi mã. Đợt 20.000 mã: đo thời gian trên CI, ghi vào báo cáo; quá 5 giây thì dừng, báo điều phối.

- [x] **Bước 1: test thất bại.** Năm test ở "Chỗ dễ sai" thuộc PR này, thêm `TestBatchEnable_KeepsOwnDisabled`, `TestDeleteBatch_Given` → 409, `TestUpdateBatch_Conflict`, `TestUpdateBatch_ExtendAfterUse` (đã dùng, kéo hạn cuối → mã dùng được tiếp), `TestBatch_OtherTenant`.
- [x] **Bước 2:** như KM-1.

## PR KM-3. Danh sách gộp, trạng thái từng mã

**Model:** Opus. **Tệp:** tạo `internal/modules/promotion/programs.go`, `programs_dynsql.go` và test; sửa `queries/promotion/manage.sql`, `internal/httpapi/handlers_promotion.go`, `openapi/openapi.yaml`.

```go
type Program struct { Kind string; ID uuid.UUID; Name, Code, Prefix string; Purpose string; Quantity, UsedCount, GivenCount int64; CodeLength int
  DiscountKind string; Value int64; MaxDiscount *int64; MinSubtotal int64; ValidFrom, ValidTo time.Time; Status string; States []string; Version int64; CreatedAt time.Time }
type ProgramFilter struct { State, Q, Code string; ActiveFrom, ActiveTo *time.Time; Cursor string; Limit int; Now time.Time }
func ListPrograms(ctx context.Context, tx pgx.Tx, f ProgramFilter) ([]Program, string, error)
func CountPrograms(ctx context.Context, tx pgx.Tx, now time.Time) (ProgramCounts, error)
```

- Một dòng là một mã lẻ (`batch_id IS NULL`, `Kind = "coupon"`) hoặc một đợt (`Kind = "batch"`). Sắp theo lúc tạo mới nhất, rồi `id`; con trỏ gồm cả hai.
- Tab, đã đối bằng dòng thật trên Nhanh 25/12 (chương trình hết hạn mà trạng thái vẫn bật nằm ở "Ngừng khuyến mại"):

| Tab | Điều kiện |
|---|---|
| Đang khuyến mại | Đang bật, trong hạn, còn lượt |
| Sắp khuyến mại | Đang bật, chưa tới ngày |
| Chưa kích hoạt | Đang tắt, dù còn hạn hay hết hạn |
| Ngừng khuyến mại | Đang bật, đã hết hạn hoặc mọi mã hết lượt |

- Một hàm sinh điều kiện dùng chung cho danh sách và số đếm. `nearly_used_up` là nhãn, tính trên tổng lượt của đợt.
- Đợt của website hiện trong danh sách như trên Nhanh, `purpose` để màn ẩn Sửa, Xóa.
- API: `listPromotionPrograms` (`GET /api/v1/promotion/programs`), `countPromotionPrograms` (`…/counts`). `listCoupons` thêm lọc `codeState` và trường `codeState`: `new`, `used` (hết lượt), `cancelled` (mã tắt), `given`. Ưu tiên khi trùng: tắt → hết lượt → đã tặng → mới.
- Khi làm: màn đọc chi tiết mã lẻ và đợt bằng một đường chung `getPromotionProgram` (`GET /api/v1/promotion/programs/{kind}/{programId}`), nên `revenue`, `remainingUses`, `maxUses` nằm ở đó, không thêm vào `getCouponBatch`. Migration `0821` thêm index mã lẻ.
- Doanh số chỉ tính đơn đã giao, dùng hàm đang có `queries.DeliveredGoods`.

- [x] **Bước 1: test thất bại.** `TestPrograms_States` (bảng ca bốn tab, gồm hết hạn hôm nay lúc 23:59 giờ Việt Nam, tắt và hết hạn, đợt hết lượt một phần). `TestPrograms_CountMatchesList`. `TestPrograms_Paging` (45 dòng lẫn hai loại, 5 dòng cùng giây, trang 20: không sót, không lặp). `TestPrograms_WebBatchShown`. `TestCodeState`. `TestBatchRevenue_CancelledOrder` (đơn hủy không tính).
- [x] **Bước 2:** như KM-1. Kèm `EXPLAIN` với 200 đợt, 100.000 mã.

---

# Đợt mở khóa 28/12/2026: Chiến dịch, Quà sinh nhật, Flash sale

Spec: `khuyen-mai.md` việc 6, 7, 8. Quyền: PR 14 ở `don-hang-may-chu.md`.

| PR | Việc | Màn nào chờ | Cổng |
|---|---|---|---|
| KM-4 | Nơi áp, danh mục con, báo trùng | Màn 6 | Không |
| KM-5 | Giá chiến dịch ở đơn nhân viên lên | Màn 6, form đơn | KM-4 |
| KM-6 | Mã sinh nhật dùng ở đơn nhân viên | Màn 8 | Không |

Flash sale: máy chủ đủ, không có PR.

**Chỗ dễ sai, người soát xem kỹ:**
1. Web hiện một giá, giỏ hàng tính một giá. `TestCampaign_ChildCategory_WebQuoteMatches` (KM-4).
2. Chiến dịch "Chỉ website" lọt vào đơn nhân viên. `TestStaffCampaign_WebOnlyIgnored` (KM-5).
3. Sửa đơn cũ làm đổi giá món đã chốt với khách. `TestEditOrder_KeepsCampaignPrice` (KM-5).
4. Vừa giảm chiến dịch vừa giảm tay một dòng. `TestStaffCampaign_ManualWins` (KM-5).
5. Chiến dịch cấm mã mà đơn nhân viên vẫn áp được mã. `TestStaffCampaign_NoCoupon` (KM-5).

## PR KM-4. Nơi áp, danh mục con, báo trùng

**Model:** Opus. **Tệp:** migration `08xx_web_campaign_applies_to.sql`; `internal/modules/promotion/webcampaign.go`, `webcampaign_price.go`, test; `queries/promotion/web_campaigns.sql`; `internal/httpapi/handlers_web_campaigns.go`; `openapi/openapi.yaml`.

- Cột `applies_to text NOT NULL DEFAULT 'web' CHECK (applies_to IN ('web', 'all_orders'))`. API: `appliesTo`. Chiến dịch cũ giữ "Chỉ website".
- **Danh mục con, mở rộng ở một chỗ:** `attachTargets` điền thêm `CoverIDs`: với phạm vi danh mục là các đích cộng mọi danh mục con còn dùng; phạm vi khác thì bằng `TargetIDs`. `CampaignCovers`, `computePreview` và số sản phẩm ở `TargetCategories` đều dùng nó.
- Website tự lọc sản phẩm theo `targetIds` nhận từ CRM (`campaignCovers` ở `src/server/campaigns/rules.ts`). Vì vậy **danh sách công bố cho web trả `targetIds` đã mở rộng**, không phải sửa mã web. API của nhân viên vẫn trả đúng mục đã chọn.
- Đổi cây danh mục, hoặc đổi danh mục của sản phẩm, khi chiến dịch đang chạy → giá đổi theo ngay. Bộ đệm web phải được báo; kiểm đường báo hiệu hiện có của danh mục.
- Xem trước thêm `overlapCount`: số sản phẩm trong phạm vi đang ở một chiến dịch khác đã bật và chồng giờ. Không đưa vào phép so "xem trước khớp".

- [ ] **Bước 1: test thất bại.** Test 1 ở trên; sửa `TestCampaignCovers` (nay khẳng định không tính danh mục cha); `TestPreview_ChildCategory`, `TestPreview_Overlap`, `TestPublicCampaign_ExpandedTargets`, `TestCampaign_MovedCategory`, `TestCampaign_AppliesToDefault`.
- [ ] **Bước 2:** vet → sửa → `make gen` → `go build ./...` → `reviewer` ĐẠT (`model: opus`) → commit → pull request → CI xanh → đánh ✅.

## PR KM-5. Giá chiến dịch ở đơn nhân viên lên

**Model:** Opus. **Tệp:** `internal/modules/promotion/webcampaign.go`; `internal/modules/order/create_m2.go`, `create_coupon.go`, `edit.go`, tạo `staff_campaign.go`, test; `internal/modules/conversation/internal/live/claim.go`; `internal/httpapi/handlers_order.go`; `openapi/openapi.yaml`.

- `ActiveForVariants` thêm tham số nơi hỏi: web lấy mọi chiến dịch, đơn nhân viên chỉ lấy `all_orders`.
- Đọc giá cho màn: `quoteStaffCampaigns` (`POST /api/v1/orders/campaign-prices`, quyền `order.create`), nhận tối đa 100 biến thể, trả tên chiến dịch, %, số tiền giảm mỗi cái, có cho dùng mã không. Chỉ đọc.
- Dòng đơn thêm `campaign: { id, unitDiscount }`:
  - Có gửi → máy chủ tính lại. Đúng → ghi giảm và bốn cột `web_campaign_*`, `no_coupon` như đơn web (`SetOrderItemWebCampaign`). Khác hoặc hết giờ → 409 `campaign_changed` kèm giá mới, không tạo đơn.
  - Không gửi → theo giá và giảm nhân viên gõ, không dính chiến dịch.
  - Gửi cùng `unitPrice` hay `lineDiscount` khác 0 → 400 `invalid_input`.
- Giảm chiến dịch không phải giảm tay: người không có `order.discount` vẫn lên được đơn có chiến dịch.
- **Sửa đơn:** dòng giữ nguyên giữ phần giảm mỗi cái đã lưu, kể cả khi chiến dịch đã hết; đổi số lượng thì nhân lại. Nhân viên sửa giá hay giảm dòng → xóa dấu chiến dịch của dòng. Dòng mới theo luật tạo đơn.
- Chốt đơn Live không có người xem giá: máy chủ tự áp chiến dịch đang chạy.
- Sao chép đơn: hỏi giá chiến dịch lúc này, không chép giảm cũ. Đơn đổi hàng, đơn khách trả: không áp.
- Đơn khách trả lại của đơn có chiến dịch: tiền hoàn theo giá sau giảm. Có test.
- Mã giảm giá: dòng cấm mã nằm ngoài nền mã, dùng lại `couponBases`.

- [ ] **Bước 1: test thất bại.** Test 2 đến 5 ở trên, thêm `TestStaffCampaign_Create`, `TestStaffCampaign_Changed`, `TestStaffCampaign_NoDiscountPermission`, `TestEditOrder_CampaignQty`, `TestEditOrder_NewLineCampaign`, `TestLiveClaim_Campaign`, `TestReturn_CampaignRefund`, `TestCampaignRevenue_StaffOrders`. Test đơn web đang có phải xanh nguyên.
- [ ] **Bước 2:** vet → sửa → `make gen` → `go build ./...` → `reviewer` ĐẠT (`model: opus`) → commit → pull request → CI xanh → đánh ✅. Đổi luật giá nên thêm một ADR.

## PR KM-6. Mã sinh nhật dùng ở đơn nhân viên

**Model:** Sonnet. **Tệp:** `internal/modules/promotion/birthday_run.go` và test.

- Mã phát mới không giới hạn kênh (`Channels` rỗng là mọi kênh). Mã vẫn gắn SĐT, một lượt; `ownsBoundPhone` chặn khách khác dùng.
- Mã đã phát trước đó giữ nguyên, chỉ dùng trên web.

- [ ] **Bước 1: test thất bại.** `TestBirthdayCoupon_StaffOrder` (đúng khách → được giảm; khách khác → từ chối), `TestBirthdayCoupon_WebStillWorks`.
- [ ] **Bước 2:** vet → sửa → `make gen` → `go build ./...` → `reviewer` ĐẠT (`model: opus`) → commit → pull request → CI xanh → đánh ✅.
