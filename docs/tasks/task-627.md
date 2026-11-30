# Task 627 — Ổn định kế hoạch Lệch đối soát (test 613 chập chờn)

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m6-bao-cao.md` (task điều phối giao 30/11, sửa test chập chờn của Task 613; chủ shop 30/11: "lỗi này là phải fix"; M6 bắt đầu khi M5 chưa đóng: chủ shop miễn điều kiện M1–M5 đóng, 27/11). Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có. Chữ ký `store.ListDiscrepancies` (mã sinh) giữ nguyên tham số và cột trả (chỉ đổi bảng ở nhánh "phần còn mở"); bên gọi duy nhất `internal/modules/cash/internal/lists/discrepancies.go` (qua `Service.ListDiscrepancies`, handler `handlers_cod_statements.go:320`) không đổi.
- Gói phụ thuộc ngược (go list): mã Go chỉ đổi ở `internal/modules/cash/internal/store` (sinh lại) và test của `internal/modules/cash`; gói nhập cash (httpapi, fulfillment, conversation, files, codtest, cmd/crm, tests/e2e) không đổi mã, chạy test qua ci-task (migration mới chạy ở mọi database test).
- Operation OpenAPI bị chạm, oasdiff: không (hợp đồng `listCodDiscrepancies` giữ nguyên).
- Chỗ dùng trên màn hình: không đổi (màn Lệch đối soát nhận đúng dữ liệu như cũ).
- Câu sqlc, bảng, pha migration: câu `ListDiscrepancies` (`queries/cash/lists.sql`) nhánh "phần còn mở" đọc bảng mới `cash.cod_open_remainders` thay cho `cash.cod_open_holdings WHERE has_remitted`. Migration mới `0609_cash_open_remainders.sql` (số trống ở main và mọi nhánh task-*, dải M6 0600–0699; 0608 là của Task 613): pha mở rộng (bảng, RLS, quyền chỉ đọc cho crm_app, hàm + trigger AFTER INSERT OR UPDATE trên `cod_open_holdings` (xóa qua khóa ngoại ON DELETE CASCADE), điền dữ liệu) và một lệnh thu hẹp `DROP INDEX cash.cod_open_holdings_remitted` (index một phần Task 613, không câu nào còn dùng; có dòng `-- contract:`). Cột `has_remitted` giữ (là nguồn của bảng mới).
- Test sẽ chạy: `TestListDiscrepancies_OpenRemainderReadsFlagged` ≥ 30 lần liền; `TestOpenHoldings_HasRemitted`, `TestOpenHoldings_FollowLedger` (thêm kiểm bảng mới); cả gói cash và gói phụ thuộc qua ci-task (migration thu hẹp → ci-task chạy toàn bộ theo luật Task 473).

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` không có gì về kế hoạch truy vấn; mẫu bảng số dư do trigger ghi: `migrations/0332_cash_open_holdings.sql` (bảng, `platform.enable_tenant_rls`, GRANT SELECT, hàm SECURITY DEFINER `search_path = ''`, điền từng tenant), cờ và trigger `0608`.
- Dùng lại / viết mới vì: dùng lại đúng mẫu 0332/0608 cho bảng mới; dùng lại `requireOpenRemainderReadsFlagged`, `newCODEnv`, `poster` trong test. Viết mới bảng vì không có cách nào khác ép PostgreSQL không quét cả `cod_open_holdings` (không có gợi ý kế hoạch; xem Quyết định).

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

- 5.1 Chủ dữ liệu: bảng mới ở schema `cash` (module cash sở hữu sổ COD và số dư).
- 5.2 Không ghi bảng module khác: chỉ trigger của `cash` ghi bảng `cash`; khóa ngoại tới `fulfillment.shipments` như 0332 (khóa ngoại, không ghi).
- 5.3 Đọc module khác qua view: câu vẫn đọc `fulfillment.shipments_v`, `ord.orders_v`.
- 5.4 Nguyên tử: bảng mới được ghi trong cùng transaction với dòng số dư (trigger), không hàng đợi.
- 5.5, 5.6: không áp dụng (không sự kiện, không gọi ra ngoài).
- 5.7 Ngữ cảnh shop: bảng có `tenant_id`, RLS (`platform.enable_tenant_rls`), PK `(tenant_id, shipment_id)`, khóa ngoại ghép `(tenant_id, shipment_id)`; điền dữ liệu từng tenant trong `app.tenant_id` của tenant đó; câu đọc chạy trong `tenancy.WithTenant` như cũ.
- 5.8, 5.9: không áp dụng (không đổi HTTP, không đường ghi API).
- 5.10, 5.11: không áp dụng (chỉ PostgreSQL, không thư viện mới).
- 5.12 Module mẫu: theo mẫu 0332 (bảng số dư chỉ trigger ghi, crm_app chỉ SELECT).
- 6.1 Đồng thời: bảng mới chỉ đổi trong trigger AFTER ROW của `cod_open_holdings`, tức cùng câu lệnh đã khóa dòng số dư của vận đơn, khi bên ghi giữ khóa tư vấn `cash.cod:<shipment>`; chèn dùng `ON CONFLICT DO UPDATE` (không lỗi unique).
- 6.2: không áp dụng (không đường ghi mới).
- 6.3 Thứ tự khóa: `cod_open_remainders` khóa ngay sau `cod_open_holdings` của cùng vận đơn (một vận đơn, không thứ tự chéo); thêm vào ADR-46 nhóm 9 sau `cod_open_holdings`.
- 6.4, 6.5: như cũ (đường ghi bút toán đã chạy trong `db.RetryTx`, READ COMMITTED).
- 6.6–6.8: không áp dụng (không việc nền, không gọi ra ngoài).
- 6.9 Treo lâu: trigger chỉ đổi một dòng theo PK; câu danh sách nay đọc tối đa số vận đơn có lần trả còn số dư.
- 6.10 Tiền: `carrier_holding bigint` đồng, chép đúng từ dòng số dư; sổ vẫn là nguồn sự thật.
- 6.11 Quy luật: "bảng mới = các dòng `cod_open_holdings` có `has_remitted`, cùng số dư" kiểm sau từng bước trong `TestOpenHoldings_HasRemitted` và `TestOpenHoldings_FollowLedger`.
- 6.12 Dữ liệu cá nhân: không có (chỉ mã vận đơn, số tiền).
- 6.13 Quyền: crm_app chỉ SELECT; test thử UPDATE/DELETE/INSERT tay bằng crm_app phải lỗi.

## Nguyên nhân

Tái hiện trên máy, mã cũ (main 2c3fe48e): `go test -count=8 -run '^TestListDiscrepancies_OpenRemainderReadsFlagged$' ./internal/modules/cash/` → 2/8 lượt đỏ. Kế hoạch EXPLAIN của lượt đỏ (test tạm in kế hoạch khi đỏ; nay giữ luôn): nhánh "phần còn mở" là `Merge Join` ← `Sort` ← **`Seq Scan cod_open_holdings b`, Filter `has_remitted AND tenant_id = …`, 3 dòng giữ, 1.018 dòng bị lọc bỏ** (ước 3 dòng — thống kê đúng). Lượt xanh dùng index một phần `cod_open_holdings_remitted`. Tức không phải thống kê sai hay thiếu ANALYZE: bảng số dư nhỏ (~1.021 dòng, vài trang) nên chi phí Seq Scan và index một phần + đọc heap gần bằng nhau; số trang, dòng chết (3 lần UPDATE cờ của trigger), visibility map, autovacuum chen vào làm PostgreSQL chọn lúc này lúc kia. PostgreSQL không có gợi ý kế hoạch, nên "chỉ đọc vận đơn đã có lần trả" không thể bảo đảm khi tập đó chỉ là một bộ lọc trên bảng lớn hơn.

## Quyết định thay chủ shop

- **QĐ-627-1 (cách sửa):** tách tập "vận đơn đã có lần trả còn số dư" thành bảng riêng `cash.cod_open_remainders` (migration 0609), do trigger AFTER INSERT/UPDATE trên `cash.cod_open_holdings` giữ đúng bằng các dòng có `has_remitted` (xóa theo khóa ngoại ON DELETE CASCADE); nhánh "phần còn mở" của `ListDiscrepancies` đọc bảng này. Mọi kế hoạch (Seq Scan hay index) chỉ đọc các dòng đó — ổn định cả ở production, không phụ thuộc thống kê. Kết quả trả về giữ nguyên (cùng tập dòng, cùng số dư, cùng thứ tự, cùng lọc). Phương án khác đã bỏ: (a) thêm ANALYZE/VACUUM trong test — không chữa production, lượt đỏ đã có thống kê đúng; (b) `SET LOCAL enable_seqscan = off` trước câu — mẹo, ảnh hưởng cả câu, test chạy SQL trực tiếp không qua Go; (c) index một phần INCLUDE carrier_holding cho Index Only Scan — vẫn là so chi phí, phụ thuộc visibility map; (d) chia bảng theo `has_remitted` — PK phải chứa khóa chia, vỡ `ON CONFLICT` của trigger. Dễ đảo ngược: migration sau có thể bỏ bảng, trigger và dựng lại index.
- **QĐ-627-2 (bỏ index cũ):** bỏ index một phần `cod_open_holdings_remitted` trong cùng migration (dòng `-- contract:`), theo luật "chuyển cách mới thì xóa cách cũ"; bản cũ của mã (lúc triển khai cuốn chiếu) vẫn đúng, chỉ chậm hơn. Cột `has_remitted` giữ (nguồn của bảng mới). Hệ quả: ci-task chạy toàn bộ test (luật Task 473).
- **QĐ-627-3 (test):** không nới ngưỡng ≤ 51. Test đòi thêm: nhánh bí danh `b` phải đọc `cod_open_remainders` và không có nút nào đọc `cod_open_holdings`; lượt đỏ in kế hoạch JSON để lần sau thấy ngay nút đọc thừa. Đếm số dòng đọc giờ tính mọi nút bí danh `b`.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Tái hiện lỗi trên mã cũ | `TestListDiscrepancies_OpenRemainderReadsFlagged` | `go test -count=8 -run '^TestListDiscrepancies_OpenRemainderReadsFlagged$' ./internal/modules/cash/` (main 2c3fe48e) | `FAIL`, 2 lượt `--- FAIL` / 8; kế hoạch: Seq Scan cod_open_holdings b, 3 dòng, 1.018 lọc bỏ |
| Test viết trước đỏ | `TestOpenHoldings_FollowLedger`, `TestOpenHoldings_HasRemitted` | `go test -count=1 -run '^(TestOpenHoldings_HasRemitted\|TestOpenHoldings_FollowLedger)$' ./internal/modules/cash/` (chưa có migration) | `relation "cash.cod_open_remainders" does not exist` cả hai |
| Kế hoạch ổn định, đúng 3 mục phần còn mở, ≤ 51 dòng | `TestListDiscrepancies_OpenRemainderReadsFlagged` | `go test -count=32 -v -run '^TestListDiscrepancies_OpenRemainderReadsFlagged$' ./internal/modules/cash/` (30/11 23:18:33 → 23:22:45, 4 phút 12 s) | 32 `--- PASS`, 0 `--- FAIL`, `ok … 247.594s` |
| Bảng mới = dòng có cờ, cùng số dư; theo sổ (trả một phần 80.000, đảo 280.000, trả đủ → không dòng); crm_app không ghi tay được | `TestOpenHoldings_HasRemitted`, `TestOpenHoldings_FollowLedger` | `go test -count=1 -run '^(TestOpenHoldings_HasRemitted\|TestOpenHoldings_FollowLedger\|TestListDiscrepancies_OpenRemainderReadsFlagged)$' ./internal/modules/cash/` | `ok elimaz.com.vn/crm/internal/modules/cash 10.608s` |
| ci-task (cổng tĩnh + toàn bộ test, vì migration có `-- contract:`) | mọi gói | ci-task của task (bể GitHub) | Lượt 1 (run 46463237696): bị hủy giữa chừng do lệnh chạy nền của phiên hết hạn 10 phút (không phải lỗi mã). Lượt 2 (run 46465289374): test (1)–(6) đều `success` (cả gói cash, có `TestM3ListPlans_Large` dùng `requireOpenRemainderReadsFlagged`); static đỏ duy nhất `funlen` `TestOpenHoldings_FollowLedger` 51 > 50 → tách `expectRemainder`. Lượt 3 (run 46467738980, sau sửa): `static: success`, test (1)(2)(3)(5)(6) `success`, test (4) đỏ duy nhất `TestTrack_StockShort` (fulfillment, "lệnh cảnh báo = 2, muốn 1") — chập chờn có sẵn, không liên quan (gói fulfillment không đọc bảng mới; lượt 2 cùng mã xanh; chạy lẻ `go test -count=10 -run '^TestTrack_StockShort$' ./internal/modules/fulfillment/` → `ok 4.752s`) |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

- `TestTrack_StockShort` (`internal/modules/fulfillment/track_command_test.go:331`) chập chờn ở bể GitHub: "lệnh cảnh báo = 2, muốn 1" (cảnh báo stock-short "một lần trong ngày" ra hai lệnh). Run 46467738980 job test (4). Không sửa trong task này (ngoài phạm vi); cần task riêng xem chống trùng cảnh báo trong ngày.

## Reviewer

Kết luận: ĐẠT (agent reviewer, lượt 1, trên `git diff --cached`). Không có phát hiện phải sửa. Đã soát: trigger bắt mọi đường đổi `cod_open_holdings` (INSERT/ON CONFLICT UPDATE của `cod_open_holdings_apply`, UPDATE cờ của `cod_open_holdings_mark_remitted`, DELETE về 0 → cascade); RLS + SECURITY DEFINER (WITH CHECK luôn qua vì cùng `app.tenant_id`; cascade là thao tác khóa ngoại, không bị RLS chặn); điền dữ liệu từng tenant; ADR-46 nhóm 9 không thứ tự chéo; kết quả câu không đổi (cùng tập dòng, số dư, thứ tự, phân trang); test bắt lại kế hoạch Seq Scan cũ; không test nào bị xóa, tắt, nới. Ghi chú không bắt buộc đã sửa: mục Ảnh hưởng ghi đúng "AFTER INSERT OR UPDATE (xóa qua cascade)"; bảng bằng chứng dời về đúng mục. Ghi chú còn lại: `DROP INDEX` (thu hẹp) nằm cùng tệp với pha mở rộng — ngoại lệ có chủ ý, xem QĐ-627-2 (chỉ bỏ index, mã cũ vẫn đúng, chỉ chậm hơn lúc triển khai cuốn chiếu).
