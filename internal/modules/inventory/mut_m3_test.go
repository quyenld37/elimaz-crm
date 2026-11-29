package inventory_test

import (
	"testing"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/modules/inventory"
)

// Mutation M3 (gremlins): thất lạc nhiều (biến thể, kho) trừ đủ mọi dòng, không dừng sau dòng đầu.
func TestMutM3_RecordLossManyVariants(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	vs := []uuid.UUID{e.stock(5), e.stock(6), e.stock(7)}
	lines := make([]inventory.LossLine, len(vs))
	for i, v := range vs {
		lines[i] = inventory.LossLine{VariantID: v, WarehouseID: e.warehouse, Qty: 2}
	}
	ref := uuid.New()
	if err := e.recordLoss(ref, "missing_items", lines...); err != nil {
		t.Fatal(err)
	}
	for i, v := range vs {
		want(t, e.balance(v), inventory.Balance{OnHand: int32(3 + i), Available: int32(3 + i)})
	}
	if n := e.ledgerRows("adjust", ref, "loss"); n != len(vs) {
		t.Errorf("sổ loss: %d dòng, mong %d", n, len(vs))
	}
}
