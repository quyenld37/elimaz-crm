package reconcile_test

import (
	"fmt"
	"testing"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash/internal/postings"
	"elimaz.com.vn/crm/internal/modules/cash/internal/reconcile"
	"elimaz.com.vn/crm/internal/testkit/codtest"
)

// Mutation M3 (gremlins): đích từng ngăn 0 sai khi chỉ một ngăn (shop_received) khác 0; hoàn một phần mà COD 0 thì
// mọi ngăn 0 dù hãng báo đã thu (luật ghi sổ không ghi gì cho COD 0).
func TestMutM3_TargetEdges(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name string
		x    reconcile.Expectation
		b    postings.Balances
		want bool
	}{
		{
			"đang giao: chỉ shop_received lệch", reconcile.Target("shipping", false, 1000, 1000),
			postings.Balances{ToCollect: 1000, ShopReceived: 7, SalesClearing: -1000},
			false,
		},
		{
			"hủy: chỉ shop_received lệch", reconcile.Target("cancelled", false, 1000, 1000),
			postings.Balances{ShopReceived: 7},
			false,
		},
		{
			"hoàn một phần COD 0, hãng báo thu: sổ rỗng khớp", reconcile.Target("returned", true, 0, 500),
			postings.Balances{},
			true,
		},
		{
			"hoàn một phần COD 0: có tiền ở hãng → lệch", reconcile.Target("returning", true, 0, 500),
			postings.Balances{CarrierHolding: 500, SalesClearing: -500},
			false,
		},
	} {
		if got := c.x.Match(c.b); got != c.want {
			t.Errorf("%s: khớp = %v, mong %v", c.name, got, c.want)
		}
	}
}

// Mutation M3 (gremlins): lần chạy đọc theo trang (Batch 1) vẫn xét mọi bút toán, mọi vận đơn — trang đầy chưa phải
// trang cuối; bút toán hai dòng tổng khác 0 là transfer_unbalanced.
func TestMutM3_NightlyPagingAndTwoLineUnbalanced(t *testing.T) {
	t.Parallel()
	e := codtest.New(t)
	v3 := fleet(e)["V3 shipping"]
	bad := injectEntries(t, e, v3, "chen-hai-dong", entry{"to_collect", 1000}, entry{"carrier_holding", 500})
	var res reconcile.Result
	e.MustApp(func(tx pgx.Tx) error {
		var err error
		res, err = reconcile.Run(t.Context(), tx, reconcile.Options{Slot: slot0, Now: e.Now, Batch: 1})
		return err //nolint:wrapcheck // test
	})
	got := map[string]int{}
	for _, f := range res.Findings {
		got[f.Kind]++
		switch f.Kind {
		case reconcile.KindTransferUnbalanced:
			if f.Detail["transferId"] != bad.String() || f.Detail["lines"] != "2" || f.Detail["total"] != "1500" {
				t.Errorf("transfer_unbalanced: %v", f.Detail)
			}
		case reconcile.KindBalanceMismatch:
			if f.ShipmentID == nil || *f.ShipmentID != v3 {
				t.Errorf("balance_mismatch vận đơn %v, mong V3", f.ShipmentID)
			}
		}
	}
	want := map[string]int{reconcile.KindLedgerNonzero: 1, reconcile.KindTransferUnbalanced: 1, reconcile.KindBalanceMismatch: 1}
	if !res.Created || fmt.Sprint(got) != fmt.Sprint(want) {
		t.Errorf("phát hiện %v (created %v); mong %v", got, res.Created, want)
	}
}
