package queries_test

import (
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/queries"
	"elimaz.com.vn/crm/internal/testkit"
	"elimaz.com.vn/crm/internal/testkit/reportseed"
)

// Ô tìm hỏng (NUL, UTF-8 sai, quá dài) bị từ chối trước khi chạm database (tx nil), lỗi không nhắc lại chữ đã gõ.
func TestPosSales_BadFilter(t *testing.T) {
	t.Parallel()
	for name, f := range map[string]queries.PosSaleFilter{
		"mã có NUL":         {Code: "DH\x00", Limit: 1},
		"mã sai UTF-8":      {Code: "DH\xff", Limit: 1},
		"hàng có NUL":       {Product: "bimat\x00", Limit: 1},
		"hàng chỉ dấu cách": {Product: "  ", Limit: 1},
		"hàng quá dài":      {Product: strings.Repeat("bimat", 200), Limit: 1},
	} {
		_, _, err := queries.PosSales(t.Context(), nil, uuid.New(), f)
		if !errors.Is(err, queries.ErrInvalidInput) || strings.Contains(err.Error(), "bimat") {
			t.Errorf("%s: %v, muốn ErrInvalidInput không kèm chữ đã gõ", name, err)
		}
	}
}

// Hai hóa đơn cùng giờ, một hóa đơn sau, một đơn không ở quầy: thứ tự, lật trang không sót không lặp khi trùng giờ, biên giờ
// nửa mở, ký tự đại diện của LIKE trong ô mã là chữ thường, người bán khác không thấy.
func TestPosSales_List(t *testing.T) {
	t.Parallel()
	s, tenant, seed, at := posSeed(t)
	item := []reportseed.Item{{Variant: seed.Variant(seed.Own(), "Đầm", "D-S"), Qty: 2, Price: 100_000}}
	order := func(at time.Time) uuid.UUID {
		return seed.Order(reportseed.OrderSpec{Items: item, History: []reportseed.Step{{To: "new", At: at}, {To: "confirmed", At: at}}})
	}
	early, twin, late := order(at), order(at), order(at.Add(time.Hour))
	order(at)
	seedPosSales(t, s, tenant, at, []uuid.UUID{early, twin, late})
	twins := []uuid.UUID{early, twin}
	slices.SortFunc(twins, func(a, b uuid.UUID) int { return strings.Compare(b.String(), a.String()) })
	all := append([]uuid.UUID{late}, twins...)
	s.Exec(t, tenant, func(tx pgx.Tx) error {
		list := func(seller uuid.UUID, f queries.PosSaleFilter) (ids []uuid.UUID, next *queries.PosSaleCursor) {
			t.Helper()
			f.Limit = max(f.Limit, 1)
			rows, next, err := queries.PosSales(t.Context(), tx, seller, f)
			if err != nil {
				t.Fatal(err)
			}
			for _, r := range rows {
				if len(r.Lines) != 1 || r.Lines[0].Total != 200_000 || r.Lines[0].UnitPrice != 100_000 || r.GrandTotal != 200_000 {
					t.Errorf("hóa đơn: %+v", r)
				}
				ids = append(ids, r.ID)
			}
			return ids, next
		}
		later := at.Add(time.Hour)
		for name, c := range map[string]struct {
			f    queries.PosSaleFilter
			want []uuid.UUID
		}{
			"mọi hóa đơn":        {queries.PosSaleFilter{Limit: 10}, all},
			"từ một giờ":         {queries.PosSaleFilter{Limit: 10, From: &later}, all[:1]},
			"trước một giờ":      {queries.PosSaleFilter{Limit: 10, Until: &later}, twins},
			"ký tự đại diện %":   {queries.PosSaleFilter{Limit: 10, Code: "%"}, nil},
			"ký tự đại diện _":   {queries.PosSaleFilter{Limit: 10, Code: "_"}, nil},
			"không khách nào":    {queries.PosSaleFilter{Limit: 10, Customers: []queries.CustomerMatch{{Roots: []uuid.UUID{}}}}, nil},
			"tên hàng không dấu": {queries.PosSaleFilter{Limit: 10, Product: "dam"}, all},
		} {
			if got, _ := list(seed.Own(), c.f); !slices.Equal(got, c.want) {
				t.Errorf("%s: %v, muốn %v", name, got, c.want)
			}
		}
		pageThrough(t, all, func(after *queries.PosSaleCursor) ([]uuid.UUID, *queries.PosSaleCursor) {
			return list(seed.Own(), queries.PosSaleFilter{Limit: 1, After: after})
		})
		if got, _ := list(seed.Seller("khac", "partner"), queries.PosSaleFilter{Limit: 10}); len(got) != 0 {
			t.Errorf("người bán khác thấy %v", got)
		}
		return nil
	})
}

func posSeed(t *testing.T) (*testkit.Staff, uuid.UUID, *reportseed.Seed, time.Time) {
	t.Helper()
	s := testkit.OpenStaff(t)
	tenant := s.Tenant(t, "A")
	return s, tenant, reportseed.New(t, s.Owner, tenant), time.Date(2026, 12, 30, 2, 0, 0, 0, time.UTC)
}

// seedPosSales mở một ca và gắn các đơn ids vào ca đó thành hóa đơn quầy trả đủ 200.000 tiền mặt.
func seedPosSales(t *testing.T, s *testkit.Staff, tenant uuid.UUID, at time.Time, ids []uuid.UUID) {
	t.Helper()
	s.Exec(t, tenant, func(tx pgx.Tx) error {
		shift := uuid.New()
		if _, err := tx.Exec(t.Context(), "INSERT INTO pos.shifts (id, tenant_id, opened_at, opened_by, opening_cash) VALUES ($1, $2, $3, $4, 0)",
			shift, tenant, at, uuid.New()); err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err := tx.Exec(t.Context(), `INSERT INTO pos.sales (order_id, tenant_id, shift_id, cashier_id, sold_at, cash, bank_transfer, return_credit,
			tendered, change) SELECT id, $2, $3, $4, created_at, 200000, 0, 0, 200000, 0 FROM ord.orders WHERE id = ANY ($1)`,
			ids, tenant, shift, uuid.New())
		return err //nolint:wrapcheck // test
	})
}

// pageThrough lật từng trang một dòng: phải ra đúng want, không sót không lặp, trang cuối không còn con trỏ.
func pageThrough(t *testing.T, want []uuid.UUID, page func(after *queries.PosSaleCursor) ([]uuid.UUID, *queries.PosSaleCursor)) {
	t.Helper()
	var paged []uuid.UUID
	var after *queries.PosSaleCursor
	for range len(want) {
		ids, next := page(after)
		paged, after = append(paged, ids...), next
	}
	if !slices.Equal(paged, want) || after != nil {
		t.Errorf("lật trang: %v, muốn %v, con trỏ cuối %v", paged, want, after)
	}
}
