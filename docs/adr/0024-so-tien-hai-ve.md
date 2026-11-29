# ADR-24 — Sổ tiền ghi hai vế

Trạng thái: đã duyệt (spec 07-adr, 12/11/2026); bổ sung ADR-07, ADR-23
Ngày: 12/11/2026
Kiểm bằng: `TestDatabaseRejectsUnbalancedTransfer`, `TestDatabaseRejectsLaterUnbalancedLine` (internal/modules/cash/cod_test.go); `TestCODLedgerProperty` (internal/modules/cash/property_test.go); M3: thu tiền, hoàn `TestPostings_TI01PickupThenDelivered`, `TestPostings_VC08DeliveredReplayed`, `TestPostings_ReturnBeforeDelivery`, `TestPostings_ReversalBeforeRemit` (internal/modules/cash/postings_test.go); phí, điều chỉnh, đảo, lệch bị chặn `TestFeeAndAdjustmentReason`, `TestTI10_DatabaseRejectsBadTransfer`, `TestReverseConcurrent` (internal/modules/cash/ledger_test.go); bảng kê `TestConfirm_TI02` (internal/modules/cash/internal/statement/confirm_test.go), `TestProperty_MatchConfirm` (internal/modules/cash/internal/statement/property_test.go); điều chỉnh có xem trước `TestAdjust_TI08ReverseRemitted` (internal/modules/cash/internal/adjust/adjust_test.go); đối chiếu đêm `TestNightly_TI03` (internal/modules/cash/internal/reconcile/nightly_test.go); quy luật `TestCODLedgerM3Property` (internal/modules/cash/ledger_property_test.go), `TestPostings_PropertyApplyTrackingJourneys` (internal/modules/cash/postings_property_test.go), `TestRules_PropertyBalancedAndStable` (internal/modules/cash/internal/postings/rules_test.go); sổ hoa hồng: chưa có, làm ở P2

Nội dung đầy đủ: spec `docs/crm/specs/2026-11-10-crm-rieng/07-adr.md`, mục ADR-24. Tệp này không chép lại quyết định.

Sổ COD và sổ hoa hồng ghi hai vế: mỗi bút toán gồm từ hai dòng trở lên, mỗi dòng thuộc một ngăn, tổng các dòng bằng 0;
một trigger kiểm lúc commit. Chống trùng đặt ở bút toán (`idempotency_key`). Sổ tồn giữ một vế.

## Kiểm ở đâu

- Bút toán lệch bị từ chối lúc commit: `TestDatabaseRejectsUnbalancedTransfer`, `TestDatabaseRejectsLaterUnbalancedLine` (internal/modules/cash/cod_test.go).
- Chuỗi sự kiện ngẫu nhiên, tổng mọi ngăn bằng 0 (rapid): `TestCODLedgerProperty` (internal/modules/cash/property_test.go).
- Chống trùng ở bút toán: `TestPostValidatesAndIsIdempotent`, `TestConsumerIsIdempotent` (internal/modules/cash/cod_test.go).
- Hoàn, bảng kê, điều chỉnh trong chuỗi sự kiện (M3, Task 140 đối chiếu): `TestPostings_ReturnBeforeDelivery`,
  `TestConfirm_TI02`, `TestConfirm_DuplicateBeforeDelivered`, `TestAdjust_TI08ReverseRemitted`, `TestNightly_TI03`
  (dòng "Kiểm bằng" ở trên). Sổ hoa hồng: chưa có, làm ở P2.
