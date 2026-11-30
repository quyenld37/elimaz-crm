# Task 613 — hiệu năng tìm khách SĐT/tên + Lệch đối soát

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m6-bao-cao.md` (task phát sinh của điều phối M6, 27/11: việc sau của Task 88 — `docs/tasks/task-88.md` mục Việc phát hiện thêm — và Task 139 — `docs/tasks/task-139.md`). Mục tiêu: p95 < 200 ms (04 mục 1; DH02 < 0,3 s), test EXPLAIN không Seq Scan. Loại việc (quy trình mục 3): B (sửa lỗi hiệu năng, test đỏ trước). Điều kiện "M1–M5 đóng" của M6-00 được chủ shop miễn 27/11.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không ký hiệu viết tay nào đổi. Mã sinh: `store.SearchPhoneTail`, `store.ListSearchRoots` (customer; cùng tham số, cùng kiểu trả, chỉ đổi thân câu), `store.ListDiscrepancies` (cash; cùng tham số, cùng dòng), kiểu `CashCodOpenHolding` thêm trường `HasRemitted` trong `models.go` của mọi khối sqlc (không mã viết tay nào dùng kiểu này — grep). Hàm Go `customer.Search`/`SearchTagged` (người gọi: `httpapi/handlers_customer_search.go`, `order/list_search.go`, `conversation/internal/query/list_dynsql.go`) và `cash.Service.ListDiscrepancies` (người gọi: `httpapi/handlers_cod_statements.go`) giữ chữ ký và kết quả.
- Gói phụ thuộc ngược (go list): 21 gói nhập `internal/modules/customer`, 3 gói nhập `internal/modules/cash`; ci-task tính theo `affected.py` (thêm các gói có `models.go` sinh lại).
- Operation OpenAPI bị chạm, oasdiff: không (`openapi.yaml` không đổi).
- Chỗ dùng trên màn hình: không đổi (màn Khách, ô tìm khách khi lên đơn, Hộp thư, "Lệch đối soát" đọc cùng API).
- Câu sqlc, bảng, pha migration: `queries/customer/search.sql` (`SearchPhoneTail`: CTE MATERIALIZED cắt LIMIT trên danh tính trước khi nối khách; `ListSearchRoots`: đọc từng mã theo khóa chính bằng `unnest` + `LATERAL … LIMIT 1`), `queries/cash/lists.sql` (`ListDiscrepancies` nhánh phần còn mở thêm `b.has_remitted`). Migration mới, pha mở rộng: `0607_customer_search_short_words.sql` (hàm `customer.name_grams`, index `customers_last_order` INCLUDE `root_id, name_search`, GIN `customers_name_grams`, thay thân `customer.search_by_name` sang plpgsql hai bước, cùng chữ ký, chủ, quyền; tham số tùy chọn `crm.name_search_recent` chỉ cho test; index trigram `customers_name_search_trgm` thôi dùng ở hàm, giữ lại); `0608_cash_open_holdings_remitted.sql` (cột `has_remitted` có mặc định, thay thân `cash.cod_open_holdings_apply`, hàm + trigger mới trên `cash.cod_transfers`, điền cờ, index một phần `cod_open_holdings_remitted`). Số 0607, 0608: trống ở main và mọi nhánh/worktree task-* (đã kiểm `git ls-tree` từng nhánh và tệp chưa commit của mọi worktree task-6xx).
- Test sẽ chạy: customer `TestSearchPhoneTail_LimitsIdentitiesFirst`, `TestSearchByName_Strategy`, `TestSearchByName_SameAsDirectLike`, `TestListSearchRoots_UsesPrimaryKey` (mới), `TestSearchPlans` (sửa ca), `TestSearchByName_AllWordsInIndexCond` (viết lại theo index n-gram), `TestSearch*`, `TestListCustomers*`; cash `TestListDiscrepancies_OpenRemainderReadsFlagged`, `TestOpenHoldings_HasRemitted` (mới), `TestOpenHoldings_FollowLedger`, `TestM3ListPlans_Large` (thêm kiểm số dòng đọc); `cash/internal/statement` (`TestConfirm_*`, `TestProperty_MatchConfirm`), httpapi `TestCashLists_OtherSellerHidden`. Cả gói ở ci-task. Bài đo `make perf-m2` (1 triệu khách) ở bể GitHub.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` mục testkit (`ExplainAsApp`, `AutoExplainPlansAsApp`, `SeqScanTables`, `StoreQuery`, `RequireNoSeqScan`, `EnableAutoExplain`), `reportseed.Bulk`; tìm "Actual Rows", "Rows Removed" trong `internal/testkit` (không có hàm đếm dòng đọc theo bảng).
- Dùng lại / viết mới vì: dùng lại `explainFixture`, `storeSQL`, `testkit.AutoExplainPlansAsApp` (kế hoạch câu lồng trong hàm), `reportseed.Bulk`, `seedM3Money` (thêm tham số số bảng kê để dựng dữ liệu vừa; Large vẫn 100 bảng kê, kiểm ≥ 1.000.000 dòng sổ dời vào Large), `newCODEnv`, `cash.PostWithID`, `cash.Reverse`. Viết mới trong test: `planNodes`/`relationsUnder`/`fnIndexes`/`setAppParam` (customer; `setAppParam` cùng cách `ALTER ROLE … IN DATABASE` như `testkit.EnableAutoExplain`, nhưng một tham số do gói tự đặt) và `requireOpenRemainderReadsFlagged` (cash) — cần tên index và số dòng thực đọc theo bí danh, testkit chỉ trả loại nút hay bảng Seq Scan; không đưa vào testkit (đổi testkit buộc chạy toàn bộ test, mỗi hàm chỉ một gói dùng). Trùng nhẹ với `indexCondsInFn` (cùng duyệt cây): `indexCondsInFn` giữ nguyên vì test của Task 88 dùng. Mẫu trigger số dư theo 0332; mẫu điền theo tenant theo 0332; thoát `\ % _` theo 0542. Index n-gram tự viết (hàm SQL IMMUTABLE + GIN `array_ops`) thay vì thêm extension: `pg_trgm` không có bigram, ADR-44 không có extension khác.

## Soát thiết kế

- 5.1–5.3: dữ liệu mới thuộc chủ bảng — index, hàm của `customer` trong schema `customer`; cột, trigger của `cash` trong schema `cash`. Trigger trên `cash.cod_transfers` chỉ ghi `cash.cod_open_holdings` (cùng module). Câu danh sách vẫn đọc module khác qua view như cũ.
- 5.4–5.6, 5.8–5.10: không áp dụng: chỉ đổi câu đọc và trigger trong transaction ghi sẵn có; không sự kiện, lệnh ngoài, HTTP, Valkey.
- 5.7: hàm `search_by_name` vẫn SECURITY DEFINER của `crm_search`, tự lọc `tenant_id` theo `app.tenant_id` (thiếu ngữ cảnh: 0 dòng) ở cả hai bước; hàm trigger SECURITY DEFINER `search_path = ''`, lọc `tenant_id = NEW.tenant_id`, REVOKE PUBLIC; RLS của `cod_open_holdings` giữ; điền cờ theo từng tenant như 0332.
- 5.11: không thêm thư viện, extension; `btree_gin` đã có (index GIN hai cột của 0201).
- 5.12: theo mẫu bảng số dư do trigger ghi (Task 139), test EXPLAIN bằng crm_app.
- 6.1, 6.3: `has_remitted` chỉ đổi false → true (bút toán chỉ ghi thêm). Trigger mới khóa dòng số dư của đúng vận đơn của bút toán `remitted`, trong khi bên ghi giữ khóa tư vấn `cash.cod:<shipment>`; trước đó dòng này đã bị khóa trong cùng transaction bởi trigger của sổ — chỉ sớm hơn một câu, cùng một dòng, không thứ tự chéo mới (ghi vào ADR-46 nhóm 9). INSERT … ON CONFLICT giữ như 0332.
- 6.2, 6.4–6.9: không áp dụng: không đường ghi API mới, không việc nền; câu đọc vẫn trong giới hạn 30 s.
- 6.10: tiền không đổi cách tính; cờ chỉ thu hẹp tập phải xét, câu vẫn kiểm "có remitted chưa bị đảo" như cũ nên danh sách giữ đúng nghĩa (cờ thừa — đã đảo — bị lọc; thiếu cờ không xảy ra: cờ được đặt cả khi chèn dòng số dư lẫn khi chèn bút toán remitted). Test quy luật: `TestOpenHoldings_HasRemitted` (6 bước: trả một phần, đảo, trả không vế hãng giữ, trả trước khi thu, trả đủ rồi đảo).
- 6.11: tính đúng của hàm tên được so với câu LIKE thẳng trên 100.000 khách, 11 bộ từ × 3 giới hạn (`TestSearchByName_SameAsDirectLike`): cùng tập, cùng thứ tự.
- 6.12: test không ghi chuỗi tìm hay SĐT vào log; câu không đổi chỗ log.
- 6.13: không áp dụng: quyền không đổi.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Đuôi SĐT cắt LIMIT trên danh tính trước khi nối khách | `TestSearchPhoneTail_LimitsIdentitiesFirst` | `go test -count=1 -run '^(TestSearchByName_Strategy\|TestSearchPhoneTail_LimitsIdentitiesFirst\|TestSearchByName_SameAsDirectLike\|TestSearchPlans\|TestSearchByName_AllWordsInIndexCond)$' ./internal/modules/customer/` | trước khi sửa: `đuôi 8765: không có LIMIT ngay trên danh tính (trước khi nối khách)` (Limit → Unique → Sort → Nested Loop); sau: PASS |
| Tên: từ phổ biến dừng ở bước khách mới nhất (index-only), từ hiếm và từ 2 ký tự qua một lần quét index n-gram, không Seq Scan, không index trigram | `TestSearchByName_Strategy` (6 ca) | (cùng lệnh) | trước (hàm 0542): `[nguyen]: không dùng index customers_last_order`, `[vu 99]: không dùng index customers_name_bigrams` (tên index của bản thiết kế đầu, nay `customers_name_grams`); bản trigram + cặp ký tự đỏ ở ca `[nguyen 99]` (`không dùng index customers_name_bigrams`); sau: PASS |
| Kết quả hàm tên = câu LIKE thẳng | `TestSearchByName_SameAsDirectLike` (11 bộ từ × lim 1, 200, 500) | (cùng lệnh) | PASS trước và sau khi sửa (giữ nghĩa) |
| Mọi từ trong một điều kiện index; `name_grams` đúng | `TestSearchByName_AllWordsInIndexCond` (4 bộ từ + `name_grams('le hoa hoa')`) | (cùng lệnh) | PASS |
| Dòng gốc của kết quả đọc theo khóa chính | `TestListSearchRoots_UsesPrimaryKey` | (cùng lệnh) | trước: `nhãn …: muốn đọc theo customers_pkey, dùng map[… customers_roots_created:true]`; sau lần sửa đầu (nối unnest) vẫn đỏ (`Hash Join … customers_roots_created`); sau LATERAL: PASS |
| Câu tìm, danh sách không Seq Scan | `TestSearchPlans` | (cùng lệnh) | `ok … customer 12.363s` (cả sáu test) |
| Tìm khách cũ không đổi hành vi | `TestSearch*`, `TestListCustomers*` | `go test -count=1 -run '^(TestSearch\|TestListCustomers)' ./internal/modules/customer/` | `ok … customer 4.277s` |
| Nhánh phần còn mở chỉ đọc số dư đã có lần trả (≤ 51 dòng), đúng 3 mục | `TestListDiscrepancies_OpenRemainderReadsFlagged` | `go test -count=1 -run '^(TestOpenHoldings_HasRemitted\|TestOpenHoldings_FollowLedger\|TestListDiscrepancies_OpenRemainderReadsFlagged)$' ./internal/modules/cash/` | trước: `nhánh phần còn mở đọc 1005 dòng số dư hãng giữ, muốn ≤ 51`; sau: `ok … cash 9.514s` |
| Cờ has_remitted đúng ở mọi bước | `TestOpenHoldings_HasRemitted`, `TestOpenHoldings_FollowLedger` | (cùng lệnh) | trước: `column "has_remitted" does not exist`; sau: PASS |
| Danh sách lệch giữ đúng nghĩa | `TestConfirm_TI02`, `TestConfirm_TI05Shortfall`, `TestConfirm_Duplicate`, `TestProperty_MatchConfirm`; `TestCashLists_OtherSellerHidden` (có mục open_remainder) | `go test -count=1 -run '^(TestMain\|TestConfirm_TI02\|TestConfirm_TI05Shortfall\|TestConfirm_Duplicate\|TestProperty_MatchConfirm)$' ./internal/modules/cash/internal/statement/`; `go test -count=1 -run '^TestCashLists_OtherSellerHidden$' ./internal/httpapi/` | `ok … statement 20.153s`; `ok … httpapi 1.340s` |
| Dữ liệu lớn M3 (320.000 đơn, ~200.000 vận đơn, >1.000.000 dòng sổ): không Seq Scan, nhánh phần còn mở đọc ≤ 51 dòng số dư, 0 mục | `TestM3ListPlans_Large` (+ `requireOpenRemainderReadsFlagged`) | ci-task (cả gói cash ở bể GitHub) | run 46350677993: `ok elimaz.com.vn/crm/internal/modules/cash 344.755s` (gồm Large và test mới); lượt trước 46348994871 cũng xanh mọi job test |
| p95 tìm khách trên 1 triệu khách < 200 ms (tên, đuôi số) | bài m2 (bể GitHub, `docs/do-luong/m2.md` lần 4–7) | `CRM_CI_RUNNER=github CRM_CI_STATIC=false CRM_CI_LOADTEST=m2 CRM_CI_LABEL=t613-m2c scripts/ci/remote-test.sh a59bc40e HEAD <rỗng>` (tree a59bc40e = mã đã stage trừ tệp tài liệu) | run 46346541505 `REMOTE-TEST XANH`: tìm p95 67,0 ms, **tên p95 81,0 ms**, đuôi số p95 6,9 ms, SĐT đủ 3,3 ms, mã 3,3 ms, 0/6.001 lỗi; câu tìm lớn nhất 132,3 ms. Cùng loại máy, main (run 46343731893): tìm 106,2, tên 197,4, đuôi số 74,1 ms, câu lớn nhất 1.527 ms (đuôi số). Lần thử đầu (run 46340992113) chậm hơn — xem QĐ-613-2 |
| Cổng kiểm của task (cổng tĩnh + toàn bộ test vì 0608 có `DO $`) | ci-task | `scripts/agent/ci-task.sh` | lượt 2 run 46350677993: `CI-TASK XANH (từ xa trên github, so với điểm tách nhánh 80b2aab2…)`; `ok … customer 77.394s`. Lượt 1 run 46348994871 đỏ ở cổng tĩnh (gofumpt, nolint thừa, 2 đoạn jscpd trong test: hàm `post` lặp trong open_holdings_test → `poster`; `indexCondsInFn` duyệt cây lặp → dùng `planNodes`), mọi job test xanh |

## Quyết định thay chủ shop

- **QĐ-613-1 — Tên từ ngắn: index n-gram, không đổi luật tìm.** Task 88 để ngỏ "gợi ý gõ thêm chữ, hay index khác". Chọn index GIN `customer.name_grams(name_search)` (mọi cặp và bộ ba ký tự liền nhau): giữ đúng nghĩa "mỗi từ có trong tên" cho từ 2 ký tự, không đổi API (không thêm lỗi `query_too_short` cho chuỗi như "my vy", vốn dùng ở tìm đơn, Hộp thư). Một index cho mọi từ (thay vì trigram + index cặp ký tự riêng): bài đo lần 2 cho thấy bộ lập kế hoạch không lấy giao hai index ("nguyen … my vy" đọc 380.000 ứng viên, 446 ms), một phép `@>` trên một GIN thì GIN luôn lấy giao. Phương án khác: đòi mỗi từ ≥ 3 ký tự (trái thói quen gõ "Lê Hà", đổi hành vi ba màn), khớp đầu từ (đổi nghĩa kết quả), ép kế hoạch theo giá trị (`plan_cache_mode`, đã thử: vẫn không lấy giao). Dễ đảo ngược: migration mới đặt lại thân hàm 0542, bỏ hai index.
- **QĐ-613-2 — Từ phổ biến: đọc trước 100.000 khách mua gần nhất, index-only.** Đủ lim dòng khớp trong cửa sổ thì đó đúng là kết quả của cả bảng (thứ tự kết quả là thứ tự index). Index `customers_last_order` INCLUDE `root_id, name_search` để không đọc bảng (bài đo lần 1 với cửa sổ 20.000 đọc heap: chậm hơn 0542 vì đọc đĩa). 100.000: từ khớp ≥ 0,5% khách dừng ở bước 1. Tham số `crm.name_search_recent` chỉ để test trên 100.000 khách thử kiểm được bước 2 (chỉ đổi tốc độ, không đổi kết quả). Giá: thêm hai index trên `customer.customers`, cập nhật khi lần mua gần nhất hay tên đổi.
- **QĐ-613-3 — Từ toàn 1 ký tự ("a b") vẫn có thể đọc cả bảng** khi bước 1 không đủ (chỉ ký tự hiếm). Không chặn ở Go (đổi hành vi của ba màn cho ca gần như không có).
- **QĐ-613-4 — `ListSearchRoots` sửa trong task này** (không nằm trong brief nhưng là nguyên nhân chính của đuôi số chậm: bài đo lần 1 thấy câu lớn nhất 380 ms, 1.227 lần chậm, vì đi index một phần `customers_roots_created` lọc id trên cả tenant). Đọc từng mã theo khóa chính bằng `LATERAL … LIMIT 1` (nối thẳng với `unnest` vẫn bị chọn sai, test đỏ).
- **QĐ-613-5 — Lệch đối soát: cờ has_remitted** (gợi ý của Task 139): cờ "đã có lần trả" thay vì "lần trả chưa đảo" vì bút toán chỉ ghi thêm nên cờ chỉ bật, không cần dò lần đảo trong trigger; câu danh sách vẫn kiểm lần trả chưa đảo. Thêm trigger trên `cod_transfers` để bắt lần trả không có vế `carrier_holding` (COD 0). Phương án khác: bảng phụ "vận đơn đã trả" (vẫn phải nối với số dư, không thu hẹp), chỉ trigger của sổ (sót lần trả không vế hãng giữ).
- **QĐ-613-6 — Thứ tự khóa:** chấp nhận khóa dòng số dư sớm hơn một câu (lúc chèn bút toán remitted), ghi ADR-46 nhóm 9; không cần ADR mới vì cùng dòng, cùng khóa tư vấn.

## Test bị xóa hoặc tắt

(không có test bị xóa, tắt hay nới.) Đổi theo thiết kế mới, giữ ý kiểm:
- `TestSearchPlans` ca "tên một từ qua hàm" `["huong"]` → "tên một từ hiếm qua hàm" `["12345"]`: từ phổ biến nay dừng ở bước 1, không chạm index GIN (đúng thiết kế, kiểm ở `TestSearchByName_Strategy`); câu báo lỗi "index trigram" → "index GIN".
- `TestSearchByName_AllWordsInIndexCond` (Task 88): trước đếm 3 điều kiện LIKE trên index trigram; nay mọi từ nằm trong một điều kiện `@>` của index n-gram, test kiểm một lần quét index n-gram, không quét trigram, và giá trị `name_grams`. Bộ từ đổi sang từ hiếm (`["nguyen","anh"]` → `["nguyen","777"]`, thêm `["vu","99"]`) để tới bước 2.

## Khác kế hoạch

- Task không có mục riêng trong kế hoạch M6 (phát sinh từ ghi chú điều phối 27/11); tiêu chí lấy theo brief: p95 < 200 ms, EXPLAIN không Seq Scan, migration số trống của dải 06xx.
- Test số dòng đọc dùng EXPLAIN ANALYZE (dòng thực đọc theo bí danh) thay cho ngưỡng giờ (Task 400: không lấy giờ thật làm tiêu chí đúng/sai).

## Việc phát hiện thêm

- Index trigram `customer.customers_name_search_trgm` (0201) không còn câu nào dùng sau 0607 (hàm tên dùng `customers_name_grams`); bỏ ở pha thu hẹp sau (migration `DROP INDEX` có dòng `-- contract:`), tiết kiệm ghi khi đổi tên khách.
- Bài m2 lần 7: câu chậm nhất là `ComputeGroupStats` (chỉ số nhóm khách: đọc mọi đơn của nhóm qua `ord.orders_v`, 161,9 ms với khách 8.343 đơn của dữ liệu thử, 1 lần) — không phải câu tìm, ngoài phạm vi.

## Reviewer

- Lượt 1 (30/11, `git diff --cached` sau khi gộp main 80b2aab2, không có tệp màn hình): **Kết luận: ĐẠT.** Phát hiện phải sửa: không có. Đã kiểm: cờ `has_remitted` không sót ở đường ghi nào (chèn/dựng lại dòng tính bằng EXISTS, lần trả không vế hãng giữ qua trigger mới, `cod_transfers` chỉ ghi thêm, backfill trong transaction migration); thứ tự khóa (mọi đường ghi giữ `LockShipmentCOD` trước); `search_by_name` cho đúng kết quả như LIKE thẳng (bước 1 đúng thứ tự index, bước 2 n-gram là điều kiện cần, LIKE ALL kiểm lại; `\ % _`, từ 1 ký tự, mảng rỗng, ngoài tenant); `ListSearchRoots` không trùng, không sót; test định nghĩa hàm trong search_test.go vẫn kiểm chủ, quyền. Ghi chú không bắt buộc: điền hai dòng CHỜ CI (đã điền); `SearchPhoneTail` cắt ở lim danh tính, không phải lim gốc (bản cũ cũng tùy ý, không coi là lỗi); backfill 0608 không có test riêng (theo mẫu 0332); test dữ liệu vừa không `t.Parallel()` (nạp nặng, như Large).

## Gộp vào main

- Nhánh `task-613` (1 commit `99563030`) tách từ `80b2aab2`; main đi trước 19 commit (Task 604–614).
- Xung đột duy nhất: `docs/adr/0046-thu-tu-khoa.md`, dòng nhóm 9 (`cash`). Main (Task 614) thêm `cash.exchange_credit_skips`
  vào chuỗi khóa và câu mô tả; nhánh thêm câu về trigger `remitted` khóa `cod_open_holdings` (migration 0608). Giải: giữ
  nguyên dòng 6–9 của main, nối câu của Task 613 vào cuối ô nhóm 9 (ghi rõ khóa tư vấn `cash.cod:<shipment>` vì câu không
  còn đứng ngay sau câu `cod_open_holdings`). Dòng 6–8 nhánh không đổi so với điểm tách nên lấy bản main.
- Mã sinh `*/internal/store/models.go` tự gộp (cột mới `has_remitted`); `make gen` sau gộp không đổi tệp nào.
- Migration 0607, 0608: main không có số này (main tới 0745); chạy ngoài thứ tự được vì `migrate.go` bật
  `goose.WithAllowOutofOrder(true)` (như 0333 của Task 614).
- Máy: `go build ./...` qua; `go vet` gói cash, customer qua.
- Merge-test từ xa trên cây `1bbb1053` (gói cash, customer, reporting, httpapi, cmd/crm, platform/db, migrations,
  tests/arch; `-race` cho cash, customer; cổng tĩnh): `MERGE-TEST XANH (github)`, run 46363546117, 59 phút máy.
  Không có test chập chờn.
- Reviewer (bản đã gộp): **ĐẠT**, không có phát hiện phải sửa. ADR-46 nhóm 9 giữ đủ cả hai bên; `models.go` có cả
  `PurgedAt` (607) lẫn `HasRemitted` (613); 0607/0608 không chồng với 0745/0333, chạy ngoài thứ tự cho cùng schema;
  không va chạm với transaction READ ONLY của Task 608.
