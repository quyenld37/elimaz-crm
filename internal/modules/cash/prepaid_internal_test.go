package cash

import "testing"

// Hoàn chỉ trừ tiền đang có lúc hoàn: chuyển khoản trước, rồi cọc, phần dư (tiền mặt) bỏ qua.
func TestPrepaid_Add(t *testing.T) {
	t.Parallel()
	type entry struct {
		method string
		amount int64
	}
	for _, c := range []struct {
		name    string
		entries []entry
		want    Prepaid
	}{
		{"không phiếu", nil, Prepaid{}},
		{"giảm chuyển khoản", []entry{{MethodBankTransfer, 200}, {MethodBankTransfer, -50}}, Prepaid{BankTransfer: 150}},
		{"hoàn tiền mặt rồi thu lại", []entry{{MethodRefund, -200}, {MethodBankTransfer, 100}}, Prepaid{BankTransfer: 100}},
		{"hoàn cọc rồi thu chuyển khoản", []entry{{MethodDeposit, 200}, {MethodRefund, -200}, {MethodBankTransfer, 100}}, Prepaid{BankTransfer: 100}},
		{"hoàn trừ chuyển khoản trước", []entry{{MethodDeposit, 200}, {MethodBankTransfer, 100}, {MethodRefund, -150}}, Prepaid{Deposit: 150}},
		{"trả thừa rồi chia lại", []entry{{MethodDeposit, 400}, {MethodRefund, -100}, {MethodDeposit, -50}, {MethodBankTransfer, 50}}, Prepaid{Deposit: 250, BankTransfer: 50}},
	} {
		var p Prepaid
		for _, e := range c.entries {
			p = p.add(e.method, e.amount)
		}
		if p != c.want {
			t.Errorf("%s: %+v, muốn %+v", c.name, p, c.want)
		}
	}
}
