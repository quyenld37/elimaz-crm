package affiliate_test

import (
	"maps"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/affiliate"
)

// Sổ hoa hồng cho biết vì sao bị trừ (CTV-9), đọc từ bút toán đang có, không đổi cách ghi sổ.
func TestReasonCode(t *testing.T) {
	t.Parallel()
	id := uuid.NewString()
	for _, c := range []struct {
		name, kind, key, status, cancel string
		want                            string
	}{
		{name: "ghi nhận", kind: "accrual", key: "accrual:" + id + ":1", status: "pending"},
		{name: "điều chỉnh", kind: "adjustment", key: "adjustment:undo"},
		{name: "trả một phần", kind: "reversal", key: "return:" + id + ":1:1", status: "pending", want: "partially_returned"},
		{name: "trả một phần rồi mới hủy", kind: "reversal", key: "return:" + id + ":1:1", status: "cancelled", cancel: "fully_returned", want: "partially_returned"},
		{name: "trả hết", kind: "reversal", key: "return:" + id + ":2:1", status: "cancelled", cancel: "fully_returned", want: "fully_returned"},
		{name: "trả hết sau khi đã chi", kind: "clawback", key: "return:" + id + ":2:1", status: "paid", want: "fully_returned"},
		{name: "trả từ lần giao trước", kind: "reversal", key: "return:" + id + ":1:0", status: "pending", want: "partially_returned"},
		{name: "loại đơn", kind: "reversal", key: "undo:" + id + ":1", status: "cancelled", cancel: "attribution_rejected", want: "attribution_rejected"},
		{name: "hoàn sau khi đã chi", kind: "clawback", key: "undo:" + id + ":1", status: "cancelled", cancel: "returned_before_delivery", want: "returned_before_delivery"},
		{name: "hãng sửa đã giao", kind: "reversal", key: "undo:" + id + ":1", status: "estimated", want: "delivery_reversed"},
		{name: "sửa đã giao rồi trả hết", kind: "reversal", key: "undo:" + id + ":1", status: "cancelled", cancel: "fully_returned", want: "delivery_reversed"},
		{name: "đã giao lại", kind: "reversal", key: "undo:" + id + ":0", status: "pending"},
		{name: "khóa lạ", kind: "reversal", key: "khac"},
	} {
		if got := affiliate.ReasonCode(affiliate.LedgerRow{
			Kind: c.kind, IdempotencyKey: c.key, CommissionStatus: c.status, CancelReason: c.cancel, AccrualSeq: 1, CommissionQuantity: 2,
		}); got != c.want {
			t.Errorf("%s: %q, muốn %q", c.name, got, c.want)
		}
	}
}

// reasons đếm bút toán của CTV id theo "loại/lý do".
func (e *flowEnv) reasons(id uuid.UUID) map[string]int {
	e.t.Helper()
	out := map[string]int{}
	e.app(func(tx pgx.Tx) error {
		rows, err := affiliate.Ledger(e.t.Context(), tx, &id, nil, nil, 100)
		for _, r := range rows {
			out[r.Kind+"/"+affiliate.ReasonCode(r)]++
		}
		return err //nolint:wrapcheck // test
	})
	return out
}

func TestLedger_ReasonCode(t *testing.T) {
	t.Parallel()
	want := func(e *flowEnv, label string, id uuid.UUID, m map[string]int) {
		e.t.Helper()
		if got := e.reasons(id); !maps.Equal(got, m) {
			e.t.Fatalf("%s: %v, muốn %v", label, got, m)
		}
	}
	t.Run("khách trả", func(t *testing.T) {
		t.Parallel()
		e := newFlowEnv(t)
		f, o, _, _ := e.deliveredOrder()
		at := t0.Add(2 * time.Hour)
		e.ret(o, 0, 1, at)
		want(e, "trả 1 trong 2", f.ID, map[string]int{"accrual/": 2, "reversal/partially_returned": 1})
		e.ret(o, 0, 1, at.Add(time.Hour))
		want(e, "trả nốt", f.ID, map[string]int{"accrual/": 2, "reversal/partially_returned": 1, "reversal/fully_returned": 1})
	})
	t.Run("đảo giao rồi hoàn", func(t *testing.T) {
		t.Parallel()
		e := newFlowEnv(t)
		f, o, shipment, _ := e.deliveredOrder()
		at := t0.Add(2 * time.Hour)
		e.reverse(o, shipment, at)
		e.sync(o.ID, at)
		want(e, "đảo giao", f.ID, map[string]int{"accrual/": 2, "reversal/delivery_reversed": 2})
		e.returnToShop(o, shipment, at)
		e.sync(o.ID, at)
		want(e, "hoàn về", f.ID, map[string]int{"accrual/": 2, "reversal/returned_before_delivery": 2})
	})
	t.Run("bỏ CTV khỏi đơn đã giao", func(t *testing.T) {
		t.Parallel()
		e := newFlowEnv(t)
		f, o, _, _ := e.deliveredOrder()
		e.app(e.assignBecause("đơn này khách tự tìm tới shop", o.ID, nil, e.attribution(o.ID).Version, true))
		rs := e.reasons(f.ID)
		if rs["reversal/attribution_changed"]+rs["reversal/attribution_rejected"] != 2 {
			t.Fatalf("bỏ CTV: %v", rs)
		}
	})
}
