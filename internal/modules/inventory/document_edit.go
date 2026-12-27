package inventory

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strconv"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/inventory/internal/store"
)

// Sửa, xóa phiếu nhập xuất đã ghi sổ (KHO-5). Sổ chỉ ghi thêm: phần chênh của từng mã là bút toán bù cùng doc_type, doc_id
// với phiếu, bước edit_<lần sửa> hay delete; mã nào chênh 0 thì không ghi. Giá vốn của mọi mã trong phiếu cũ và mới dựng
// lại từ sổ, cả với phiếu xuất: tồn trước các lần nhập sau nó đổi theo. Giá vốn đã lưu ở đơn giao xong (BC-1) không đổi.
//
// Thứ tự khóa (ADR-46 nhóm 11): stock_documents → stock_document_lines → stock_document_revisions → variant_costs →
// stock_balances mọi kho.

const (
	stepDelete   = "delete"
	actionEdit   = "edit"
	actionDelete = "delete"
)

// DocumentEdit là nội dung mới của phiếu đã ghi sổ: thay cả đối tác, ghi chú và toàn bộ dòng. Kho, loại phiếu, nhà cung
// cấp giữ nguyên. Dòng có KeepCost giữ giá đang có của mã đó trong phiếu (mã mới thêm: không giá).
type DocumentEdit struct {
	Party, Note string
	Lines       []DocumentLine
	Deny        EditDeny
}

// EditDeny là những việc người sửa không được làm (khóa quyền PQ-2; giá trị rỗng cho làm hết): sửa phiếu của nhà cung cấp,
// đổi phiếu khác thành phiếu của nhà cung cấp (NewSupplier: cũng là thêm phiếu nhà cung cấp), sửa phiếu khác, đổi ghi
// chú, đổi hay thêm dòng, bỏ dòng. HiddenCost: người sửa không xem được giá, nên khi không được đổi dòng thì gửi giá nào
// cũng là đổi dòng (nếu so với giá đang lưu thì dò được giá).
type EditDeny struct {
	Supplier, NewSupplier, Other, Note, Lines, RemoveLines, HiddenCost bool
}

// checkEdit so phần sửa in (dòng đã qua withKeptCosts) với phiếu đang lưu before; kind, hasSupplier của phiếu không đổi
// được. Đổi đối tác giữa nhà cung cấp và khác là sửa cả hai loại phiếu. Chạm việc bị cấm → ErrEditForbidden.
func (e EditDeny) checkEdit(kind string, hasSupplier bool, before, in DocumentEdit) error {
	was, will := IsSupplierDocument(kind, before.Party, hasSupplier), IsSupplierDocument(kind, in.Party, hasSupplier)
	changed, removed := e.lineChanges(before.Lines, in.Lines)
	for _, c := range []struct{ denied, touched bool }{
		{e.Supplier, was || will},
		{e.NewSupplier, !was && will},
		{e.Other, !was || !will},
		{e.Note, in.Note != before.Note},
		{e.Lines, changed},
		{e.RemoveLines, removed},
	} {
		if c.denied && c.touched {
			return ErrEditForbidden
		}
	}
	return nil
}

// lineChanges so dòng theo mã (mỗi mã một dòng): changed khi có mã mới hay đổi số lượng, giá; removed khi bỏ mã.
func (e EditDeny) lineChanges(old, cur []DocumentLine) (changed, removed bool) {
	rest := make(map[uuid.UUID]DocumentLine, len(old))
	for _, l := range old {
		rest[l.VariantID] = l
	}
	for _, l := range cur {
		was, ok := rest[l.VariantID]
		delete(rest, l.VariantID)
		changed = changed || !ok || was.Quantity != l.Quantity || !equalCost(was.UnitCost, l.UnitCost) ||
			(e.HiddenCost && !l.KeepCost)
	}
	return changed, len(rest) > 0
}

func equalCost(a, b *int64) bool {
	return (a == nil) == (b == nil) && (a == nil || *a == *b)
}

// EditPosted sửa phiếu nhập hay xuất đã ghi sổ id đúng version trong tx của bên gọi. Phần làm giảm tồn quá số có thể bán →
// *InsufficientError (Requested là phần phải giảm): bên gọi lùi transaction, không gì được ghi. Lỗi khác: ErrNotFound,
// ErrDocumentNotEditable, ErrVersionConflict, ErrInvalidInput (không dòng nào, dòng sai như ReplaceLines, đối tác lạ, ghi
// chú dài), ErrEditForbidden (in.Deny, so với phiếu vừa khóa).
func (w Writer) EditPosted(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, in DocumentEdit, a Actor) (Document, error) {
	if err := checkHeader(in.Party, in.Note, a); err != nil {
		return Document{}, err
	}
	if len(in.Lines) == 0 {
		return Document{}, fmt.Errorf("%w: phiếu không có dòng", ErrInvalidInput)
	}
	q := store.New(tx)
	d, old, err := lockPosted(ctx, q, id, version, a)
	if err != nil {
		return Document{}, err
	}
	lines := withKeptCosts(in.Lines, old)
	if err := checkLines(d.Kind, lines); err != nil {
		return Document{}, err
	}
	if err := in.Deny.checkEdit(d.Kind, d.HasSupplier, DocumentEdit{Party: d.Party, Note: d.Note, Lines: old},
		DocumentEdit{Party: in.Party, Note: in.Note, Lines: lines}); err != nil {
		return Document{}, err
	}
	if err := q.AllowPostedLines(ctx, id.String()); err != nil {
		return Document{}, fmt.Errorf("mở sửa dòng phiếu: %w", err)
	}
	if err := writeLines(ctx, q, id, lines); err != nil {
		return Document{}, err
	}
	if err := q.AllowPostedLines(ctx, ""); err != nil {
		return Document{}, fmt.Errorf("đóng sửa dòng phiếu: %w", err)
	}
	revision, err := q.UpdatePostedDocument(ctx, store.UpdatePostedDocumentParams{
		Party: in.Party, Note: in.Note, ID: id, Version: version,
	})
	if err != nil {
		return Document{}, fmt.Errorf("sửa phiếu: %w", err) // đã khóa và kiểm: 0 dòng không xảy ra
	}
	if err := logRevision(ctx, q, id, actionEdit, a, snapshotOf(d.Party, d.Note, old), snapshotOf(in.Party, in.Note, lines)); err != nil {
		return Document{}, err
	}
	step := "edit_" + strconv.Itoa(int(revision))
	if err := w.applyDiff(ctx, tx, d, id, step, old, lines, a); err != nil {
		return Document{}, err
	}
	return GetDocument(ctx, tx, id)
}

// DeletePosted xóa phiếu nhập hay xuất đã ghi sổ id đúng version trong tx của bên gọi: bù hết số của phiếu, đánh dấu đã
// xóa, giữ nguyên dòng phiếu. Lỗi như EditPosted.
func (w Writer) DeletePosted(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, a Actor) error {
	q := store.New(tx)
	d, old, err := lockPosted(ctx, q, id, version, a)
	if err != nil {
		return err
	}
	if _, err := q.DeletePostedDocument(ctx, store.DeletePostedDocumentParams{DeletedBy: actorUUID(a), ID: id, Version: version}); err != nil {
		return fmt.Errorf("xóa phiếu: %w", err) // đã khóa và kiểm: 0 dòng không xảy ra
	}
	if err := logRevision(ctx, q, id, actionDelete, a, snapshotOf(d.Party, d.Note, old), nil); err != nil {
		return err
	}
	return w.applyDiff(ctx, tx, d, id, stepDelete, old, nil, a)
}

// lockPosted kiểm người làm, khóa phiếu id, kiểm sửa xóa được và đúng version, trả kèm dòng hiện tại theo variant_id tăng dần.
func lockPosted(ctx context.Context, q *store.Queries, id uuid.UUID, version int64, a Actor,
) (store.LockPostedDocumentRow, []DocumentLine, error) {
	if !a.valid() {
		return store.LockPostedDocumentRow{}, nil, fmt.Errorf("%w: tác nhân %q", ErrInvalidInput, a.Type)
	}
	d, err := q.LockPostedDocument(ctx, id)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return d, nil, ErrNotFound
	case err != nil:
		return d, nil, fmt.Errorf("khóa phiếu: %w", err)
	case d.Status != StatusPosted || d.Deleted || d.Legacy || (d.Kind != KindImport && d.Kind != KindExport):
		return d, nil, ErrDocumentNotEditable
	case d.Version != version:
		return d, nil, ErrVersionConflict
	}
	lines, err := readLines(ctx, q, id)
	return d, lines, err
}

// withKeptCosts trả lines theo variant_id tăng dần, dòng KeepCost mang giá của cùng mã trong old.
func withKeptCosts(lines, old []DocumentLine) []DocumentLine {
	costs := make(map[uuid.UUID]*int64, len(old))
	for _, l := range old {
		costs[l.VariantID] = l.UnitCost
	}
	out := slices.SortedFunc(slices.Values(lines), func(a, b DocumentLine) int { return compareUUID(a.VariantID, b.VariantID) })
	for i := range out {
		if out[i].KeepCost {
			out[i].UnitCost = costs[out[i].VariantID]
		}
	}
	return out
}

// applyDiff ghi bút toán bù để số của phiếu đi từ dòng old sang dòng cur, rồi dựng lại Giá vốn của mọi mã trong hai bộ
// dòng. Phiếu và dòng phiếu đã ở trạng thái mới (ListCostEvents đọc lại chúng).
func (w Writer) applyDiff(ctx context.Context, tx pgx.Tx, d store.LockPostedDocumentRow, id uuid.UUID, step string,
	old, cur []DocumentLine, a Actor,
) error {
	sign := int32(1)
	if d.Kind == KindExport {
		sign = -1
	}
	diff := make(map[uuid.UUID]int32, len(old)+len(cur))
	for _, l := range old {
		diff[l.VariantID] -= sign * l.Quantity
	}
	for _, l := range cur {
		diff[l.VariantID] += sign * l.Quantity
	}
	variants := make([]uuid.UUID, 0, len(diff))
	for v := range diff {
		variants = append(variants, v)
	}
	slices.SortFunc(variants, compareUUID)
	if _, _, err := lockCostsAndStock(ctx, store.New(tx), variants); err != nil {
		return err
	}
	for _, v := range variants {
		delta := diff[v]
		if delta == 0 {
			continue
		}
		cond := condNone
		if delta < 0 {
			cond = condAvailable
		}
		r, ok, err := applyDelta(ctx, tx, v, d.WarehouseID, bucketOnHand, delta, cond, doc{Type: d.Kind, ID: id}, step, a)
		if err != nil {
			return err
		}
		if !ok {
			return insufficient(ctx, tx, ReserveLine{VariantID: v, WarehouseID: d.WarehouseID, Qty: abs(delta)})
		}
		if err := w.changed(ctx, tx, r); err != nil {
			return err
		}
	}
	return w.recomputeCosts(ctx, tx, variants)
}

// documentSnapshot là phiếu trước hay sau một lần sửa, lưu ở inventory.stock_document_revisions.
type documentSnapshot struct {
	Party string         `json:"party"`
	Note  string         `json:"note"`
	Lines []snapshotLine `json:"lines"`
}

type snapshotLine struct {
	VariantID uuid.UUID `json:"variantId"`
	Quantity  int32     `json:"quantity"`
	UnitCost  *int64    `json:"unitCost"`
}

func snapshotOf(party, note string, lines []DocumentLine) *documentSnapshot {
	s := &documentSnapshot{Party: party, Note: note, Lines: make([]snapshotLine, 0, len(lines))}
	for _, l := range lines {
		s.Lines = append(s.Lines, snapshotLine{VariantID: l.VariantID, Quantity: l.Quantity, UnitCost: l.UnitCost})
	}
	return s
}

// logRevision ghi một dòng nhật ký sửa phiếu ở lần sửa hiện tại của phiếu id; after nil khi xóa.
func logRevision(ctx context.Context, q *store.Queries, id uuid.UUID, action string, a Actor, before, after *documentSnapshot) error {
	p := store.InsertDocumentRevisionParams{Action: action, ActorID: actorUUID(a), DocumentID: id}
	var err error
	if p.Before, err = json.Marshal(before); err != nil {
		return fmt.Errorf("mã hóa phiếu trước khi sửa: %w", err)
	}
	if after != nil {
		if p.After, err = json.Marshal(after); err != nil {
			return fmt.Errorf("mã hóa phiếu sau khi sửa: %w", err)
		}
	}
	if err := q.InsertDocumentRevision(ctx, p); err != nil {
		return fmt.Errorf("ghi nhật ký sửa phiếu: %w", err)
	}
	return nil
}
