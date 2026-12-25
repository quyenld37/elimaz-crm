# CTV, phần máy chủ (việc 9, 10): plan kỹ thuật

> **Cho phiên code:** mỗi mục "PR" là một nhánh và một pull request. Làm lần lượt, bước nào xong đánh dấu `- [x]`.
> Đọc trước: `luat-chung-3-module.md`. Tiến độ ghi ở `tien-do-cac-module-con-lai.md`. Tên hàm lấy từ `main` ngày 25/12: trước khi code đọc lại, khác thì theo mã.

**Mục tiêu:** đường tiền hoa hồng có test canh; hoa hồng được duyệt đúng điều kiện chủ shop chốt 24/12; xóa CTV là gắn cờ, không mất dữ liệu; danh sách lọc được theo nhóm và có tổng số.

**Cách làm:** module `affiliate` đã đủ luồng, chỉ sửa đúng bốn chỗ. Test viết trước, sửa sau. **Công nghệ:** Go, pgx, sqlc, ogen, goose. **Spec:** `docs/plan/ctv.md` việc 9, 10. **Làn:** B.

**Đối mã 25/12, plan module chưa ghi:**
- Đổi `RequireCODSettled` trong `DefaultSettings()` **chưa đủ**: shop đã bấm Lưu cài đặt một lần thì bản đã lưu (`true`) thắng mặc định. Phải sửa cả bản đã lưu.
- Điều kiện "đơn Thành công": hoa hồng chỉ sang Chờ duyệt khi đơn đã giao, hãng đảo lại thì quay về Dự kiến. Nhưng việc đổi này chạy nền sau khi đơn đổi; đúng lúc đó mà tới giờ duyệt thì vẫn duyệt nhầm. Thêm một điều kiện vào câu kiểm là hết.
- Xóa bằng cờ mà giữ SĐT: SĐT và tài khoản web đang là duy nhất trong shop, nên người đã xóa **không bao giờ đăng ký lại được**. Phải đổi thành duy nhất trong số CTV chưa xóa.

## Chỗ dễ sai, người soát xem kỹ

1. Hủy kỳ chi rồi lập lại, một khoản vào hai kỳ. `TestCancelRun_CommissionsReturnOnce` (CTV-1).
2. Đơn hãng vừa đảo "đã giao" mà hoa hồng vẫn được duyệt. `TestApproveDue_ReversedBeforeEvent` (CTV-2).
3. Bản cài đặt đã lưu vẫn đòi tiền COD, hoặc migration đè mất cài đặt khác. `TestMigration_CodSettledOff` (CTV-2).
4. Xóa CTV còn tiền, còn kỳ chi mở. `TestErase_BalanceOpen` (CTV-3).
5. CTV đã xóa đăng ký lại mà nhận lại số dư, mã cũ, hồ sơ nhận tiền cũ. `TestApply_AfterErase` (CTV-3).

## Thứ tự và cổng chặn

| PR | Việc | Màn nào chờ | Cổng |
|---|---|---|---|
| CTV-1 | Test 5 đường tiền chưa có test | Không; phải xong trước kỳ thử | Không |
| CTV-2 | Điều kiện duyệt hoa hồng | Việc 4, 6 | CTV-1 |
| CTV-3 | Xóa bằng cờ, đăng ký lại | Việc 2 | Không |
| CTV-4 | Lọc nhóm, lọc Đã xóa, tổng số dòng | Việc 1, 4 | CTV-3 |

`internal/modules/affiliate` chưa nằm trong `HIGH_RISK_DIRS`: phiên code tự gọi `reviewer`. Quyền: dùng khóa đang có.

---

## PR CTV-1. Test 5 đường tiền chưa có test

**Model:** Opus. **Tệp:** tạo `internal/modules/affiliate/payout_edge_test.go`, `attribution_staff_test.go`, dùng lại `newFlowEnv` của `flow_test.go`. **Không sửa mã chạy thật.** Test lộ lỗi thật thì dừng, báo điều phối.

Ca đầy đủ ở `docs/plan/ctv.md` việc 10. Tên test:

- [ ] **Bước 1:** `CancelRun`: `TestCancelRun_CommissionsReturnOnce` (kỳ 2 khoản → hủy → lập kỳ mới, mỗi khoản có đúng một lần, tổng bằng nhau), `TestCancelRun_HasPaid`, `TestCancelRun_ClosedOrCancelled`, `TestCancelRun_Conflict`.
- [ ] **Bước 2:** `MarkFailed`: `TestMarkFailed_Reason` (2 ký tự; 501 byte), `TestMarkFailed_ReleasesCommissions`, `TestMarkFailed_LastOneClosesRun`, `TestMarkFailed_OthersKeepRunOpen`, `TestMarkFailed_WrongStatus`.
- [ ] **Bước 3:** `UnlockPayouts`: `TestUnlockPayouts_AfterMatch`, `TestUnlockPayouts_Refused` (không khóa; chưa đối soát; lần gần nhất lệch).
- [ ] **Bước 4:** `ReviewAttribution`: `TestReview_Release`, `TestReview_RejectReversesLedger`, `TestReview_Refused`. `SetOrderAttribution`: `TestSetAttribution_New`, `TestSetAttribution_Remove`, `TestSetAttribution_Change`, `TestSetAttribution_Locked`, `TestSetAttribution_Refused` (lý do ngắn, kênh khác web, CTV không hoạt động, chưa có ghi nhận mà bỏ), `TestSetAttribution_Conflict`.
- [ ] **Bước 5:** mỗi test có tiền kiểm cả `GetBalances` lẫn tổng dòng sổ. vet → reviewer ĐẠT (`model: opus`) → commit → pull request → CI xanh → báo điều phối đánh ✅.

## PR CTV-2. Điều kiện duyệt hoa hồng

**Model:** Opus. **Tệp:** tạo `migrations/08xx_affiliate_cod_settled_off.sql`; sửa `queries/affiliate/orders.sql`, `internal/modules/affiliate/{settings,orders}.go`, `flow_test.go`; tạo `internal/modules/affiliate/approve_test.go`.

- `OrderApprovable` trả thêm `delivered`: `o.status = 'delivered' AND o.deleted_at IS NULL`. `ApproveDue` đòi thêm cột này. Đơn chưa đạt thì bỏ qua lượt này, lượt sau xét lại, không đổi trạng thái hoa hồng.
- Đơn đã trả hết hàng (`returned`) thì hoa hồng đã đảo về 0 theo đường đang có, không cần duyệt.
- `DefaultSettings()`: `RequireCODSettled: false`. Giữ ô cài đặt và mã kiểm COD để sau này bật lại được; màn khóa ô này.
- Migration: chỉ sửa khóa `requireCodSettled` trong `value` của dòng `key = 'affiliate'`, `version + 1`; dòng không có khóa này để nguyên. Chạy qua mọi shop: tắt rồi bật lại `FORCE ROW LEVEL SECURITY` như migration 0541. Chiều lùi không đổi dữ liệu.
- Kiểm duyệt vẫn đủ: ghi nhận không bị giữ, không có phiếu trả đang mở, hết 14 ngày.

- [ ] **Bước 1: test thất bại.** `TestApproveDue_CodNotSettled` (đơn thu hộ đã giao, 14 ngày, tiền chưa về → Được duyệt). `TestApproveDue_ReversedBeforeEvent` (đơn quay về đã xác nhận, sự kiện chưa chạy → không duyệt; giao lại, đủ 14 ngày mới → duyệt). `TestApproveDue_ReturnOpen` (phiếu trả đang mở → chờ; phiếu hủy → duyệt). `TestApproveDue_WaitBoundary` (thiếu 1 giây → chưa; đúng 14 ngày → duyệt). `TestMigration_CodSettledOff` (hai shop, một shop đã đổi ngưỡng chi 300.000: ngưỡng còn nguyên).
- [ ] **Bước 2:** vet → sửa → `make gen` → `go build ./...` → reviewer ĐẠT (`model: opus`) → commit → pull request → CI xanh → báo điều phối đánh ✅.

## PR CTV-3. Xóa bằng cờ, đăng ký lại

**Model:** Opus. **Tệp:** tạo `migrations/08xx_affiliate_soft_erase.sql`, `internal/modules/affiliate/erase_test.go`; sửa `internal/modules/affiliate/affiliates.go`, `queries/affiliate/affiliates.sql`, mô tả `eraseAffiliatePersonalData` ở `openapi/openapi.yaml`.

| Hướng cho SĐT của người đã xóa | Được | Mất | Quyết |
|---|---|---|---|
| Duy nhất trong số CTV chưa xóa | Đăng ký lại được; dữ liệu cũ còn nguyên | Một SĐT có thể có 2 hồ sơ, một cái đã xóa | **Chọn** |
| Giữ nguyên ràng buộc | Không cần migration | Người từng bị xóa kẹt mãi | Không |
| Ghi đè SĐT như hiện nay | Không cần migration | Trái lời chủ shop 24/12 | Không |

- Migration: bỏ `affiliates_phone_key` và `affiliates_web_account_key`, tạo lại **cùng tên** dạng unique index `WHERE erased_at IS NULL` để `affiliateConflict` vẫn nhận ra.
- `ErasePersonalData` chỉ đặt `erased_at`; bỏ `EraseProfile` và các dòng ghi đè. Giữ nguyên điều kiện: Đã đóng hoặc Từ chối, hết số dư, không có kỳ chi mở. Gọi lần hai không đổi gì. Audit một dòng, không có SĐT.
- `GetAffiliateByWebAccount` chỉ lấy hồ sơ chưa xóa. Đăng ký lại là hồ sơ **mới**: không mã cũ, không số dư, phải xác thực lại. Mã cũ đã nghỉ không cấp lại cho ai.
- Mọi lệnh ghi vào hồ sơ đã xóa → `ErrInvalidTransition`: sửa, xác thực, duyệt, đổi mã, đổi trạng thái, điều chỉnh số dư, gắn vào đơn.
- API vẫn không trả SĐT, email của hồ sơ đã xóa (`affiliateOut` đang làm). Xem số nhận tiền vẫn cần quyền và có nhật ký, để kế toán tra thuế.
- Dòng đã xóa theo cách cũ (`ERASED-…`) không khôi phục được, để nguyên. Tên operation giữ nguyên.

- [ ] **Bước 1: test thất bại.** `TestErase_KeepsData` (SĐT, email, kênh, ghi chú, hồ sơ nhận tiền còn nguyên; có `erased_at`). `TestErase_BalanceOpen` (còn dự kiến, chờ duyệt, được duyệt, kỳ chi mở: từng ca). `TestErase_ActiveRefused`. `TestErase_Twice`. `TestErase_WritesRefused` (từng lệnh ở trên). `TestApply_AfterErase` (cùng SĐT, cùng tài khoản web → hồ sơ mới, số dư 0; hồ sơ thứ ba cùng SĐT → `ErrPhoneTaken`).
- [ ] **Bước 2:** vet → sửa → `make gen` → `go build ./...` → reviewer ĐẠT (`model: opus`) → commit → pull request → CI xanh → báo điều phối đánh ✅.

## PR CTV-4. Lọc nhóm, lọc Đã xóa, tổng số dòng

**Model:** Sonnet. **Tệp:** sửa `queries/affiliate/{affiliates,orders}.sql`, `internal/modules/affiliate/{affiliates,orders}.go` và test, `internal/httpapi/handlers_affiliate.go`, `openapi/openapi.yaml`.

```go
type ListFilter struct { Status, Search, Tier string; Erased bool }
func List(ctx context.Context, tx pgx.Tx, f ListFilter, before *uuid.UUID, limit int, now time.Time) ([]Row, error)
func Count(ctx context.Context, tx pgx.Tx, f ListFilter) (int, error)
```

- API: `listAffiliates` nhận thêm `tier`, `erased`; trả thêm `total`. `listAffiliateCommissions` nhận thêm `q` (mã CTV hoặc mã đơn) vì ô tìm của Sổ hoa hồng cần; trả thêm `total`.
- Mặc định bỏ hồ sơ đã xóa khỏi danh sách và số đếm trên tab. `erased=true` chỉ trả hồ sơ đã xóa. Sổ hoa hồng, kỳ chi cũ, báo cáo vẫn hiện tên người đã xóa.
- `counts` tính theo cùng ô tìm và nhóm, để số trên tab bằng số dòng trong tab.

- [ ] **Bước 1: test thất bại.** `TestList_Tier`, `TestList_ErasedHidden` (3 hồ sơ, 1 đã xóa → 2; `erased` → 1), `TestList_TotalMatchesPages` (60 dòng, trang 20: 3 trang, không lặp, `total` = 60 ở mọi trang), `TestList_CountsMatchTabs`, `TestCommissions_Search` (mã CTV; mã đơn; ký tự `%` coi là chữ thường).
- [ ] **Bước 2:** vet → sửa → `make gen` → `go build ./...` → reviewer ĐẠT → commit → pull request → CI xanh → báo điều phối đánh ✅.

## Giữ nguyên, đã đối với cách làm chung

- **Hoàn hàng sau khi đã trả hoa hồng:** số dư âm, trừ dần ở kỳ sau. [Tapfiliate](https://support.tapfiliate.com/en/articles/3084530-how-do-negative-commissions-work-on-tapfiliate), phần mềm quản lý CTV nhiều nơi dùng, cũng làm vậy.
- **Thuế 10% từ 5.000.000đ mỗi lần chi:** khớp mức mới từ 01/07/2026 theo [Nghị định 253/2026](https://www.sapo.vn/blog/nghi-dinh-253-2026-nd-cp). Chưa thấy nguồn nói thẳng về hoa hồng CTV: kế toán vẫn phải xác nhận trước kỳ chi thật.
