package inventory

import (
	"context"
	"fmt"
	"math/big"
	"slices"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/inventory/internal/store"
)

// AverageCosts trả Giá vốn (đồng) của từng biến thể trong variantIDs, trong tx của bên gọi (tenancy.WithTenant). Biến
// thể chưa có Giá vốn (chưa nhập kho lần nào có giá) không có khóa trong map: thiếu khóa khác với Giá vốn 0 đồng. Hàm
// không kiểm quyền: bên gọi chỉ trả số này cho người có quyền catalog.cost.read.
func AverageCosts(ctx context.Context, tx pgx.Tx, variantIDs []uuid.UUID) (map[uuid.UUID]int64, error) {
	rows, err := store.New(tx).ListAverageCosts(ctx, variantIDs)
	if err != nil {
		return nil, fmt.Errorf("đọc giá vốn: %w", err)
	}
	out := make(map[uuid.UUID]int64, len(rows))
	for i := range rows {
		out[rows[i].VariantID] = rows[i].AvgCost
	}
	return out, nil
}

// Giá vốn bình quân (KHO-2; công thức chốt ở docs/plan/san-pham.md): chỉ dòng nhập có giá làm đổi Giá vốn. "Tồn" là
// on_hand cộng mọi kho, gồm cả hàng đang giao.

// NextCost trả Giá vốn sau một dòng nhập có giá: (before × cost + qty × unit) / (before + qty), làm tròn tới đồng gần
// nhất, 0,5 thì lên. before là tồn mọi kho ngay trước dòng nhập, qty > 0; before ≤ 0 hoặc cost nil (chưa có Giá vốn) →
// unit. Nhân bằng big.Int nên không tràn; kết quả nằm giữa cost và unit.
func NextCost(before int64, cost *int64, qty int32, unit int64) int64 {
	if before <= 0 || cost == nil {
		return unit
	}
	sum := new(big.Int).Mul(big.NewInt(before), big.NewInt(*cost))
	sum.Add(sum, new(big.Int).Mul(big.NewInt(int64(qty)), big.NewInt(unit)))
	after := new(big.Int).Add(big.NewInt(before), big.NewInt(int64(qty)))
	// (2 × sum + after) / (2 × after): làm tròn nửa lên của số không âm.
	sum.Lsh(sum, 1).Add(sum, after)
	return sum.Quo(sum, after.Lsh(after, 1)).Int64()
}

// CostEvent là một thay đổi on_hand của một biến thể: Qty âm là giảm; UnitCost chỉ có ở dòng nhập có giá.
type CostEvent struct {
	Qty      int32
	UnitCost *int64
}

// ReplayCost dựng Giá vốn từ mọi thay đổi on_hand (cộng mọi kho) của một biến thể theo thứ tự đã xảy ra. nil: chưa có
// dòng nhập nào có giá.
func ReplayCost(events []CostEvent) *int64 {
	var (
		stock int64
		cost  *int64
	)
	for _, e := range events {
		if e.UnitCost != nil && e.Qty > 0 {
			cost = new(NextCost(stock, cost, e.Qty, *e.UnitCost))
		}
		stock += int64(e.Qty)
	}
	return cost
}

// lockCosts khóa Giá vốn của các mã (chèn dòng trống khi chưa có) và trả số đang lưu của từng mã (nil: chưa có). Gọi
// trước khi chèn hay khóa số dư (ADR-46 nhóm 11).
func lockCosts(ctx context.Context, q *store.Queries, variantIDs []uuid.UUID) (map[uuid.UUID]*int64, error) {
	if err := q.EnsureVariantCosts(ctx, variantIDs); err != nil {
		return nil, fmt.Errorf("chèn dòng giá vốn: %w", err)
	}
	rows, err := q.LockVariantCosts(ctx, variantIDs)
	if err != nil {
		return nil, fmt.Errorf("khóa giá vốn: %w", err)
	}
	out := make(map[uuid.UUID]*int64, len(rows))
	for _, r := range rows {
		out[r.VariantID] = nil
		if r.AvgCost.Valid {
			out[r.VariantID] = &r.AvgCost.Int64
		}
	}
	return out, nil
}

// lockOnHand khóa số dư mọi kho của các mã (sau lockCosts) và trả on_hand cộng mọi kho của từng mã.
func lockOnHand(ctx context.Context, q *store.Queries, variantIDs []uuid.UUID) (map[uuid.UUID]int64, error) {
	rows, err := q.LockOnHandOfVariants(ctx, variantIDs)
	if err != nil {
		return nil, fmt.Errorf("khóa số dư mọi kho: %w", err)
	}
	out := make(map[uuid.UUID]int64, len(variantIDs))
	for _, r := range rows {
		out[r.VariantID] += int64(r.OnHand)
	}
	return out, nil
}

// lockCostsAndStock khóa Giá vốn rồi số dư ở mọi kho của các mã, và trả Giá vốn đang lưu cùng tồn mọi kho. Kho chưa có dòng
// số dư của mã thì chèn dòng 0: nếu một transaction khác đang đưa mã vào kho đó lần đầu mà chưa commit, lệnh này chờ nó,
// không thì phần đó bị bỏ sót khỏi "tồn" và Giá vốn lưu khác số dựng lại.
func lockCostsAndStock(ctx context.Context, q *store.Queries, variantIDs []uuid.UUID,
) (costs map[uuid.UUID]*int64, onHand map[uuid.UUID]int64, err error) {
	if costs, err = lockCosts(ctx, q, variantIDs); err != nil {
		return nil, nil, err
	}
	if err := q.EnsureAndLockBalances(ctx, store.EnsureAndLockBalancesParams{VariantIds: variantIDs}); err != nil {
		return nil, nil, fmt.Errorf("chèn và khóa số dư mọi kho: %w", err)
	}
	onHand, err = lockOnHand(ctx, q, variantIDs)
	return costs, onHand, err
}

// setCost ghi Giá vốn next của mã khi khác old (đang lưu, đã khóa).
func setCost(ctx context.Context, q *store.Queries, variantID uuid.UUID, old, next *int64) error {
	if (old == nil) == (next == nil) && (old == nil || *old == *next) {
		return nil
	}
	p := store.SetVariantCostParams{VariantID: variantID}
	if next != nil {
		p.AvgCost = pgtype.Int8{Int64: *next, Valid: true}
	}
	if err := q.SetVariantCost(ctx, p); err != nil {
		return fmt.Errorf("ghi giá vốn: %w", err)
	}
	return nil
}

// recomputeCosts dựng lại Giá vốn của các mã từ sổ và dòng phiếu hiện tại (ListCostEvents) trong tx của bên gọi, dưới
// khóa Giá vốn và số dư mọi kho. Bên gọi đã khóa phiếu (nếu có) trước và chưa khóa số dư ngoài các mã này.
func (w Writer) recomputeCosts(ctx context.Context, tx pgx.Tx, variantIDs []uuid.UUID) error {
	q := store.New(tx)
	old, err := lockCosts(ctx, q, variantIDs)
	if err != nil {
		return err
	}
	if _, err := lockOnHand(ctx, q, variantIDs); err != nil {
		return err
	}
	rows, err := q.ListCostEvents(ctx, variantIDs)
	if err != nil {
		return fmt.Errorf("đọc sổ để tính giá vốn: %w", err)
	}
	events := make(map[uuid.UUID][]CostEvent, len(old))
	for _, r := range rows {
		e := CostEvent{Qty: r.Qty}
		if r.Priced {
			e.UnitCost = &r.UnitCost
		}
		events[r.VariantID] = append(events[r.VariantID], e)
	}
	ids := slices.SortedFunc(slices.Values(variantIDs), compareUUID)
	for _, id := range slices.Compact(ids) {
		if err := setCost(ctx, q, id, old[id], ReplayCost(events[id])); err != nil {
			return err
		}
	}
	return nil
}

// RecomputeCostsAfter dựng lại Giá vốn của lô tối đa limit mã > after đã có trong phiếu nhập ghi sổ, trong tx của bên gọi
// (tenancy.WithTenant), và trả các mã đó theo thứ tự tăng dần (rỗng: hết). Chạy lại cho cùng kết quả. Dùng cho lệnh
// `crm recompute-variant-costs`; đường ghi sổ, sửa, xóa phiếu không gọi hàm này.
func (w Writer) RecomputeCostsAfter(ctx context.Context, tx pgx.Tx, after uuid.UUID, limit int32) ([]uuid.UUID, error) {
	ids, err := store.New(tx).ListImportedVariantsAfter(ctx, store.ListImportedVariantsAfterParams{After: after, MaxRows: limit})
	if err != nil {
		return nil, fmt.Errorf("đọc mã đã nhập kho: %w", err)
	}
	if len(ids) == 0 {
		return nil, nil
	}
	return ids, w.recomputeCosts(ctx, tx, ids)
}
