package postings_test

import (
	"reflect"
	"testing"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/modules/cash/internal/postings"
)

// Mutation M3 (gremlins): đảo "đã giao" khi tiền đã về shop chỉ qua bút toán phí (shop_received ≠ 0, chưa có remitted)
// vẫn chỉ phát hiện, không đảo; đảo tìm collected gần nhất chưa bị đảo dù sau nó còn bút toán khác (returned của giao
// thu thiếu).
func TestMutM3_RulesReversal(t *testing.T) {
	t.Parallel()
	const x, c, fee = 630000, 400000, 25000
	expected, _, _ := fixtures()
	t.Run("phí-only đã về shop → chỉ phát hiện", func(t *testing.T) {
		t.Parallel()
		_, collected, delivered := fixtures()
		delivered.ShopReceived, delivered.CarrierFee = -fee, fee
		feeOnly := postings.Transfer{ID: uuid.New(), Kind: "fee", Entries: []postings.Entry{
			{Account: postings.AccountCarrierFee, Amount: fee}, {Account: postings.AccountShopReceived, Amount: -fee},
		}}
		acts, err := postings.Rules(postings.Input{
			ShipmentID: ship(), Seq: 7, Status: "returning", COD: x, Balances: delivered,
			Effects:   []string{postings.EffDeliveryReversed, postings.EffReturning},
			Transfers: []postings.Transfer{expected, collected, feeOnly},
		})
		if want := []string{"finding:" + postings.FindingRemittedThenReturned}; err != nil || !reflect.DeepEqual(kinds(acts), want) {
			t.Errorf("hành động %v, %v; muốn %v", kinds(acts), err, want)
		}
	})
	t.Run("collected trước returned → đảo collected", func(t *testing.T) {
		t.Parallel()
		collected := postings.Transfer{ID: uuid.New(), Kind: postings.KindCollected, Entries: []postings.Entry{
			{Account: postings.AccountToCollect, Amount: -c}, {Account: postings.AccountCarrierHolding, Amount: c},
		}}
		returned := postings.Transfer{ID: uuid.New(), Kind: postings.KindReturned, Entries: []postings.Entry{
			{Account: postings.AccountToCollect, Amount: -(x - c)}, {Account: postings.AccountSalesClearing, Amount: x - c},
		}}
		in := postings.Input{
			ShipmentID: ship(), Seq: 7, Status: "returning", COD: x,
			Balances:  postings.Balances{CarrierHolding: c, SalesClearing: -c},
			Effects:   []string{postings.EffDeliveryReversed},
			Transfers: []postings.Transfer{expected, collected, returned},
		}
		acts, err := postings.Rules(in)
		if err != nil || len(acts) != 1 || acts[0].Reverse != collected.ID {
			t.Fatalf("hành động %v, %v; muốn đảo collected", kinds(acts), err)
		}
		if got := apply(in.Balances, in.Transfers, acts); got != (postings.Balances{ToCollect: c, SalesClearing: -c}) {
			t.Errorf("số dư sau đảo %+v", got)
		}
	})
}
