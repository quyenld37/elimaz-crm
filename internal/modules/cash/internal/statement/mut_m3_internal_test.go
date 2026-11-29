package statement

import (
	"testing"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/modules/cash/internal/postings"
)

// Mutation M3 (gremlins): trong một lô, dòng thứ hai cùng vận đơn sau một dòng đã khớp (remitted) là duplicate — sổ
// cộng dần ghi nhận "đã có remitted"; dòng phí-only không đặt cờ đó.
func TestMutM3_LedgerRemittedFlag(t *testing.T) {
	t.Parallel()
	sid, other := uuid.New(), uuid.New()
	l := ledger{}
	paid := Fact{ShipmentID: &sid, COD: 630000, Fee: 32000, Delivered: true, Holding: 630000}
	if v, kind, _, _, after := l.verdict(paid); v.Status != MatchMatched || kind != postings.KindRemitted || after != 0 {
		t.Fatalf("dòng đầu: %s %s holding sau %d", v.Status, kind, after)
	}
	if v, kind, es, _, _ := l.verdict(paid); v.Status != MatchDuplicate || kind != "" || es != nil {
		t.Errorf("dòng lặp cùng lô: %s %s %v; muốn duplicate, không bút toán", v.Status, kind, es)
	}
	fee := Fact{ShipmentID: &other, Fee: 25000, Delivered: true, Holding: 0}
	if v, kind, _, _, _ := l.verdict(fee); v.Status != MatchFeeOnly || kind != kindFee {
		t.Fatalf("phí-only: %s %s", v.Status, kind)
	}
	if v, _, _, _, _ := l.verdict(Fact{ShipmentID: &other, COD: 0, Delivered: true}); v.Status != MatchMatched {
		t.Errorf("sau phí-only (chưa remitted), dòng COD 0 = holding 0: %s; muốn matched", v.Status)
	}
}
