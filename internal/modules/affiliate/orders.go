package affiliate

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/affiliate/internal/calc"
	"elimaz.com.vn/crm/internal/modules/affiliate/internal/store"
	"elimaz.com.vn/crm/internal/platform/xlsx"
)

// Ghi nhận đơn và vòng đời hoa hồng. Mọi sự kiện order.* đi qua một đường: khóa tư vấn theo đơn → đọc đơn qua view →
// ghi nhận nếu chưa có → xét (judge.go) → đưa từng dòng hoa hồng về đúng trạng thái đơn hiện tại (calc.Advance). Sự kiện
// tới lặp, trễ hay dồn cục cho cùng kết quả.

// Cách đơn được gắn CTV.
const (
	SourceLink       = "link"
	SourceCode       = "code"
	SourceProxyOrder = "proxy_order"
	SourceExchange   = "exchange"
	SourceStaff      = "staff"
)

// Trạng thái xét duyệt của một ghi nhận.
const (
	ReviewOK       = "ok"
	ReviewHeld     = "held"
	ReviewRejected = "rejected"
)

type (
	// Attribution là ghi nhận đơn cho một CTV.
	Attribution = store.AffiliateAffiliateAttribution
	// Commission là hoa hồng của một dòng đơn.
	Commission = store.AffiliateCommission
	// AttributionRow là một dòng danh sách ghi nhận.
	AttributionRow = store.ListAttributionsRow
	// CommissionRow là một dòng danh sách hoa hồng.
	CommissionRow = store.ListCommissionsRow
	// PortalOrder là một đơn trên trang CTV.
	PortalOrder = store.PortalOrdersRow
)

// referral là hợp đồng referral_ref bản 1 website gửi kèm đơn (object chuỗi → chuỗi).
type referral struct {
	LinkCode, ClickID, TypedCode, PlacedBy string
}

func parseReferral(raw []byte) referral {
	var m map[string]string
	if json.Unmarshal(raw, &m) != nil {
		return referral{}
	}
	return referral{
		LinkCode: strings.ToUpper(strings.TrimSpace(m["linkCode"])), ClickID: m["clickId"],
		TypedCode: strings.ToUpper(strings.TrimSpace(m["typedCode"])), PlacedBy: m["placedByWebAccount"],
	}
}

// OnOrderEvent xử lý một sự kiện của đơn orderID. Đơn không có, không ghi nhận được → không
// làm gì. Không bao giờ chạm bảng của module khác.
func (w Writer) OnOrderEvent(ctx context.Context, tx pgx.Tx, tenant, orderID uuid.UUID, now time.Time) error {
	q := store.New(tx)
	fam, err := lockOrders(ctx, q, orderID)
	if err != nil {
		return err
	}
	o, err := q.GetOrder(ctx, orderID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("đọc đơn: %w", err)
	}
	_, err = q.GetAttributionByOrder(ctx, orderID)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		if ok, err := w.attribute(ctx, tx, fam, o, now); err != nil || !ok {
			return err
		}
	case err != nil:
		return fmt.Errorf("đọc ghi nhận: %w", err)
	default:
		if _, err := lockAffiliates(ctx, q, fam); err != nil {
			return err
		}
	}
	return w.settle(ctx, tx, tenant, fam, orderID, false, now)
}

// attribute quyết định đơn o có gắn cho CTV nào không (QĐ4, QĐ8, QĐ23, QĐ35, QĐ36). Trả false khi không ghi
// nhận. Ghi nhận mới để tạm "ok": bên gọi xét ngay (settle) trong cùng transaction, sau khi CTV đã khóa ở đây.
func (w Writer) attribute(ctx context.Context, tx pgx.Tx, fam family, o store.GetOrderRow, now time.Time) (bool, error) {
	q := store.New(tx)
	s, _, err := LoadSettings(ctx, tx)
	if err != nil {
		return false, err
	}
	// Đơn đổi hàng thừa hưởng ghi nhận của đơn gốc, bất kể kênh và chương trình.
	if o.OrderType == "exchange" {
		orig, err := q.OriginalOfExchange(ctx, o.ID)
		if errors.Is(err, pgx.ErrNoRows) || (err == nil && orig.AffiliateAffiliateAttribution.ReviewStatus == ReviewRejected) {
			return false, nil
		}
		if err != nil {
			return false, fmt.Errorf("đọc đơn gốc của đơn đổi: %w", err)
		}
		a := orig.AffiliateAffiliateAttribution
		ev, _ := json.Marshal(map[string]string{"fromOrderId": a.OrderID.String()})
		return true, insertLocked(ctx, q, fam, store.InsertAttributionParams{
			SellerID: o.SellerID, OrderID: o.ID, AffiliateID: a.AffiliateID, SourceType: SourceExchange, Evidence: ev,
			Model: a.Model, WindowDays: a.WindowDays, ReviewStatus: ReviewOK, AttributedAt: o.CreatedAt, RuleAt: a.RuleAt, Now: now,
		})
	}
	if s.Mode == ModeOff || o.Channel != "web" || len(o.ReferralRef) == 0 {
		return false, nil
	}
	ref := parseReferral(o.ReferralRef)
	typed, code, err := w.candidates(ctx, q, ref, o.CreatedAt, s.WindowDays)
	if err != nil {
		return false, err
	}
	f, source := code.f, SourceLink
	if typed.ok && (s.CodeBeatsLink || !code.ok) {
		f, source = typed.f, SourceCode
	} else if !code.ok {
		return false, nil
	}
	ev := map[string]string{"linkCode": ref.LinkCode, "typedCode": ref.TypedCode, "clickId": ref.ClickID}
	var clickID *uuid.UUID
	if source == SourceLink {
		clickID = &code.click
	}
	if ref.PlacedBy != "" && f.WebAccountID.Valid && ref.PlacedBy == f.WebAccountID.String {
		source, ev["proxy"] = SourceProxyOrder, "true"
	}
	evb, _ := json.Marshal(ev)
	return true, insertLocked(ctx, q, fam, store.InsertAttributionParams{
		SellerID: o.SellerID, OrderID: o.ID, AffiliateID: f.ID, SourceType: source, ClickID: clickID, Evidence: evb,
		Model: s.Model, WindowDays: int32(s.WindowDays), ReviewStatus: ReviewOK, //nolint:gosec // G115: ≤ 30
		AttributedAt: o.CreatedAt, RuleAt: o.CreatedAt, Now: now,
	})
}

type candidate struct {
	f     Affiliate
	click uuid.UUID
	ok    bool
}

// candidates: mã khách tự nhập (CTV đang giữ mã) và link (lượt bấm có thật trong CRM, không phải bot, đúng mã, mã còn hiệu
// lực lúc bấm, trong cửa sổ). Cả hai đều đòi CTV không bị tạm dừng lúc khách đặt đơn (at), không phải lúc xử lý sự kiện.
func (Writer) candidates(ctx context.Context, q *store.Queries, ref referral, at time.Time, window int) (typed, link candidate, err error) {
	if ref.TypedCode != "" {
		f, err := q.ByCode(ctx, ref.TypedCode)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return typed, link, fmt.Errorf("tra mã nhập: %w", err)
		}
		if err == nil {
			if typed.ok, err = earnsAt(ctx, q, f.ID, at); err != nil {
				return typed, link, err
			}
			typed.f = f
		}
	}
	id, perr := uuid.Parse(ref.ClickID)
	if perr != nil || ref.LinkCode == "" {
		return typed, link, nil
	}
	c, err := q.GetClick(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return typed, link, nil
	}
	if err != nil {
		return typed, link, fmt.Errorf("đọc lượt bấm: %w", err)
	}
	if c.UaClass == UABot || c.CodeUsed != ref.LinkCode || c.ClickedAt.After(at) || c.ClickedAt.Before(at.AddDate(0, 0, -window)) {
		return typed, link, nil
	}
	ok, err := q.CodeActiveAt(ctx, store.CodeActiveAtParams{Code: c.CodeUsed, AffiliateID: c.AffiliateID, At: c.ClickedAt})
	if err != nil {
		return typed, link, fmt.Errorf("kiểm mã lúc bấm: %w", err)
	}
	if !ok {
		return typed, link, nil
	}
	if ok, err = earnsAt(ctx, q, c.AffiliateID, at); err != nil || !ok {
		return typed, link, err
	}
	f, err := q.GetAffiliate(ctx, c.AffiliateID)
	if err != nil {
		return typed, link, fmt.Errorf("đọc CTV của lượt bấm: %w", err)
	}
	return typed, candidate{f: f, click: c.ID, ok: true}, nil
}

// earnsAt báo CTV id có nhận được đơn khách đặt lúc at không.
func earnsAt(ctx context.Context, q *store.Queries, id uuid.UUID, at time.Time) (bool, error) {
	ok, err := q.EarnsAt(ctx, store.EarnsAtParams{ID: id, At: at})
	if err != nil {
		return false, fmt.Errorf("kiểm CTV lúc đặt đơn: %w", err)
	}
	return ok, nil
}

// insertLocked khóa CTV của p và của fam rồi ghi nhận đơn: hai đơn cùng CTV tới cùng lúc thì đơn sau thấy đơn trước khi xét.
func insertLocked(ctx context.Context, q *store.Queries, fam family, p store.InsertAttributionParams) error {
	if _, err := lockAffiliates(ctx, q, fam, p.AffiliateID); err != nil {
		return err
	}
	_, err := insertAttribution(ctx, q, p)
	return err
}

func insertAttribution(ctx context.Context, q *store.Queries, p store.InsertAttributionParams) (Attribution, error) {
	a, err := q.InsertAttribution(ctx, p)
	if err != nil {
		return Attribution{}, fmt.Errorf("ghi nhận đơn: %w", err)
	}
	return a, nil
}

// orderWant đọc từ đơn: giao chưa, bao giờ, số chiếc đã trả theo dòng.
type orderWant struct {
	deliveredAt *time.Time
	closeAll    string
	items       map[uuid.UUID]store.OrderItemsRow
	returned    map[uuid.UUID]int
}

func readOrder(ctx context.Context, q *store.Queries, o store.GetOrderRow) (orderWant, error) {
	w := orderWant{items: map[uuid.UUID]store.OrderItemsRow{}, returned: map[uuid.UUID]int{}}
	items, err := q.OrderItems(ctx, o.ID)
	if err != nil {
		return w, fmt.Errorf("đọc dòng đơn: %w", err)
	}
	for _, it := range items {
		w.items[it.ID] = it
	}
	at, err := q.OrderDeliveredAt(ctx, o.ID)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
	case err != nil:
		return w, fmt.Errorf("đọc lúc giao: %w", err)
	}
	delivered := err == nil
	switch o.Status {
	case "cancelled":
		w.closeAll = calc.CancelOrder
	case "returned":
		// Chỉ phiếu hoàn của hãng đưa đơn tới đây (khách trả hết thì đơn vẫn delivered). Lịch sử có thể còn lần "đã giao" hãng
		// đã đảo: vẫn là khách không nhận hàng.
		w.closeAll = calc.CancelReturned
	case "delivered":
	default:
		delivered = false // confirmed sau khi hãng đảo "đã giao"
	}
	if delivered && w.closeAll == "" {
		w.deliveredAt = &at
		rows, err := q.ReturnedQuantities(ctx, o.ID)
		if err != nil {
			return w, fmt.Errorf("đọc số đã trả: %w", err)
		}
		for _, r := range rows {
			w.returned[r.OrderItemID] = int(r.Qty)
		}
	}
	return w, nil
}

// syncOrder đưa mọi hoa hồng của đơn về đúng trạng thái đơn và ghi nhận hiện tại; thêm hoa hồng cho dòng mới. Bên
// gọi đã khóa mọi CTV của đơn (lockAffiliates).
func (w Writer) syncOrder(ctx context.Context, tx pgx.Tx, tenant uuid.UUID, o store.GetOrderRow, att Attribution, now time.Time) error { //nolint:gocognit,funlen // một luật nghiệp vụ đọc liền từ trên xuống; tách hàm chỉ thêm tham số
	q := store.New(tx)
	s, _, err := LoadSettings(ctx, tx)
	if err != nil {
		return err
	}
	want, err := readOrder(ctx, q, o)
	if err != nil {
		return err
	}
	cs, err := q.LockOrderCommissions(ctx, o.ID)
	if err != nil {
		return fmt.Errorf("khóa hoa hồng của đơn: %w", err)
	}
	sys := Actor{TenantID: tenant}
	covered := map[uuid.UUID]bool{}
	for _, c := range cs {
		it, has := want.items[c.OrderItemID]
		wt := calc.Want{WaitDays: s.ApproveWaitDays}
		switch {
		case want.closeAll != "":
			wt.Close = want.closeAll
		case att.ReviewStatus == ReviewRejected:
			wt.Close = calc.CancelRejected
		case c.AffiliateID != att.AffiliateID:
			wt.Close = calc.CancelChanged
		case !has:
			wt.Close = calc.CancelLineRemoved
		default:
			covered[c.OrderItemID] = true
			wt.Quantity, wt.Net, wt.DeliveredAt, wt.Returned = int(it.Quantity), it.NetAmount, want.deliveredAt, want.returned[c.OrderItemID]
		}
		if err := applyCommission(ctx, tx, c, wt, sys, now); err != nil {
			return err
		}
	}
	if want.closeAll != "" || att.ReviewStatus == ReviewRejected {
		return w.signal(ctx, tx, tenant)
	}
	// Dòng chưa có hoa hồng của CTV hiện tại (đơn mới, dòng thêm khi sửa, CTV vừa đổi).
	var rules []calc.Rule
	f, err := q.GetAffiliate(ctx, att.AffiliateID)
	if err != nil {
		return fmt.Errorf("đọc CTV: %w", err)
	}
	for _, it := range want.items {
		if covered[it.ID] {
			continue
		}
		if rules == nil {
			if rules, err = rulesAt(ctx, q, att.RuleAt); err != nil {
				return err
			}
		}
		vp, err := q.VariantProducts(ctx, []uuid.UUID{it.VariantID})
		if err != nil {
			return fmt.Errorf("đọc sản phẩm của biến thể: %w", err)
		}
		p := store.InsertCommissionParams{
			SellerID: o.SellerID, OrderID: o.ID, OrderItemID: it.ID, AffiliateID: f.ID, AttributionID: att.ID,
			Quantity: it.Quantity, EligibleAmount: it.NetAmount, Now: now,
		}
		if len(vp) == 1 {
			if r, ok := calc.PickRule(rules, calc.Target{AffiliateID: f.ID, ProductID: vp[0].ProductID, CategoryID: vp[0].CategoryID, Tier: f.Tier, At: att.RuleAt}); ok {
				amount, err := calc.Commission(it.NetAmount, r.RateBP)
				if err != nil {
					return fmt.Errorf("tính hoa hồng: %w", err)
				}
				p.RuleID, p.RateBp.Int32, p.RateBp.Valid, p.Amount.Int64, p.Amount.Valid = &r.ID, int32(r.RateBP), true, amount, true //nolint:gosec // G115: ≤ 3000
			}
		}
		c, err := q.InsertCommission(ctx, p)
		if violates(err, "commissions_item_key") {
			continue
		}
		if err != nil {
			return fmt.Errorf("ghi hoa hồng: %w", err)
		}
		wt := calc.Want{Quantity: int(it.Quantity), Net: it.NetAmount, DeliveredAt: want.deliveredAt, Returned: want.returned[it.ID], WaitDays: s.ApproveWaitDays}
		if err := applyCommission(ctx, tx, c, wt, sys, now); err != nil {
			return err
		}
	}
	return w.signal(ctx, tx, tenant)
}

func stateOf(c Commission) calc.State {
	s := calc.State{
		Quantity: int(c.Quantity), Returned: int(c.ReturnedQty), Seq: int(c.AccrualSeq), Eligible: c.EligibleAmount,
		Reversed: c.ReversedAmount, Status: c.Status, CancelReason: c.CancelReason, DeliveredAt: c.DeliveredAt,
		ApproveAfter: c.ApproveAfter, ApprovedAt: c.ApprovedAt, PaidAt: c.PaidAt,
	}
	if c.RateBp.Valid {
		r := int(c.RateBp.Int32)
		s.RateBP = &r
	}
	if c.Amount.Valid {
		a := c.Amount.Int64
		s.Amount = &a
	}
	return s
}

// applyCommission đưa c tới điều wt nói, ghi bút toán và lưu trạng thái mới (có điều kiện trên trạng thái cũ).
func applyCommission(ctx context.Context, tx pgx.Tx, c Commission, wt calc.Want, a Actor, now time.Time) error {
	before := stateOf(c)
	after, ps, err := calc.Advance(before, wt)
	if err != nil {
		return fmt.Errorf("tính lại hoa hồng %s: %w", c.ID, err)
	}
	return saveState(ctx, tx, c, before, after, ps, a, now)
}

func saveState(ctx context.Context, tx pgx.Tx, c Commission, before, after calc.State, ps []calc.Posting, a Actor, now time.Time) error {
	if err := postCommission(ctx, tx, c, ps, a, now); err != nil {
		return err
	}
	if before == after {
		return nil
	}
	p := store.SaveCommissionParams{
		Quantity: int32(after.Quantity), EligibleAmount: after.Eligible, ReversedAmount: after.Reversed, //nolint:gosec // G115: ≤ 10000
		ReturnedQty: int32(after.Returned), AccrualSeq: int32(after.Seq), Status: after.Status, //nolint:gosec // G115: nhỏ
		CancelReason: after.CancelReason, DeliveredAt: after.DeliveredAt, ApproveAfter: after.ApproveAfter,
		ApprovedAt: after.ApprovedAt, PaidAt: after.PaidAt, Now: now, ID: c.ID, OldStatus: before.Status, OldReversed: before.Reversed,
	}
	if after.Amount != nil {
		p.Amount.Int64, p.Amount.Valid = *after.Amount, true
	}
	n, err := store.New(tx).SaveCommission(ctx, p)
	if err != nil {
		return fmt.Errorf("lưu hoa hồng: %w", err)
	}
	if n == 0 {
		return fmt.Errorf("hoa hồng %s đã đổi dưới tay: %w", c.ID, ErrVersionConflict)
	}
	return nil
}

// approvePage là số hoa hồng đến hạn đọc mỗi lần, cũng là mức thôi mở đơn mới của một CTV trong một lượt duyệt.
const approvePage = 500

// Trần số đơn xét trong một lượt duyệt, riêng cho đơn đang tính và đơn đang giữ để đơn giữ không chiếm chỗ đơn sạch. Phần
// còn lại để lượt sau (DueOrders đưa đơn lâu chưa xét lên trước).
const (
	dueCountedOrders = 300
	dueHeldOrders    = 100
)

// ApproveDue duyệt mọi hoa hồng chờ duyệt đã qua hạn của tenant lúc now: ghi nhận không bị giữ, đơn đang Thành công, không
// phiếu trả mở, không đề nghị đổi CTV đang chờ, tiền COD đã về (nếu bật). Xét lại mọi đơn sắp duyệt trước (khóa đơn rồi mới khóa CTV, như sự kiện đơn) và
// chỉ duyệt đơn vừa xét: đơn vừa sửa mà sự kiện chưa chạy vẫn không lọt. Đơn chưa đạt
// thì bỏ qua, không đổi gì, lượt sau xét lại. Trả số đã duyệt và bỏ qua. Chương trình đóng vẫn duyệt (khoản đã hứa).
func (w Writer) ApproveDue(ctx context.Context, tx pgx.Tx, tenant uuid.UUID, now time.Time) (map[string]int, error) {
	s, _, err := LoadSettings(ctx, tx)
	if err != nil {
		return nil, err
	}
	q := store.New(tx)
	out := map[string]int{"approved": 0, "skipped": 0}
	due, err := q.DueOrders(ctx, store.DueOrdersParams{Counted: true, Now: now, Lim: dueCountedOrders})
	if err != nil {
		return nil, fmt.Errorf("tìm đơn có hoa hồng đến hạn: %w", err)
	}
	held, err := q.DueOrders(ctx, store.DueOrdersParams{Counted: false, Now: now, Lim: dueHeldOrders})
	if err != nil {
		return nil, fmt.Errorf("tìm đơn đang giữ có hoa hồng đến hạn: %w", err)
	}
	if due = append(due, held...); len(due) == 0 {
		return out, nil
	}
	fam, err := lockOrders(ctx, q, due...)
	if err != nil {
		return nil, err
	}
	ids, err := lockAffiliates(ctx, q, fam)
	if err != nil {
		return nil, err
	}
	if err := q.MarkJudged(ctx, store.MarkJudgedParams{Now: now, OrderIds: due}); err != nil {
		return nil, fmt.Errorf("ghi lượt xét: %w", err)
	}
	if err := w.settle(ctx, tx, tenant, fam, uuid.Nil, false, now); err != nil {
		return nil, err
	}
	for _, id := range ids {
		approved, skipped, err := approveAffiliate(ctx, tx, s, id, due, Actor{TenantID: tenant}, now)
		if err != nil {
			return nil, err
		}
		out["approved"] += approved
		out["skipped"] += skipped
	}
	if out["approved"] > 0 {
		return out, w.signal(ctx, tx, tenant)
	}
	return out, nil
}

// approveAffiliate duyệt hoa hồng đến hạn ở các đơn orders của CTV id (đã khóa), đi hết các trang: cả trang chưa đạt
// cũng không chặn khoản đứng sau. Duyệt đủ approvePage thì không mở đơn mới, phần đó để lượt sau; đơn đã bắt đầu vẫn duyệt
// trọn, vì đơn duyệt nửa chừng thì máy thôi xét lại.
func approveAffiliate(ctx context.Context, tx pgx.Tx, s Settings, id uuid.UUID, orders []uuid.UUID, a Actor, now time.Time,
) (approved, skipped int, err error) {
	q := store.New(tx)
	okByOrder := map[uuid.UUID]bool{}
	page := store.LockDueCommissionsParams{AffiliateID: id, Now: now, OrderIds: orders, Lim: approvePage}
	for {
		cs, err := q.LockDueCommissions(ctx, page)
		if err != nil {
			return 0, 0, fmt.Errorf("khóa hoa hồng đến hạn: %w", err)
		}
		for _, c := range cs {
			page.After = c.ID
			if _, started := okByOrder[c.OrderID]; !started && approved >= approvePage {
				continue
			}
			ok, err := approveCommission(ctx, tx, s, c, okByOrder, a, now)
			if err != nil {
				return 0, 0, err
			}
			if ok {
				approved++
			} else {
				skipped++
			}
		}
		if len(cs) < approvePage {
			return approved, skipped, nil
		}
	}
}

// approveCommission duyệt hoa hồng c đã khóa nếu đơn của nó đạt điều kiện; okByOrder nhớ kết quả của đơn đã xét.
func approveCommission(ctx context.Context, tx pgx.Tx, s Settings, c Commission, okByOrder map[uuid.UUID]bool, a Actor,
	now time.Time,
) (bool, error) {
	ok, seen := okByOrder[c.OrderID]
	if !seen {
		r, err := store.New(tx).OrderApprovable(ctx, c.OrderID)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) { // không có đơn: không đủ điều kiện
			return false, fmt.Errorf("kiểm điều kiện duyệt: %w", err)
		}
		ok = r.ReviewOk && r.Delivered && !r.ReturnOpen && !r.RequestOpen && (!s.RequireCODSettled || r.CodSettled)
		okByOrder[c.OrderID] = ok
	}
	if !ok {
		return false, nil
	}
	before := stateOf(c)
	after, ps := before.Approve(now)
	return true, saveState(ctx, tx, c, before, after, ps, a, now)
}

// ReviewAttribution xử lý ghi nhận đang tạm giữ: release → tính; reject → không tính (hoa hồng đã vào sổ bị đảo, đã chi
// thì thu hồi). Lý do giữ nguyên văn ở review_note, chỉ cho nhân viên xem. Cho tính thì lưu dữ kiện đã xem, sau đó máy chỉ
// xét lại khi người nhận đổi hay tổng tiền lớn hơn. Đơn đổi bị giữ chỉ vì đơn gốc thì xử lý ở đơn gốc (ErrInvalidTransition).
// Cho tính khi số đã khác lần xét gần nhất → ErrVersionConflict, xem RefreshReview.
func (w Writer) ReviewAttribution(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, release bool, reason string, a Actor,
	now time.Time,
) (Attribution, error) {
	atLeast := 3
	if release {
		atLeast = 0
	}
	note, err := reviewNote(reason, atLeast)
	if err != nil {
		return Attribution{}, err
	}
	q := store.New(tx)
	att, err := q.GetAttribution(ctx, id)
	if err := found(err, ErrNotFound, "đọc ghi nhận"); err != nil {
		return Attribution{}, err
	}
	if att.ReviewStatus != ReviewHeld || att.FromOriginal {
		return Attribution{}, ErrInvalidTransition
	}
	fam, err := lockOrders(ctx, q, att.OrderID)
	if err != nil {
		return Attribution{}, err
	}
	if _, err := lockAffiliates(ctx, q, fam); err != nil {
		return Attribution{}, err
	}
	p := store.UpdateAttributionParams{
		AffiliateID: att.AffiliateID, SourceType: att.SourceType, ReviewStatus: ReviewRejected, ReviewReason: reasonManual,
		ReviewNote: note, ID: att.ID, Version: version,
	}
	if release {
		f, err := Get(ctx, tx, att.AffiliateID)
		if err != nil {
			return Attribution{}, err
		}
		if f.ErasedAt != nil { // CTV đã xóa: chỉ còn từ chối được
			return Attribution{}, ErrInvalidTransition
		}
		j, err := releasable(ctx, tx, fam, att)
		if err != nil {
			return Attribution{}, err
		}
		p.ReviewStatus, p.ReviewReason, p.JudgedKey = ReviewOK, "", j.key
		p.JudgedAmount.Int64, p.JudgedAmount.Valid = j.total, true
	}
	return w.changeAttribution(ctx, tx, fam, att.OrderID, p, a, now)
}

// SetOrderAttribution gắn, đổi hay bỏ (affiliateID nil) CTV của đơn orderID ngay. Chỉ Chủ shop gắn, đổi ngay được, qua cùng
// đường với đề nghị (CreateRequest); người khác → ErrApprovalRequired. Bỏ CTV không cộng tiền cho ai nên không cần người thứ
// hai. Đơn đã giao, hủy hay hoàn thì ghi nhận đã khóa: cần override (quyền affiliate.attribution.override).
func (w Writer) SetOrderAttribution(ctx context.Context, tx pgx.Tx, orderID uuid.UUID, affiliateID *uuid.UUID, version int64,
	reason string, override bool, a Actor, now time.Time,
) (Attribution, error) {
	note, err := reviewNote(reason, requestReasonMin)
	if err != nil {
		return Attribution{}, err
	}
	if affiliateID != nil {
		if !a.Owner {
			return Attribution{}, ErrApprovalRequired
		}
		if _, err := w.CreateRequest(ctx, tx, RequestInput{
			Kind: RequestAttribution, AffiliateID: *affiliateID, OrderID: &orderID, AttributionVersion: version, Reason: note, Override: override,
		}, a, now); err != nil {
			return Attribution{}, err
		}
		return AttributionByOrder(ctx, tx, orderID)
	}
	q := store.New(tx)
	fam, err := lockOrders(ctx, q, orderID)
	if err != nil {
		return Attribution{}, err
	}
	if _, err := changeableOrder(ctx, q, orderID, override); err != nil {
		return Attribution{}, err
	}
	if _, err := lockAffiliates(ctx, q, fam); err != nil {
		return Attribution{}, err
	}
	att, err := q.GetAttributionByOrder(ctx, orderID)
	if err := found(err, ErrNotFound, "đọc ghi nhận"); err != nil {
		return Attribution{}, err
	}
	return w.changeAttribution(ctx, tx, fam, orderID, store.UpdateAttributionParams{
		AffiliateID: att.AffiliateID, SourceType: att.SourceType, ReviewStatus: ReviewRejected, ReviewReason: reasonManual,
		ReviewNote: note, ID: att.ID, Version: version,
	}, a, now)
}

// changeableOrder đọc đơn orderID mà nhân viên đổi được ghi nhận: đơn web hay đơn đổi; đã giao, hủy, hoàn thì cần override.
func changeableOrder(ctx context.Context, q *store.Queries, orderID uuid.UUID, override bool) (store.GetOrderRow, error) {
	o, err := q.GetOrder(ctx, orderID)
	if err := found(err, ErrNotFound, "đọc đơn"); err != nil {
		return o, err
	}
	if o.Channel != "web" && o.OrderType != "exchange" {
		return o, ErrInvalidTransition
	}
	if slices.Contains([]string{"delivered", "cancelled", "returned"}, o.Status) && !override {
		return o, ErrAttributionLocked
	}
	return o, nil
}

// assignable báo CTV id nhận được đơn nhân viên gắn: có thật và đang hoạt động.
func assignable(ctx context.Context, q *store.Queries, id uuid.UUID) error {
	f, err := q.GetAffiliate(ctx, id)
	if err := found(err, ErrNotFound, "đọc CTV"); err != nil {
		return err
	}
	if f.Status != StatusActive {
		return ErrInvalidTransition
	}
	return nil
}

// changeAttribution lưu quyết định p của người a cho đơn orderID, đưa hoa hồng của đơn theo, rồi xét lại các đơn đổi của nó.
// Bên gọi đã lockOrders, lockAffiliates.
func (w Writer) changeAttribution(ctx context.Context, tx pgx.Tx, fam family, orderID uuid.UUID, p store.UpdateAttributionParams,
	a Actor, now time.Time,
) (Attribution, error) {
	p.ReviewedBy, p.ReviewedAt, p.Now = staffID(a), &now, now
	out, err := store.New(tx).UpdateAttribution(ctx, p)
	if err := found(err, ErrVersionConflict, "sửa ghi nhận"); err != nil {
		return Attribution{}, err
	}
	return out, w.settle(ctx, tx, a.TenantID, fam, orderID, true, now)
}

// reviewNoteMax là độ dài tối đa (ký tự) của lý do nhân viên nhập, khớp openapi.yaml và CHECK của cột review_note.
const reviewNoteMax = 500

// reviewNote bỏ khoảng trắng hai đầu của lý do nhân viên nhập; ngắn hơn atLeast hay dài quá reviewNoteMax → lỗi ô reason.
func reviewNote(reason string, atLeast int) (string, error) {
	reason = strings.TrimSpace(reason)
	if n := utf8.RuneCountInString(reason); n < atLeast || n > reviewNoteMax {
		return "", invalid("reason")
	}
	return reason, nil
}

// AttributionByID đọc một ghi nhận.
func AttributionByID(ctx context.Context, tx pgx.Tx, id uuid.UUID) (Attribution, error) {
	a, err := store.New(tx).GetAttribution(ctx, id)
	return a, found(err, ErrNotFound, "đọc ghi nhận")
}

// AttributionByOrder đọc ghi nhận của đơn.
func AttributionByOrder(ctx context.Context, tx pgx.Tx, orderID uuid.UUID) (Attribution, error) {
	a, err := store.New(tx).GetAttributionByOrder(ctx, orderID)
	return a, found(err, ErrNotFound, "đọc ghi nhận")
}

// ListAttributions trả ghi nhận theo trạng thái xét duyệt, CTV, đơn.
func ListAttributions(ctx context.Context, tx pgx.Tx, review string, affiliateID, orderID, before *uuid.UUID, limit int) ([]AttributionRow, error) {
	rows, err := store.New(tx).ListAttributions(ctx, store.ListAttributionsParams{
		ReviewStatus: text(review), AffiliateID: affiliateID, OrderID: orderID, Before: before, Lim: int32(limit), //nolint:gosec // G115: ≤ 201
	})
	if err != nil {
		return nil, fmt.Errorf("danh sách ghi nhận: %w", err)
	}
	return rows, nil
}

// CommissionFilter là bộ lọc danh sách hoa hồng.
type CommissionFilter struct {
	Status, Search                   string // Search: mã CTV hoặc mã đơn
	MissingRule                      bool
	AffiliateID, OrderID, ID, Before *uuid.UUID
	Limit                            int
}

// ListCommissions trả hoa hồng theo bộ lọc, mới nhất trước.
func ListCommissions(ctx context.Context, tx pgx.Tx, f CommissionFilter) ([]CommissionRow, error) {
	rows, err := store.New(tx).ListCommissions(ctx, store.ListCommissionsParams{
		Status: text(f.Status), MissingRule: f.MissingRule, AffiliateID: f.AffiliateID, OrderID: f.OrderID, ID: f.ID,
		Search: likeText(f.Search), Before: f.Before, Lim: int32(f.Limit), //nolint:gosec // G115: ≤ 201
	})
	if err != nil {
		return nil, fmt.Errorf("danh sách hoa hồng: %w", err)
	}
	return rows, nil
}

// CountCommissions đếm mọi dòng của bộ lọc f, không kể con trỏ trang.
func CountCommissions(ctx context.Context, tx pgx.Tx, f CommissionFilter) (int, error) {
	n, err := store.New(tx).CountCommissions(ctx, store.CountCommissionsParams{
		Status: text(f.Status), MissingRule: f.MissingRule, AffiliateID: f.AffiliateID, OrderID: f.OrderID,
		Search: likeText(f.Search),
	})
	if err != nil {
		return 0, fmt.Errorf("đếm hoa hồng: %w", err)
	}
	return int(n), nil
}

// PortalOrders trả đơn của CTV cho trang CTV (không dữ liệu khách).
func PortalOrders(ctx context.Context, tx pgx.Tx, affiliateID uuid.UUID, before *uuid.UUID, limit int) ([]PortalOrder, error) {
	rows, err := store.New(tx).PortalOrders(ctx, store.PortalOrdersParams{AffiliateID: affiliateID, Before: before, Lim: int32(limit)}) //nolint:gosec // G115: ≤ 201
	if err != nil {
		return nil, fmt.Errorf("đơn của CTV: %w", err)
	}
	return rows, nil
}

// LedgerSummary là ô số đầu màn Sổ hoa hồng.
type LedgerSummary = store.CommissionSummaryRow

// CommissionSummaryAt trả tiền, số món ở từng giai đoạn và đã trả trong tháng chứa now (giờ Việt Nam).
func CommissionSummaryAt(ctx context.Context, tx pgx.Tx, now time.Time) (LedgerSummary, error) {
	out, err := store.New(tx).CommissionSummary(ctx, monthStart(now, 0))
	if err != nil {
		return LedgerSummary{}, fmt.Errorf("tóm tắt sổ hoa hồng: %w", err)
	}
	return out, nil
}

// exportMaxRows là trần số dòng của tệp Excel sổ hoa hồng.
const exportMaxRows = 20000

// commissionStageLabel là chữ trạng thái hoa hồng, phải khớp COMMISSION_TEXT của màn Sổ hoa hồng (docs/plan/ctv.md, Bảng trạng thái).
var commissionStageLabel = map[string]string{ //nolint:gochecknoglobals // bảng chữ cố định
	"estimated": "Dự kiến", "pending": "Chờ duyệt", "approved": "Được duyệt", "paid": "Đã trả", "cancelled": "Đã hủy",
}

// ExportCommissions dựng tệp Excel sổ hoa hồng theo bộ lọc (mới nhất trước, tối đa exportMaxRows dòng). Không có dữ
// liệu khách: mã đơn, mã CTV, món, tiền.
func ExportCommissions(ctx context.Context, tx pgx.Tx, f CommissionFilter, now time.Time) ([]byte, string, error) {
	f.Limit = exportMaxRows
	rows, err := ListCommissions(ctx, tx, f)
	if err != nil {
		return nil, "", err
	}
	sh := xlsx.Sheet{Name: "Sổ hoa hồng", Header: []string{
		"Ngày đặt", "Mã đơn", "Mã CTV", "Tên CTV", "SKU", "Món", "SL", "Tiền tính", "Tỷ lệ %", "Hoa hồng", "Đã trừ", "Giai đoạn", "Ngày trả",
	}}
	for _, r := range rows {
		c := r.AffiliateCommission
		var rate any = ""
		if c.RateBp.Valid {
			rate = float64(c.RateBp.Int32) / 100
		}
		paid := ""
		if c.PaidAt != nil {
			paid = c.PaidAt.In(vnZone).Format("02/01/2006")
		}
		sh.Rows = append(sh.Rows, []any{
			c.CreatedAt.In(vnZone).Format("02/01/2006"), r.OrderCode, r.AffiliateCode.String, r.AffiliateName, r.Sku, r.ProductName,
			int64(c.Quantity), xlsx.Number(c.EligibleAmount), rate, xlsx.Number(c.Amount.Int64), xlsx.Number(-c.ReversedAmount),
			commissionStageLabel[c.Status], paid,
		})
	}
	var buf bytes.Buffer
	if err := xlsx.Write(&buf, []xlsx.Sheet{sh}); err != nil {
		return nil, "", fmt.Errorf("dựng tệp Excel: %w", err)
	}
	return buf.Bytes(), "so-hoa-hong-" + now.In(vnZone).Format("2006-01-02") + ".xlsx", nil
}
