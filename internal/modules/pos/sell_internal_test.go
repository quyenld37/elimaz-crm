package pos

import (
	"errors"
	"fmt"
	"strings"
	"testing"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/modules/order"
)

// Tiền thu phải đúng bằng tổng hóa đơn; tiền thừa chỉ nằm ở tiền khách đưa.
func TestPayment_Check(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct {
		p     Payment
		total int64
		want  error
	}{
		"tiền mặt vừa đủ":              {Payment{Cash: 250, Tendered: 250}, 250, nil},
		"khách đưa thừa":               {Payment{Cash: 250, Tendered: 500}, 250, nil},
		"tách tiền":                    {Payment{Cash: 100, BankTransfer: 150, Tendered: 100}, 250, nil},
		"chỉ chuyển khoản":             {Payment{BankTransfer: 250}, 250, nil},
		"hóa đơn 0 đồng":               {Payment{}, 0, nil},
		"thiếu một đồng":               {Payment{Cash: 249, Tendered: 500}, 250, ErrPaymentShort},
		"đưa ít hơn phần tiền mặt":     {Payment{Cash: 250, Tendered: 249}, 250, ErrPaymentShort},
		"tách tiền, đưa thiếu một ít":  {Payment{Cash: 100, BankTransfer: 150, Tendered: 99}, 250, ErrPaymentShort},
		"ghi thu cả tiền thừa":         {Payment{Cash: 500, Tendered: 500}, 250, ErrInvalidInput},
		"chuyển khoản thừa một đồng":   {Payment{BankTransfer: 251}, 250, ErrInvalidInput},
		"chưa đưa tiền, hóa đơn > 0":   {Payment{}, 250, ErrPaymentShort},
		"trả bằng hai cách, quá tổng":  {Payment{Cash: 200, BankTransfer: 200, Tendered: 200}, 250, ErrInvalidInput},
		"tiền mặt 0, khách vẫn đưa 50": {Payment{BankTransfer: 250, Tendered: 50}, 250, nil},
	} {
		if err := c.p.check(c.total); !errors.Is(err, c.want) {
			t.Errorf("%s: %v, muốn %v", name, err, c.want)
		}
	}
}

// Số âm, số quá trần ở bất kỳ ô tiền nào, ghi chú hỏng, hóa đơn không dòng đều bị từ chối trước khi chạm database.
func TestSaleInput_Check(t *testing.T) {
	t.Parallel()
	ok := func() SaleInput {
		return SaleInput{Lines: []SaleLine{{Qty: 1, UnitPrice: maxMoney}}, GrandTotal: maxMoney}
	}
	if err := ok().check(); err != nil {
		t.Fatalf("hóa đơn đúng: %v", err)
	}
	for name, change := range map[string]func(in *SaleInput){
		"không dòng":         func(in *SaleInput) { in.Lines = nil },
		"ghi chú có NUL":     func(in *SaleInput) { in.Note = "a\x00" },
		"ghi chú quá dài":    func(in *SaleInput) { in.Note = strings.Repeat("ă", maxText+1) },
		"đơn giá âm":         func(in *SaleInput) { in.Lines[0].UnitPrice = -1 },
		"giảm dòng âm":       func(in *SaleInput) { in.Lines[0].LineDiscount = -1 },
		"giảm hóa đơn âm":    func(in *SaleInput) { in.OrderDiscount = -1 },
		"giảm mã âm":         func(in *SaleInput) { in.CouponDiscount = -1 },
		"tổng quá trần":      func(in *SaleInput) { in.GrandTotal = maxMoney + 1 },
		"khách đưa quá":      func(in *SaleInput) { in.Payment.Tendered = maxMoney + 1 },
		"tiền mặt âm":        func(in *SaleInput) { in.Payment.Cash = -1 },
		"chuyển khoản quá":   func(in *SaleInput) { in.Payment.BankTransfer = maxMoney + 1 },
		"đơn giá quá trần":   func(in *SaleInput) { in.Lines[0].UnitPrice = maxMoney + 1 },
		"giảm dòng quá trần": func(in *SaleInput) { in.Lines[0].LineDiscount = maxMoney + 1 },
	} {
		in := ok()
		change(&in)
		if err := in.check(); !errors.Is(err, ErrInvalidInput) {
			t.Errorf("%s: %v, muốn ErrInvalidInput", name, err)
		}
	}
}

// Giá màn hình khớp giá đang chạy thì nêu chiến dịch; lệch thì báo giá mới của mọi dòng lệch; gõ giá cần quyền.
func TestOrderLines(t *testing.T) {
	t.Parallel()
	a, b := uuid.New(), uuid.New()
	camp := &order.ItemCampaign{ID: uuid.New(), UnitDiscount: 40_000}
	prices := []order.CampaignPrice{{VariantID: a, ListPrice: 200_000, Campaign: camp}, {VariantID: b, ListPrice: 100_000}}

	got, err := orderLines([]SaleLine{{VariantID: a, Qty: 2, UnitPrice: 160_000, LineDiscount: 5_000}, {VariantID: b, Qty: 1, UnitPrice: 100_000}}, prices, false)
	if err != nil || len(got) != 2 {
		t.Fatalf("giá đang chạy: %+v, %v", got, err)
	}
	if got[0].Campaign == nil || got[0].Campaign.ID != camp.ID || got[0].Campaign.UnitDiscount != 40_000 || got[0].LineDiscount != 5_000 ||
		got[0].Quantity != 2 || got[0].UnitPrice != nil {
		t.Errorf("dòng có chiến dịch: %+v", got[0])
	}
	if got[1].Campaign != nil || got[1].UnitPrice != nil {
		t.Errorf("dòng không chiến dịch: %+v", got[1])
	}

	_, err = orderLines([]SaleLine{{VariantID: a, Qty: 1, UnitPrice: 200_000}, {VariantID: b, Qty: 1, UnitPrice: 90_000}}, prices, true)
	if ce, ok := errors.AsType[*order.CampaignChangedError](err); !ok || len(ce.Lines) != 2 || ce.Lines[0].VariantID != a {
		t.Errorf("giá cũ: %v", err)
	}
	typed := []SaleLine{{VariantID: b, Qty: 1, UnitPrice: 90_000, PriceTyped: true}}
	if _, err = orderLines(typed, prices, false); !errors.Is(err, order.ErrPriceForbidden) {
		t.Errorf("gõ giá thiếu quyền: %v", err)
	}
	if got, err = orderLines(typed, prices, true); err != nil || got[0].UnitPrice == nil || *got[0].UnitPrice != 90_000 {
		t.Errorf("gõ giá có quyền: %+v, %v", got, err)
	}
	if got, err = orderLines([]SaleLine{{VariantID: uuid.New(), Qty: 1, UnitPrice: 1}}, prices, false); err != nil || len(got) != 1 {
		t.Errorf("biến thể lạ để module đơn từ chối: %+v, %v", got, err)
	}
}

// In lệnh bán vào log không lộ tên, SĐT khách và ghi chú.
func TestSaleInput_LogValue(t *testing.T) {
	t.Parallel()
	in := SaleInput{Note: "gói quà", GrandTotal: 5, Customer: SaleCustomer{Name: "Chị Hồng", Phone: "0901234567"}}
	if s := fmt.Sprint(in.LogValue()); strings.Contains(s, "quà") || strings.Contains(s, "Hồng") || strings.Contains(s, "0901") || !strings.Contains(s, "5") {
		t.Errorf("log: %s", s)
	}
}
