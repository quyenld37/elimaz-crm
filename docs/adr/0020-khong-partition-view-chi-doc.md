# ADR-20 — Không partition ở bản đầu; báo cáo trên view; module công bố view chỉ đọc

Trạng thái: đã duyệt (spec 07-adr, 12/11/2026)
Ngày: 12/11/2026
Kiểm bằng: `TestSQLUsageProductCode`, `TestSQLUsageViewRules` (tests/arch/sqlusage_test.go); `TestViewsDocMatchesDatabase` (tests/arch/viewsdoc_test.go); internal/platform/schedules/cleanup_test.go; báo cáo M6: `TestSnapshotProperty`, `TestStock_SnapshotNotRecomputed`, `TestDashboard_ExplainNoSeqScan`, `TestOrderSet_ExplainNoSeqScan`, `TestReportsPerf` (internal/modules/reporting)

Nội dung đầy đủ: spec `docs/crm/specs/2026-11-10-crm-rieng/07-adr.md`, mục ADR-20. Tệp này không chép lại quyết định.

Không partition; dọn dữ liệu cũ bằng việc định kỳ xóa theo lô. Báo cáo là câu SQL trên view; chỉ chụp tồn theo ngày.
Mỗi module công bố view chỉ đọc; lớp truy vấn được ghép các view đó; ghi vào bảng module khác vẫn bị cấm.

## Kiểm ở đâu

- Điểm 1 (dọn theo lô): `TestCleanupRemovesOnlyOldRows`, `TestCleanupBatchLimit` (internal/platform/schedules/cleanup_test.go).
- Điểm 2 (báo cáo trên view, chụp tồn theo ngày; Task M6-21 trỏ): câu báo cáo chỉ đọc view của module khác —
  `TestSQLUsageViewRules` (quét cả `internal/modules/reporting/*_dynsql.go`, `queries/reporting/`); không Seq Scan bảng
  lớn, không bảng tổng hợp — `TestDashboard_ExplainNoSeqScan`, `TestOrderSet_ExplainNoSeqScan`,
  `TestCarriersExplainNoSeqScan`, `TestBestSellers_ExplainNoSeqScan`, `TestMovementsExplainNoLedgerSeqScan`,
  `TestStockExplainSKUPrefix` (internal/modules/reporting/*_dynsql_test.go), `TestReportsPerf` (nhãn `perf`, dữ liệu
  gấp 10 lần, số đo ở `docs/do-luong/bao-cao-m6.md`); chụp tồn theo ngày = tổng sổ tới mốc, chạy trễ, trùng, bù ngày —
  `TestSnapshotProperty`, `TestSnapshot_CatchUp`, `TestSnapshot_Concurrent`, `TestSnapshot_AppendOnlyAfterLateLedger`
  (snapshot*_test.go); tồn ngày đã qua đọc bản chụp, không tính lại — `TestStock_SnapshotNotRecomputed`; báo cáo chạy
  transaction chỉ đọc, không chạy song song trong PostgreSQL — `TestInteractiveReadOnly`, `TestInteractiveSettings`
  (interactive_test.go); dọn lần chạy theo lô — `TestRuns_Cleanup` (cleanup_test.go).
- Xem lại khi (spec): tổng quan 31 ngày ở quy mô đủ (730.000 đơn) — số đo và lựa chọn ở `docs/nghiem-thu/m6.md`.
- Điểm 3 (chỉ đọc view đã công bố, không ghi bảng module khác): `TestSQLUsageProductCode`, `TestSQLUsageViewRules`
  (tests/arch/sqlusage_test.go); `TestViewsDocParses`, `TestViewsDocMatchesDatabase` (tests/arch/viewsdoc_test.go);
  luật (f) "internal/queries chỉ đọc view" trong `TestBoundariesNotCalledModule` (tests/arch/boundaries_test.go).
