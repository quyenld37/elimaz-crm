package fulfillment_test

import (
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
)

// Lần tra hành trình bổ sung mã chia; mã rỗng hay hỏng ở lần sau không xóa mã đã có.
func TestShipment_SortCodes(t *testing.T) {
	t.Parallel()
	e := newApplyEnv(t)
	o, _, _ := e.d1()
	id := e.awaiting(o).ID
	view := func() (v fulfillment.ShipmentView) {
		if err := e.app(func(tx pgx.Tx) (err error) {
			v, err = e.svc.ShipmentView(t.Context(), tx, id)
			return err //nolint:wrapcheck // test
		}); err != nil {
			t.Fatal(err)
		}
		return v
	}
	if got := view().Sort; got != (fulfillment.SortCodes{}) {
		t.Fatalf("hãng chưa cho mã: %+v, muốn trống", got)
	}
	steps := []struct{ in, want fulfillment.SortCodes }{
		{fulfillment.SortCodes{Sort: " 104125 ", Return: "Test RR pickup"}, fulfillment.SortCodes{Sort: "104125", Return: "Test RR pickup"}},
		{fulfillment.SortCodes{Zone: "n-33"}, fulfillment.SortCodes{Sort: "104125", Zone: "n-33", Return: "Test RR pickup"}},
		{fulfillment.SortCodes{Sort: "a\x00b"}, fulfillment.SortCodes{Sort: "104125", Zone: "n-33", Return: "Test RR pickup"}},
	}
	for i, s := range steps {
		in := e.input(id)
		in.Tracking.Sort = s.in
		if _, err := e.tryApply(in); err != nil {
			t.Fatalf("bước %d: %v", i, err)
		}
		if got := view().Sort; got != s.want {
			t.Fatalf("bước %d: %+v, muốn %+v", i, got, s.want)
		}
	}
}

// Gửi hãng với options đã gửi nhưng mọi ô trống (nhân viên gõ 0đ phí từ chối) mà tài khoản có tùy chọn mặc định: dùng đúng
// options đã so phí, không quote_stale và không lặng lẽ lấy phí mặc định. Không gửi options → mặc định của tài khoản.
func TestShip_EmptyOptionsMatchQuote(t *testing.T) {
	t.Parallel()
	a, b, _ := vc02Carriers()
	e := newQuoteEnv(t, a, b)
	e.ownerExec(`UPDATE fulfillment.carrier_accounts SET default_options = '{"feeOnRefuse":30000}' WHERE id = $1`, e.accounts["qa"])
	for _, c := range []struct {
		options *fulfillment.Options
		want    int64
	}{{&fulfillment.Options{}, 0}, {nil, 30000}} {
		o, _ := e.order(1)
		q := e.okQuoteOf(o, fulfillment.QuoteRequest{AccountIDs: []uuid.UUID{e.accounts["qa"]}, Options: c.options})
		v, err := e.quoteShip(fulfillment.ShipInput{
			OrderID: o.ID, CarrierAccountID: e.accounts["qa"], Service: q.Service, QuoteID: &q.QuoteID, OptionsSet: c.options != nil,
		})
		if err != nil || v.Options.FeeOnRefuse != c.want {
			t.Fatalf("options %v: phí từ chối %d, lỗi %v; muốn %d", c.options, v.Options.FeeOnRefuse, err, c.want)
		}
	}
}

// Không gửi options: phí từ chối nhận theo cài đặt chung của shop, báo phí và gửi hãng khớp nhau; tài khoản đặt riêng thì
// theo tài khoản; hãng không có tùy chọn này thì không áp.
func TestShip_FeeOnRefuseFromSettings(t *testing.T) {
	t.Parallel()
	a, b, _ := vc02Carriers()
	e := newQuoteEnv(t, a, &quoteCarrier{key: b.key, results: b.results, noFeeOnRefuse: true})
	st := fulfillment.DefaultSettings()
	version := int64(0)
	for _, c := range []struct {
		carrier       string
		setting, want int64
		account       string
	}{
		{"qa", 45000, 45000, `{}`}, {"qa", 0, 0, `{}`}, {"qa", 45000, 20000, `{"feeOnRefuse":20000}`}, {"qb", 45000, 0, `{}`},
	} {
		st.FeeOnRefuse = c.setting
		e.staff.Exec(t, e.tenant, func(tx pgx.Tx) (err error) {
			version, err = fulfillment.SaveSettings(t.Context(), tx, st, version, fulfillment.Actor{TenantID: e.tenant})
			return err //nolint:wrapcheck // test
		})
		e.ownerExec(`UPDATE fulfillment.carrier_accounts SET default_options = $2 WHERE id = $1`, e.accounts[c.carrier], c.account)
		o, _ := e.order(1)
		q := e.okQuoteOf(o, fulfillment.QuoteRequest{AccountIDs: []uuid.UUID{e.accounts[c.carrier]}})
		v, err := e.quoteShip(fulfillment.ShipInput{
			OrderID: o.ID, CarrierAccountID: e.accounts[c.carrier], Service: q.Service, QuoteID: &q.QuoteID,
		})
		if err != nil || v.Options.FeeOnRefuse != c.want {
			t.Fatalf("%+v: phí từ chối %d, lỗi %v", c, v.Options.FeeOnRefuse, err)
		}
	}
}
