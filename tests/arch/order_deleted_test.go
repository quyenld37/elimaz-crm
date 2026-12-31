package arch

import (
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

// orderReadersKeepDeleted: tệp SQL chạm bảng đơn mà cố ý KHÔNG lọc đơn đã xóa (ord.orders.deleted_at, migration 0803),
// kèm lý do. Đơn đã xóa luôn là cancelled (CHECK orders_deleted_is_cancelled) nên câu ghi theo trạng thái vẫn bị máy
// trạng thái chặn; đường nhân viên bị chặn ở order.Get (GetOrderBase lọc deleted_at).
func orderReadersKeepDeleted() map[string]string {
	return map[string]string{
		"queries/affiliate/ledger.sql":                 "sổ tiền CTV: chỉ lấy mã đơn cho bút toán, bút toán không được mất",
		"queries/cash/lists.sql":                       "tiền COD lệch, quá hạn: lọc là mất dòng tiền hãng đang giữ",
		"queries/cash/payments.sql":                    "consumer ghi tiền, hoàn tiền phải đọc được đơn đã xóa",
		"queries/cash/refunds.sql":                     "nghĩa vụ hoàn tiền của đơn đã xóa vẫn phải trả khách",
		"queries/cash/seller_scope.sql":                "kiểm phạm vi người bán của nghĩa vụ hoàn tiền",
		"queries/cash/statements.sql":                  "dòng bảng kê của hãng: chỉ lấy mã đơn",
		"queries/flashverify/verify.sql":               "công cụ đối soát suất flash sale: phải thấy cả đơn đã hủy, đã xóa",
		"queries/fulfillment/auto_dispatch_shadow.sql": "bằng chứng so khớp chạy bóng với việc nhân viên đã làm",
		"queries/fulfillment/auto_dispatch_watch.sql":  "đối soát vận đơn đã gửi thật",
		"queries/fulfillment/callbacks.sql":            "việc gọi lại theo vận đơn thật; đơn đã xóa không còn vận đơn hiện hành",
		"queries/fulfillment/create.sql":               "lệnh tạo vận đơn đang chạy phải đọc được đơn; chặn gửi mới ở order.Get",
		"queries/fulfillment/labels.sql":               "nhãn của vận đơn: lấy kho của đơn để kiểm quyền in",
		"queries/fulfillment/lists.sql":                "kiện kẹt, bất thường của vận đơn thật vẫn cần xử lý",
		"queries/ord/cancel.sql":                       "ghi trên đơn đã khóa, trong bước hủy",
		"queries/ord/code.sql":                         "mã đơn duy nhất kể cả đơn đã xóa; tra mã cho lịch sử lượt dùng mã, giữ hàng",
		"queries/ord/create.sql":                       "chèn đơn; khóa nghiệp vụ unique kể cả đơn đã xóa",
		"queries/ord/edit.sql":                         "ghi sau LockOrder; sửa đơn đọc order.Get trước (đã lọc)",
		"queries/ord/fallback.sql":                     "lịch sử nhập Excel: chỉ lấy mã đơn",
		"queries/ord/orders.sql":                       "câu khóa chung: consumer tiền, vận đơn, nghi trùng phải khóa được đơn đã xóa",
		"queries/ord/returns.sql":                      "phiếu trả là chứng từ; ghi sau khi khóa",
		"queries/ord/shiphooks.sql":                    "ghi sau LockOrder, gồm tiền hoàn của đơn đã xóa",
		"queries/ord/shipping.sql":                     "khóa và ghi đóng gói: chỉ đơn confirmed đi tiếp, đơn đã xóa là cancelled",
		"queries/ord/transition.sql":                   "ghi sau LockOrder",
		"queries/ord/flash.sql":                        "mã ngoài unique kể cả đơn đã xóa; hoàn tất flash đọc deleted_at của dòng đã khóa để báo website trạng thái deleted",
		"queries/weborders/weborders.sql":              "dòng thay đổi gửi website: đơn đã xóa báo trạng thái deleted (cột deleted)",
		"queries/ord/web_orders.sql":                   "mã ngoài unique kể cả đơn đã xóa (website tra đơn nhận trạng thái deleted qua cột deleted); ghi đơn vừa chèn hoặc đã khóa",
		"queries/reporting/launch.sql":                 "bằng chứng nghiệm thu đêm mở: việc đã từng xảy ra",
		// Tệp đã lọc ở các câu danh sách; từng câu dưới đây cố ý không lọc.
		"queries/affiliate/orders.sql#GetOrder":                          "consumer hoa hồng đọc đơn của sự kiện, gồm sự kiện hủy của đơn vừa xóa",
		"queries/affiliate/payouts.sql#PayoutReviewOrders":               "bốn số soát khoản chi đếm theo dòng sổ; đơn xóa sau khi vào khoản vẫn phải thấy",
		"queries/affiliate/report.sql#ReconcileFindings":                 "đối soát sổ: ghi nhận trỏ đơn không có; đơn đã xóa vẫn là đơn có thật",
		"queries/fulfillment/auto_dispatch_run.sql#AutoDispatchSentRows": "theo dõi vận đơn việc nền đã gửi; đơn bị xóa sau khi vận đơn hủy thì lượt theo dõi chuyển review, danh sách cần duyệt đã lọc",
		"queries/conversation/calls.sql#ListGroupCalls":                  "cuộc gọi của khách: chỉ lấy mã đơn đã gắn, đơn đã xóa vẫn giữ mã",
		"queries/conversation/care.sql#ListCareHistory":                  "lịch sử chăm sóc: chỉ lấy mã đơn đã gắn, đơn đã xóa vẫn giữ mã",
		"queries/conversation/care.sql#CareResultsByID":                  "lần chăm sóc gần nhất: chỉ lấy mã đơn đã gắn, đơn đã xóa vẫn giữ mã",
		"queries/ord/dispatch.sql#DispatchOrderSignals":                  "tín hiệu của một đơn bên gọi vừa đọc bằng order.Get (đã lọc)",
		"queries/ord/duplicates.sql#DuplicateSource":                     "consumer nghi trùng đọc đơn nguồn của sự kiện",
		"queries/ord/duplicates.sql#SetDuplicateSuspect":                 "ghi cờ sau LockOrder; consumer gỡ cờ của đơn đã hủy, đã xóa",
		"queries/ord/duplicates.sql#GetDuplicateLink":                    "đọc một cặp nghi trùng đã ghi theo id; lệnh kết luận cặp khóa hai đơn bằng lockLiveOrder (đơn đã xóa → không tìm thấy)",
		"queries/ord/duplicates.sql#OrderSummaries":                      "tóm tắt các đơn bên gọi đã chọn (danh sách cặp đang mở đã lọc)",
		"queries/ord/duplicates.sql#SuspectPairedOrders":                 "consumer gỡ cờ nghi trùng khi đơn đã hủy (kể cả hủy do xóa)",
		"queries/ord/read.sql#OrderCancelFlags":                          "đọc cờ hủy của đơn bên gọi đã khóa hoặc vừa đọc bằng order.Get",
		"queries/ord/requests.sql#WebOrderIDByRef":                       "website đọc và ghi (trả lời, rút) yêu cầu của chính khách theo mã ngoài; yêu cầu mở đã đóng khi xóa đơn, vẫn đọc được để tra lại",
		"queries/ord/requests.sql#ListOrderRequests":                     "danh sách yêu cầu của khách (số đếm cùng tập): yêu cầu mở đã đóng khi xóa đơn, vẫn hiện để tra lại",
		"queries/ord/requests.sql#GetOrderRequest":                       "yêu cầu của khách là hồ sơ riêng, đọc theo id; yêu cầu mở đã đóng khi xóa đơn, vẫn đọc được để tra lại",
		"queries/cash/bank_transactions.sql#ListBankTxnRows":             "giao dịch ngân hàng là chứng từ tiền: tiền đã về của đơn đã xóa vẫn phải hiện để xử lý, chỉ lấy mã và trạng thái đơn",
		"queries/cash/bank_transactions.sql#CountBankTxnRows":            "số đếm cùng tập với danh sách giao dịch ngân hàng",
		"internal/queries/aged_dynsql.go":                                "mã đơn của hàng đang giữ quá hạn: sót giữ hàng thì phải thấy đơn nào",
		"internal/queries/picking_dynsql.go":                             "theo vận đơn được chọn; thiếu dòng là hỏng cả phiếu soạn",
		"internal/modules/reporting/carriers_dynsql.go":                  "phí, COD của vận đơn thật theo hãng",
		"internal/queries/order_view_dynsql.go":                          "kiểm phạm vi xem của mã đơn trong yêu cầu (PQ-5): đơn đã xóa cũng phải bị chặn; danh sách lọc deleted_at ở orders_dynsql.go",
		"internal/queries/stock_moves_dynsql.go":                         "phiếu kho là chứng từ: đơn đã xóa vẫn để lại lần xuất, nhập trong sổ",
	}
}

var (
	orderTableRe    = regexp.MustCompile(`\bord\.orders(_v)?\b`)
	deletedFilterRe = regexp.MustCompile(`deleted_at IS (NOT )?NULL`)
	deletedFlagRe   = regexp.MustCompile(`\([^()]*deleted_at IS NOT NULL\)::boolean AS \w+`)
	goLineCmtRe     = regexp.MustCompile(`(?m)^\s*//[^\n]*`)
)

// orderSQLUnits trả các đoạn SQL (đã bỏ chú thích) có thể đọc bảng đơn. queries/**/*.sql: mỗi câu "-- name: X" một
// đoạn, khóa "đường dẫn#X" (kiểm theo từng câu: một tệp có câu đã lọc không che câu chưa lọc). internal/**/*_dynsql.go:
// cả tệp một đoạn, khóa là đường dẫn. Đường dẫn tính từ gốc repo.
func orderSQLUnits(t *testing.T) map[string]string {
	t.Helper()
	root := repoRoot(t)
	out := map[string]string{}
	walk := func(dir, suffix string, add func(rel, body string)) {
		err := filepath.WalkDir(filepath.Join(root, dir), func(path string, d fs.DirEntry, err error) error {
			if err != nil || d.IsDir() || !strings.HasSuffix(d.Name(), suffix) {
				return err
			}
			b, err := os.ReadFile(path) //nolint:gosec // đường dẫn trong repo
			if err != nil {
				return fmt.Errorf("đọc %s: %w", path, err)
			}
			add(filepath.ToSlash(strings.TrimPrefix(path, root+string(filepath.Separator))), string(b))
			return nil
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	walk("queries", ".sql", func(rel, body string) {
		for _, q := range strings.Split(body, "-- name: ")[1:] {
			name, _, _ := strings.Cut(q, " ")
			out[rel+"#"+name] = lineCmtRe.ReplaceAllString(q, "")
		}
	})
	walk("internal", "_dynsql.go", func(rel, body string) { out[rel] = goLineCmtRe.ReplaceAllString(body, "") })
	return out
}

// Mọi câu SQL (từng câu của queries/**/*.sql, từng tệp internal/**/*_dynsql.go) chạm ord.orders hay ord.orders_v ngoài
// chú thích phải có điều kiện deleted_at, hoặc nằm trong orderReadersKeepDeleted kèm lý do — theo cả tệp (khóa là đường
// dẫn) hay theo câu (khóa "đường dẫn#TênCâu") (plan đơn hàng máy chủ PR 3: đơn đã xóa không lọt vào danh sách, số đếm,
// báo cáo, thống kê khách, hoa hồng CTV). Dòng cho phép thừa (không còn khớp câu nào chưa lọc) cũng làm test đỏ.
func TestOrderReadersFilterDeleted(t *testing.T) {
	t.Parallel()
	checkOrderReaders(t, orderReadersKeepDeleted(), func(body string) bool {
		// Chỉ chọn cột deleted_at (LockOrder) hay chiếu thành cờ "(… deleted_at IS NOT NULL)::boolean AS deleted" không
		// tính là lọc: bỏ đoạn chiếu cờ trước khi so.
		return deletedFilterRe.MatchString(deletedFlagRe.ReplaceAllString(body, ""))
	}, "không lọc deleted_at IS NULL: thêm điều kiện, hoặc ghi vào orderReadersKeepDeleted kèm lý do")
}

// checkOrderReaders đòi mọi đoạn SQL chạm bảng đơn thỏa ok hoặc nằm trong allowed (khóa theo tệp hay theo câu) kèm lý do;
// dòng cho phép thừa làm test đỏ. problem nói lỗi và cách sửa.
func checkOrderReaders(t *testing.T, allowed map[string]string, ok func(body string) bool, problem string) {
	t.Helper()
	used := map[string]bool{}
	seen := 0
	for key, body := range orderSQLUnits(t) {
		if !orderTableRe.MatchString(body) {
			continue
		}
		seen++
		if ok(body) {
			continue
		}
		file, _, _ := strings.Cut(key, "#")
		switch {
		case allowed[key] != "":
			used[key] = true
		case allowed[file] != "":
			used[file] = true
		default:
			t.Errorf("%s đọc bảng đơn mà %s", key, problem)
		}
	}
	if seen < 100 {
		t.Fatalf("chỉ thấy %d câu chạm bảng đơn: bộ quét hỏng", seen)
	}
	for key, reason := range allowed {
		if !used[key] || strings.TrimSpace(reason) == "" {
			t.Errorf("danh sách cho phép có dòng thừa hoặc thiếu lý do: %s", key)
		}
	}
}
