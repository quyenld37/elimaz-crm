package statement_test

import (
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
)

// Ngày đối soát, ghi chú lúc nhập và bộ lọc, tổng của danh sách bảng kê (docs/plan/ky-thuat/doi-soat-may-chu.md, DS-1).

var vn = time.FixedZone("ICT", 7*3600) //nolint:gochecknoglobals // múi giờ cố định, chỉ đọc

// importWith nhập tệp fileID cho tài khoản của ELIMAZ kèm ngày đối soát, ghi chú như lớp HTTP.
func (e *importEnv) importWith(fileID uuid.UUID, date *time.Time, note string) (cash.Statement, error) {
	f, err := e.mod.Service.PrepareStatementImport(e.t.Context(), e.tenant, fileID)
	if err != nil {
		return cash.Statement{}, err //nolint:wrapcheck // test
	}
	var st cash.Statement
	err = e.tx(func(tx pgx.Tx) error {
		var err error
		st, err = e.mod.Service.ImportStatement(e.t.Context(), tx, e.tenant, f, cash.ImportStatementInput{
			CarrierAccountID: e.shop.Account, ImportedBy: e.user, StatementDate: date, Note: note,
		})
		return err //nolint:wrapcheck // test
	})
	return st, err
}

// Nhập kèm ngày đối soát (hôm nay theo giờ Việt Nam) và ghi chú có khoảng trắng đầu cuối: bảng kê trả về và đọc lại
// đều có đúng ngày, ghi chú đã bỏ khoảng trắng; ghi chú không có trong log của worker. Không điền: cả hai rỗng.
func TestImport_DateAndNote(t *testing.T) {
	t.Parallel()
	e := newImportEnv(t)
	today := time.Now().In(vn)
	date := time.Date(today.Year(), today.Month(), today.Day(), 0, 0, 0, 0, time.UTC)
	const note = "Đợt chuyển tiền GHI-CHU-RIENG tuần 3"
	st, err := e.importWith(e.upload("a.csv", csvType, csvLines(2)), &date, "  "+note+"\n")
	if err != nil {
		t.Fatalf("nhập: %v", err)
	}
	if st.StatementDate == nil || !st.StatementDate.Equal(date) || st.Note != note {
		t.Errorf("bảng kê vừa nhập: ngày %v, ghi chú %q", st.StatementDate, st.Note)
	}
	e.staff.DrainJobs(t, e.wk)
	got := e.get(st.ID, "", 0, 10).Statement
	if got.StatementDate == nil || !got.StatementDate.Equal(date) || got.Note != note {
		t.Errorf("đọc lại: ngày %v, ghi chú %q", got.StatementDate, got.Note)
	}
	if strings.Contains(e.logs.String(), "GHI-CHU-RIENG") {
		t.Error("ghi chú lọt vào log")
	}
	plain, err := e.importWith(e.upload("b.csv", csvType, csvLines(3)), nil, "   ")
	if err != nil {
		t.Fatalf("nhập không ngày, không ghi chú: %v", err)
	}
	if plain.StatementDate != nil || plain.Note != "" {
		t.Errorf("không điền: ngày %v, ghi chú %q", plain.StatementDate, plain.Note)
	}
	if n := e.count(`SELECT count(*) FROM cash.cod_statements WHERE id = $1 AND statement_date IS NULL AND note IS NULL`, plain.ID); n != 1 {
		t.Errorf("không điền phải lưu NULL: %d dòng", n)
	}
}

// Ghi chú 501 ký tự (chữ có dấu, đếm theo ký tự chứ không theo byte) → ErrStatementNoteTooLong, không bảng kê nào được
// ghi; đúng 500 ký tự thì nhập được.
func TestImport_NoteTooLong(t *testing.T) {
	t.Parallel()
	e := newImportEnv(t)
	file := e.upload("a.csv", csvType, csvLines(1))
	if _, err := e.importWith(file, nil, strings.Repeat("ễ", cash.MaxStatementNoteLen+1)); !errors.Is(err, cash.ErrStatementNoteTooLong) {
		t.Fatalf("501 ký tự: %v, mong ErrStatementNoteTooLong", err)
	}
	if n := e.count(`SELECT count(*) FROM cash.cod_statements`); n != 0 {
		t.Fatalf("bị từ chối mà vẫn ghi %d bảng kê", n)
	}
	st, err := e.importWith(file, nil, strings.Repeat("ễ", cash.MaxStatementNoteLen))
	if err != nil || len([]rune(st.Note)) != cash.MaxStatementNoteLen {
		t.Errorf("500 ký tự: %v, ghi chú %d ký tự", err, len([]rune(st.Note)))
	}
}

// Ngày đối soát sau hôm nay (giờ Việt Nam) → ErrStatementDateInFuture, không bảng kê nào được ghi; hôm nay thì được.
// Ranh giới múi giờ kiểm ở TestDateNote_VietnamDay (đồng hồ giả).
func TestImport_FutureDate(t *testing.T) {
	t.Parallel()
	e := newImportEnv(t)
	file := e.upload("a.csv", csvType, csvLines(1))
	today := time.Now().In(vn)
	future := time.Date(today.Year(), today.Month(), today.Day()+2, 0, 0, 0, 0, time.UTC)
	if _, err := e.importWith(file, &future, ""); !errors.Is(err, cash.ErrStatementDateInFuture) {
		t.Fatalf("ngày tương lai: %v, mong ErrStatementDateInFuture", err)
	}
	if n := e.count(`SELECT count(*) FROM cash.cod_statements`); n != 0 {
		t.Fatalf("bị từ chối mà vẫn ghi %d bảng kê", n)
	}
	past := future.AddDate(0, 0, -30)
	if _, err := e.importWith(file, &past, ""); err != nil {
		t.Errorf("ngày đã qua: %v", err)
	}
}

// rawStatement ghi (chủ bảng) một bảng kê của tài khoản A ở trạng thái status với các dòng ls (chưa khớp), tạo lúc
// createdAt (zero: bây giờ); không phát sự kiện nào.
func (e *flowEnv) rawStatement(status string, createdAt time.Time, ls ...line) uuid.UUID {
	e.t.Helper()
	id := uuid.Must(uuid.NewV7())
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		if _, err := tx.Exec(e.t.Context(), `INSERT INTO cash.cod_statements (id, tenant_id, carrier_key,
			carrier_account_id, file_id, file_sha256, format, status, imported_by, line_count, created_at)
			SELECT $1::uuid, $2, carrier_key, id, gen_random_uuid(), encode(sha256(convert_to($1::uuid::text, 'UTF8')), 'hex'),
			       'elimaz_v1', $4, $5, $6, coalesce($7::timestamptz, now())
			FROM fulfillment.carrier_accounts WHERE id = $3`, id, e.tenant, e.shop.Account, status, e.user, len(ls),
			nullTime(createdAt)); err != nil {
			return err //nolint:wrapcheck // test
		}
		for i, l := range ls {
			if _, err := tx.Exec(e.t.Context(), `INSERT INTO cash.cod_statement_lines (tenant_id, statement_id, line_no,
				tracking_code, cod_amount, fee_amount, other_fee, net_amount) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
				e.tenant, id, i+1, l.tracking, l.cod, l.fee, l.othr, l.cod-l.fee-l.othr); err != nil {
				return err //nolint:wrapcheck // test
			}
		}
		return nil
	})
	return id
}

func nullTime(t time.Time) *time.Time {
	if t.IsZero() {
		return nil
	}
	return &t
}

// listAll đọc mọi bảng kê khớp f của người bán ELIMAZ (≤ 100) và số đếm, tổng với cùng bộ lọc.
func (e *flowEnv) listAll(f cash.StatementListFilter) ([]cash.Statement, cash.StatementCounts) {
	e.t.Helper()
	f.SellerID, f.Limit = e.shop.Seller, 100
	var items []cash.Statement
	var counts cash.StatementCounts
	e.mustApp(func(tx pgx.Tx) error {
		var err error
		if items, _, err = e.mod.Service.ListStatements(e.t.Context(), tx, f); err != nil {
			return err //nolint:wrapcheck // test
		}
		counts, err = e.mod.Service.CountStatements(e.t.Context(), tx, f)
		return err //nolint:wrapcheck // test
	})
	return items, counts
}

// wantIDs kiểm danh sách lọc theo f đúng các bảng kê want (mới nhất trước) và số đếm Total khớp số dòng.
func (e *flowEnv) wantIDs(name string, f cash.StatementListFilter, want ...uuid.UUID) {
	e.t.Helper()
	items, counts := e.listAll(f)
	got := make([]uuid.UUID, 0, len(items))
	for _, st := range items {
		got = append(got, st.ID)
	}
	if !slices.Equal(got, want) {
		e.t.Errorf("%s: danh sách %v, mong %v", name, got, want)
	}
	if int(counts.Total) != len(want) {
		e.t.Errorf("%s: số đếm %d, mong %d", name, counts.Total, len(want))
	}
}

func delivered(tracking string, cod int64) ship {
	return ship{tracking: tracking, cod: cod, status: fulfillment.StatusDelivered}
}

// Ba tổng của bảng kê: 3 dòng khớp vận đơn, 1 dòng ngoài hệ thống → orderCount 3; feeTotal, netTotal cộng mọi dòng (cả
// dòng ngoài hệ thống), giống nhau ở danh sách, ở đọc một bảng kê và ở kết quả chốt. Bảng kê đang đọc tệp (đã có dòng
// ghi dở) và bảng kê không dòng nào → cả ba là 0 (tổng trên tập rỗng không ra NULL).
func TestListStatements_Sums(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	e.shipment(delivered("T1", 300000))
	e.shipment(delivered("T2", 200000))
	e.shipment(delivered("T3", 100000))
	id := e.statement(uuid.Nil, nil,
		line{"T1", 300000, 20000, 1000}, line{"T2", 200000, 15000, 0}, line{"T3", 100000, 10000, 0},
		line{"NGOAI1", 50000, 5000, 500})
	parsing := e.rawStatement("parsing", time.Time{}, line{"T1", 300000, 20000, 0})
	empty := e.rawStatement("parsed", time.Time{})
	const fee, net = 51500, 650000 - 51500
	items, _ := e.listAll(cash.StatementListFilter{})
	if len(items) != 3 {
		t.Fatalf("danh sách có %d bảng kê, mong 3", len(items))
	}
	for _, st := range items {
		switch st.ID {
		case id:
			if st.OrderCount != 3 || st.FeeTotal != fee || st.NetTotal != net {
				t.Errorf("bảng kê đã khớp: %d đơn, phí %d, thực nhận %d; mong 3, %d, %d", st.OrderCount, st.FeeTotal, st.NetTotal, fee, net)
			}
		case parsing, empty:
			if st.OrderCount != 0 || st.FeeTotal != 0 || st.NetTotal != 0 {
				t.Errorf("bảng kê %s phải có ba tổng bằng 0: %d, %d, %d", st.Status, st.OrderCount, st.FeeTotal, st.NetTotal)
			}
		}
	}
	if got := e.get(id).Statement; got.OrderCount != 3 || got.FeeTotal != fee || got.NetTotal != net {
		t.Errorf("đọc một bảng kê: %d, %d, %d", got.OrderCount, got.FeeTotal, got.NetTotal)
	}
	if c := e.mustConfirm(id).Statement; c.OrderCount != 3 || c.FeeTotal != fee || c.NetTotal != net {
		t.Errorf("kết quả chốt: %d, %d, %d", c.OrderCount, c.FeeTotal, c.NetTotal)
	}
}

// Lọc theo mã vận đơn: khớp đúng cả mã của một dòng, không phân biệt hoa thường; một phần của mã hay ký tự mẫu của
// LIKE không khớp.
func TestListStatements_FilterTracking(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	a := e.rawStatement("matched", time.Time{}, line{"SPX001", 1, 0, 0}, line{"SPX002", 1, 0, 0})
	b := e.rawStatement("matched", time.Time{}, line{"SPX003", 1, 0, 0})
	e.wantIDs("đúng mã", cash.StatementListFilter{TrackingCode: "SPX001"}, a)
	e.wantIDs("chữ thường", cash.StatementListFilter{TrackingCode: "spx003"}, b)
	e.wantIDs("một phần mã", cash.StatementListFilter{TrackingCode: "SPX00"})
	e.wantIDs("ký tự mẫu", cash.StatementListFilter{TrackingCode: "SPX00_"})
	e.wantIDs("mã lạ", cash.StatementListFilter{TrackingCode: "KHONGCO"})
	e.wantIDs("không lọc", cash.StatementListFilter{}, b, a)
}

// Lọc theo mã đơn: bảng kê có dòng đã khớp vận đơn của đúng đơn đó; bảng kê chỉ có dòng ngoài hệ thống, mã đơn lạ,
// một phần mã đơn → không có.
func TestListStatements_FilterOrderCode(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	sid := e.shipment(delivered("T1", 300000))
	a := e.statement(uuid.Nil, nil, line{"T1", 300000, 20000, 0})
	e.statement(uuid.Nil, nil, line{"NGOAI1", 50000, 0, 0})
	var code string
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `SELECT code FROM ord.orders WHERE id = $1`, e.orderOf(sid)).Scan(&code)
	})
	if code == "" {
		t.Fatal("đơn thử không có mã")
	}
	e.wantIDs("đúng mã đơn", cash.StatementListFilter{OrderCode: code}, a)
	e.wantIDs("một phần mã đơn", cash.StatementListFilter{OrderCode: code[:len(code)-1]})
	e.wantIDs("mã đơn lạ", cash.StatementListFilter{OrderCode: "DH-KHONG-CO"})
}

// Lọc theo ngày tạo, ngày tính theo giờ Việt Nam và tính cả hai đầu: bảng kê tạo 23:59:59 ngày 19/11 và 00:00:00 ngày
// 20/11 (giờ Việt Nam; theo UTC cả hai đều là ngày 19/11) rơi vào hai ngày khác nhau.
func TestListStatements_FilterCreated(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	late19 := e.rawStatement("matched", time.Date(2026, 11, 19, 16, 59, 59, 0, time.UTC))
	early20 := e.rawStatement("matched", time.Date(2026, 11, 19, 17, 0, 0, 0, time.UTC))
	d19, d20 := time.Date(2026, 11, 19, 0, 0, 0, 0, time.UTC), time.Date(2026, 11, 20, 0, 0, 0, 0, time.UTC)
	d21 := d20.AddDate(0, 0, 1)
	e.wantIDs("đúng ngày 20", cash.StatementListFilter{CreatedFrom: &d20, CreatedTo: &d20}, early20)
	e.wantIDs("đúng ngày 19", cash.StatementListFilter{CreatedFrom: &d19, CreatedTo: &d19}, late19)
	e.wantIDs("từ ngày 20", cash.StatementListFilter{CreatedFrom: &d20}, early20)
	e.wantIDs("đến ngày 19", cash.StatementListFilter{CreatedTo: &d19}, late19)
	e.wantIDs("19 đến 20", cash.StatementListFilter{CreatedFrom: &d19, CreatedTo: &d20}, early20, late19)
	e.wantIDs("từ ngày 21", cash.StatementListFilter{CreatedFrom: &d21})
}

// Lọc theo ô "ID": khớp đuôi của id (8 ký tự cuối màn hiện, hay dài hơn), không phân biệt hoa thường; đuôi của bảng kê
// khác không khớp.
func TestListStatements_FilterCode(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	a := e.rawStatement("matched", time.Time{})
	b := e.rawStatement("matched", time.Time{})
	tail := func(id uuid.UUID, n int) string { s := id.String(); return s[len(s)-n:] }
	if tail(a, 8) == tail(b, 8) {
		t.Skip("hai mã ngẫu nhiên trùng đuôi")
	}
	e.wantIDs("8 ký tự cuối", cash.StatementListFilter{IDSuffix: tail(a, 8)}, a)
	e.wantIDs("in hoa", cash.StatementListFilter{IDSuffix: strings.ToUpper(tail(b, 8))}, b)
	e.wantIDs("cả mã", cash.StatementListFilter{IDSuffix: a.String()}, a)
	e.wantIDs("đuôi lạ", cash.StatementListFilter{IDSuffix: "zzzzzzzz"})
	e.wantIDs("ký tự mẫu", cash.StatementListFilter{IDSuffix: "%%%%%%"})
}

// Dòng Tổng ở đáy danh sách: với mỗi bộ lọc, feeTotal, netTotal của số đếm bằng đúng tổng feeTotal, netTotal của các
// bảng kê danh sách trả về với cùng bộ lọc, và Total bằng số bảng kê. Không bảng kê nào khớp → mọi số là 0.
func TestListStatements_TotalsFollowFilters(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	e.shipment(delivered("T1", 300000))
	e.statement(uuid.Nil, nil, line{"T1", 300000, 20000, 1000}, line{"NGOAI1", 50000, 5000, 0})
	e.statement(uuid.Nil, nil, line{"NGOAI2", 70000, 7000, 0})
	e.rawStatement("parsing", time.Time{}, line{"T1", 300000, 20000, 0})
	e.rawStatement("matched", time.Date(2026, 11, 1, 3, 0, 0, 0, time.UTC), line{"CU1", 90000, 9000, 0})
	d1 := time.Date(2026, 11, 1, 0, 0, 0, 0, time.UTC)
	for _, c := range []struct {
		name     string
		f        cash.StatementListFilter
		n        int
		fee, net int64
	}{
		{"không lọc", cash.StatementListFilter{}, 4, 42000, 510000 - 42000},
		{"đã khớp", cash.StatementListFilter{Status: "matched"}, 3, 42000, 510000 - 42000},
		{"đang đọc tệp", cash.StatementListFilter{Status: "parsing"}, 1, 0, 0},
		{"mã vận đơn", cash.StatementListFilter{TrackingCode: "ngoai2"}, 1, 7000, 63000},
		{"ngày tạo", cash.StatementListFilter{CreatedFrom: &d1, CreatedTo: &d1}, 1, 9000, 81000},
		{"mã vận đơn + trạng thái", cash.StatementListFilter{TrackingCode: "T1", Status: "matched"}, 1, 26000, 350000 - 26000},
		{"không khớp gì", cash.StatementListFilter{TrackingCode: "KHONGCO"}, 0, 0, 0},
	} {
		items, counts := e.listAll(c.f)
		var fee, net int64
		for _, st := range items {
			fee += st.FeeTotal
			net += st.NetTotal
		}
		if len(items) != c.n || int(counts.Total) != c.n {
			t.Errorf("%s: %d bảng kê, số đếm %d, mong %d", c.name, len(items), counts.Total, c.n)
		}
		if counts.FeeTotal != fee || counts.NetTotal != net {
			t.Errorf("%s: dòng Tổng %d, %d lệch tổng các dòng %d, %d", c.name, counts.FeeTotal, counts.NetTotal, fee, net)
		}
		if fee != c.fee || net != c.net {
			t.Errorf("%s: tổng phí %d, thực nhận %d; mong %d, %d", c.name, fee, net, c.fee, c.net)
		}
	}
}

// Bảng kê của người bán khác (tài khoản hãng của PARTNER1) không có trong danh sách, số đếm, tổng của ELIMAZ, kể cả khi
// lọc đúng mã vận đơn hay đuôi ID của nó (ADR-29).
func TestListStatements_OtherSeller(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	mine := e.statement(uuid.Nil, nil, line{"CUATOI", 100000, 10000, 0})
	theirs := e.statement(e.shop.PartnerAccount, nil, line{"CUAHO", 900000, 90000, 0})
	e.wantIDs("không lọc", cash.StatementListFilter{}, mine)
	e.wantIDs("mã vận đơn của người bán khác", cash.StatementListFilter{TrackingCode: "CUAHO"})
	e.wantIDs("đuôi ID của người bán khác", cash.StatementListFilter{IDSuffix: theirs.String()})
	if _, counts := e.listAll(cash.StatementListFilter{}); counts.FeeTotal != 10000 || counts.NetTotal != 90000 {
		t.Errorf("tổng lẫn bảng kê của người bán khác: phí %d, thực nhận %d", counts.FeeTotal, counts.NetTotal)
	}
	var items []cash.Statement
	e.mustApp(func(tx pgx.Tx) error {
		var err error
		items, _, err = e.mod.Service.ListStatements(t.Context(), tx, cash.StatementListFilter{SellerID: e.shop.Partner, Limit: 10})
		return err //nolint:wrapcheck // test
	})
	if len(items) != 1 || items[0].ID != theirs {
		t.Errorf("người bán PARTNER1 phải thấy đúng bảng kê của mình: %+v", items)
	}
}
