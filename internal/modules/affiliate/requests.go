package affiliate

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/affiliate/internal/store"
)

// Đề nghị và người thứ hai (CTV-8, docs/plan/ky-thuat/ctv-chong-gian-lan.md): không ai một mình cộng được tiền cho CTV quen.
// Gắn, đổi CTV của đơn và cộng số dư là một đề nghị; tạo đề nghị không đụng ghi nhận hay sổ, người khác duyệt thì mới ghi, sau
// khi kiểm lại từ đầu. Đề nghị của Chủ shop được duyệt ngay lúc tạo. Dính luật 1 (người mua là CTV) thì không ai duyệt được.
//
// Trong lúc chờ mà CTV tạm dừng, đóng, bị xóa, hay đơn bị xóa: duyệt → ErrInvalidTransition; từ chối, hủy vẫn được. Đề nghị
// của đơn đã xóa không hiện ở danh sách. Ghi nhận của đơn đã đổi (máy xét lại, người bấm Không tính…) → ErrVersionConflict,
// phải đề nghị lại.
//
// Thứ tự khóa (ADR-46): khóa đơn → CTV → đề nghị → ghi nhận, hoa hồng. Từ chối, hủy chỉ khóa đề nghị.

// Loại đề nghị.
const (
	RequestAttribution = "attribution"
	RequestAdjustment  = "adjustment"
)

// Trạng thái đề nghị.
const (
	RequestOpen      = "open"
	RequestApproved  = "approved"
	RequestRejected  = "rejected"
	RequestCancelled = "cancelled"
)

// requestReasonMin là độ dài tối thiểu (ký tự) của lý do đề nghị và lý do từ chối, khớp openapi.yaml.
const requestReasonMin = 10

type (
	// ChangeRequest là một đề nghị.
	ChangeRequest = store.AffiliateChangeRequest
	// ChangeRequestRow là một đề nghị kèm tên CTV, mã đơn, tên người; OverThreshold: đề nghị gắn CTV đang mở mà người mua đã
	// tới mốc xem lại (luật 2). BuyerTotal: tổng tiền của người mua lúc này, chỉ có ở đề nghị gắn CTV đang mở của đơn còn.
	ChangeRequestRow struct {
		store.ListChangeRequestsRow
		OverThreshold bool
		BuyerTotal    *int64
	}
)

// RequestInput là đề nghị cần tạo. AttributionVersion là version ghi nhận người đề nghị đang xem (bỏ qua khi đơn chưa có ghi
// nhận); Amount chỉ có ở cộng số dư. Override: người tạo có quyền đổi CTV của đơn đã giao, chỉ dùng khi đề nghị có hiệu lực
// ngay.
type RequestInput struct {
	Kind               string
	AffiliateID        uuid.UUID
	OrderID            *uuid.UUID
	AttributionVersion int64
	Amount             int64
	Reason             string
	Override           bool
}

// CreateRequest tạo đề nghị của nhân viên a, trạng thái open; a là Chủ shop thì có hiệu lực ngay, lưu là approved. Đơn đang có
// đề nghị mở → ErrRequestOpen, kể cả với Chủ shop.
func (w Writer) CreateRequest(ctx context.Context, tx pgx.Tx, in RequestInput, a Actor, now time.Time) (ChangeRequest, error) {
	reason, err := reviewNote(in.Reason, requestReasonMin)
	if err != nil {
		return ChangeRequest{}, err
	}
	in.Reason = reason
	if a.StaffID == uuid.Nil {
		return ChangeRequest{}, invalid("actor")
	}
	var out ChangeRequest
	switch in.Kind {
	case RequestAttribution:
		out, err = w.requestAttribution(ctx, tx, in, a, now)
	case RequestAdjustment:
		out, err = w.requestAdjustment(ctx, tx, in, a, now)
	default:
		return ChangeRequest{}, invalid("kind")
	}
	if err != nil {
		return ChangeRequest{}, err
	}
	return out, w.signal(ctx, tx, a.TenantID)
}

func (w Writer) requestAttribution(ctx context.Context, tx pgx.Tx, in RequestInput, a Actor, now time.Time) (ChangeRequest, error) {
	switch {
	case in.OrderID == nil:
		return ChangeRequest{}, invalid("orderId")
	case in.Amount != 0:
		return ChangeRequest{}, invalid("amount")
	}
	// Người đề nghị không cần quyền của đơn đã giao: đề nghị chưa đổi gì, người duyệt mới cần.
	p, err := assess(ctx, tx, *in.OrderID, in.AffiliateID, in.Override || !a.Owner)
	if err != nil {
		return ChangeRequest{}, err
	}
	q := store.New(tx)
	open, err := q.HasOpenChangeRequest(ctx, *in.OrderID)
	switch {
	case err != nil:
		return ChangeRequest{}, fmt.Errorf("tìm đề nghị đang mở: %w", err)
	case open:
		return ChangeRequest{}, ErrRequestOpen
	case p.att != nil && p.att.Version != in.AttributionVersion:
		return ChangeRequest{}, ErrVersionConflict
	}
	r := store.InsertChangeRequestParams{
		Kind: RequestAttribution, AffiliateID: in.AffiliateID, OrderID: in.OrderID, Reason: in.Reason,
		AttributionVersion: pgtype.Int8{Int64: p.version(), Valid: true},
	}
	if p.att != nil {
		r.CurrentAffiliateID = &p.att.AffiliateID
	}
	out, err := insertRequest(ctx, q, r, a, now)
	if err != nil || out.Status == RequestOpen {
		return out, err
	}
	return out, w.attach(ctx, tx, p, out, a, now)
}

func (w Writer) requestAdjustment(ctx context.Context, tx pgx.Tx, in RequestInput, a Actor, now time.Time) (ChangeRequest, error) {
	switch {
	case in.OrderID != nil:
		return ChangeRequest{}, invalid("orderId")
	case in.Amount <= 0 || in.Amount > maxAdjustment:
		return ChangeRequest{}, invalid("amount")
	}
	f, err := lockAny(ctx, tx, in.AffiliateID)
	if err != nil {
		return ChangeRequest{}, err
	}
	if a.Owner {
		if f.ErasedAt != nil {
			return ChangeRequest{}, ErrInvalidTransition
		}
		out, _, err := w.addApproved(ctx, tx, in.AffiliateID, in.Amount, in.Reason, a, now)
		return out, err
	}
	if !payable(f) {
		return ChangeRequest{}, ErrInvalidTransition
	}
	return insertRequest(ctx, store.New(tx), adjustmentParams(in.AffiliateID, in.Amount, in.Reason), a, now)
}

// payable: đề nghị cộng số dư chỉ cho CTV đang hoạt động. Chủ shop cộng thẳng thì chỉ cần hồ sơ chưa xóa, để xóa nợ cho CTV
// đã đóng.
func payable(f Affiliate) bool { return f.Status == StatusActive && f.ErasedAt == nil }

func adjustmentParams(affiliateID uuid.UUID, amount int64, reason string) store.InsertChangeRequestParams {
	return store.InsertChangeRequestParams{
		Kind: RequestAdjustment, AffiliateID: affiliateID, Amount: pgtype.Int8{Int64: amount, Valid: true}, Reason: reason,
	}
}

// addApproved lưu đề nghị cộng số dư đã duyệt của Chủ shop a rồi ghi sổ. Bên gọi đang khóa CTV.
func (Writer) addApproved(ctx context.Context, tx pgx.Tx, affiliateID uuid.UUID, amount int64, reason string, a Actor, now time.Time,
) (ChangeRequest, uuid.UUID, error) {
	r, err := insertRequest(ctx, store.New(tx), adjustmentParams(affiliateID, amount, reason), a, now)
	if err != nil {
		return ChangeRequest{}, uuid.Nil, err
	}
	id, err := credit(ctx, tx, r, a, now)
	return r, id, err
}

// insertRequest lưu đề nghị của a: open, hay approved khi a là Chủ shop.
func insertRequest(ctx context.Context, q *store.Queries, p store.InsertChangeRequestParams, a Actor, now time.Time) (ChangeRequest, error) {
	p.Status, p.RequestedBy, p.Now = RequestOpen, a.StaffID, now
	if a.Owner {
		p.Status, p.DecidedBy, p.DecidedAt = RequestApproved, &a.StaffID, &now
	}
	r, err := q.InsertChangeRequest(ctx, p)
	if violates(err, "change_requests_open_order_key") {
		return ChangeRequest{}, ErrRequestOpen
	}
	if err != nil {
		return ChangeRequest{}, fmt.Errorf("lưu đề nghị: %w", err)
	}
	return r, nil
}

// assessment là đơn và CTV của một đề nghị gắn, vừa kiểm lại từ đầu; đơn và mọi CTV dính tới đang bị khóa tới hết
// transaction. att nil: đơn chưa có ghi nhận.
type assessment struct {
	fam family
	o   store.GetOrderRow
	att *Attribution
	j   judgement
}

// version là version ghi nhận hiện tại của đơn, 0 khi chưa có.
func (p assessment) version() int64 {
	if p.att == nil {
		return 0
	}
	return p.att.Version
}

// assess khóa rồi xét đơn orderID nếu gắn cho CTV affiliateID: đơn còn, đổi được (changeableOrder), CTV đang hoạt động, đơn
// gốc của đơn đổi đã được tính, người mua không phải CTV (luật 1 → ErrAffiliateBuyer). Tới mốc luật 2 thì vẫn cho qua:
// người duyệt đã thấy cảnh báo.
func assess(ctx context.Context, tx pgx.Tx, orderID, affiliateID uuid.UUID, override bool) (assessment, error) {
	q := store.New(tx)
	fam, err := lockOrders(ctx, q, orderID)
	if err != nil {
		return assessment{}, err
	}
	p := assessment{fam: fam}
	if p.o, err = changeableOrder(ctx, q, orderID, override); err != nil {
		return assessment{}, err
	}
	if p.o.Deleted {
		return assessment{}, ErrInvalidTransition
	}
	if _, err := lockAffiliates(ctx, q, fam, affiliateID); err != nil {
		return assessment{}, err
	}
	if err := assignable(ctx, q, affiliateID); err != nil {
		return assessment{}, err
	}
	att, err := q.GetAttributionByOrder(ctx, orderID)
	switch {
	case err == nil:
		p.att = &att
	case !errors.Is(err, pgx.ErrNoRows):
		return assessment{}, fmt.Errorf("đọc ghi nhận: %w", err)
	}
	if err := originCounted(ctx, q, fam, Attribution{OrderID: orderID, AffiliateID: affiliateID, SourceType: SourceStaff}); err != nil {
		return assessment{}, err
	}
	s, _, err := LoadSettings(ctx, tx)
	if err != nil {
		return assessment{}, err
	}
	if p.j, err = judge(ctx, q, s, p.o, affiliateID, SourceStaff); err != nil {
		return assessment{}, err
	}
	switch {
	case p.j.status != ReviewRejected:
		return p, nil
	case p.j.reason == reasonSeller:
		return assessment{}, ErrInvalidTransition
	}
	return assessment{}, ErrAffiliateBuyer
}

// attach ghi CTV của đề nghị r vào đơn p vừa xét, theo quyết định của a: được tính, kèm dữ kiện người duyệt đã xem để sau này
// máy chỉ xét lại khi người nhận đổi hay tổng tiền lớn hơn.
func (w Writer) attach(ctx context.Context, tx pgx.Tx, p assessment, r ChangeRequest, a Actor, now time.Time) error {
	total := pgtype.Int8{Int64: p.j.total, Valid: true}
	if p.att != nil {
		_, err := w.changeAttribution(ctx, tx, p.fam, p.o.ID, store.UpdateAttributionParams{
			AffiliateID: r.AffiliateID, SourceType: SourceStaff, ReviewStatus: ReviewOK, ReviewNote: r.Reason,
			JudgedKey: p.j.key, JudgedAmount: total, ID: p.att.ID, Version: p.att.Version,
		}, a, now)
		return err
	}
	s, _, err := LoadSettings(ctx, tx)
	if err != nil {
		return err
	}
	ev, _ := json.Marshal(map[string]string{"requestId": r.ID.String()})
	if _, err := insertAttribution(ctx, store.New(tx), store.InsertAttributionParams{
		SellerID: p.o.SellerID, OrderID: p.o.ID, AffiliateID: r.AffiliateID, SourceType: SourceStaff, Evidence: ev, Model: s.Model,
		WindowDays: int32(s.WindowDays), ReviewStatus: ReviewOK, AttributedAt: p.o.CreatedAt, RuleAt: p.o.CreatedAt, Now: now, //nolint:gosec // G115: ≤ 30
		ReviewNote: r.Reason, ReviewedBy: staffID(a), ReviewedAt: &now, JudgedKey: p.j.key, JudgedAmount: total,
	}); err != nil {
		return err
	}
	return w.settle(ctx, tx, a.TenantID, p.fam, p.o.ID, true, now)
}

// credit cộng số tiền của đề nghị r vào số dư, đúng một lần cho mỗi đề nghị. Khóa đã dùng mà vẫn tới đây là sai trạng thái:
// không được ghi "đã duyệt" cho lần không cộng tiền. Bên gọi đang khóa CTV.
func credit(ctx context.Context, tx pgx.Tx, r ChangeRequest, a Actor, now time.Time) (uuid.UUID, error) {
	id, created, err := postAdjustment(ctx, tx, r.AffiliateID, r.Amount.Int64, r.Reason, "change_request:"+r.ID.String(), a, now)
	if err == nil && !created {
		err = ErrInvalidTransition
	}
	return id, err
}

// GetRequest đọc đề nghị id.
func GetRequest(ctx context.Context, tx pgx.Tx, id uuid.UUID) (ChangeRequest, error) {
	r, err := store.New(tx).GetChangeRequest(ctx, id)
	return r, found(err, ErrNotFound, "đọc đề nghị")
}

// lockRequest khóa đề nghị id còn mở ở đúng version; đã có người quyết → ErrInvalidTransition.
func lockRequest(ctx context.Context, q *store.Queries, id uuid.UUID, version int64) (ChangeRequest, error) {
	r, err := q.LockChangeRequest(ctx, id)
	if err := found(err, ErrNotFound, "khóa đề nghị"); err != nil {
		return r, err
	}
	switch {
	case r.Status != RequestOpen:
		return r, ErrInvalidTransition
	case r.Version != version:
		return r, ErrVersionConflict
	}
	return r, nil
}

// closeRequest ghi quyết định của a cho đề nghị r đang khóa.
func (w Writer) closeRequest(ctx context.Context, tx pgx.Tx, r ChangeRequest, status, note string, a Actor, now time.Time) (ChangeRequest, error) {
	out, err := store.New(tx).CloseChangeRequest(ctx, store.CloseChangeRequestParams{
		Status: status, DecidedBy: a.StaffID, Now: now, DecisionNote: note, ID: r.ID,
	})
	if err := found(err, ErrInvalidTransition, "ghi quyết định"); err != nil {
		return ChangeRequest{}, err
	}
	return out, w.signal(ctx, tx, a.TenantID)
}

// Decision là quyết định về một đề nghị. Note: từ chối thì ≥ 10 ký tự. BuyerTotal: tổng tiền của người mua mà người duyệt đã
// thấy, bắt buộc khi duyệt gắn CTV. Override: người duyệt có quyền đổi CTV của đơn đã giao.
type Decision struct {
	Version    int64
	Approve    bool
	Note       string
	BuyerTotal *int64
	Override   bool
}

// DecideRequest quyết đề nghị id theo d. Người quyết phải khác người đề nghị → ErrSelfApproval. Duyệt thì kiểm lại từ đầu rồi
// ghi vào ghi nhận hay sổ trong cùng transaction; tổng của người mua đã lớn hơn số người duyệt thấy → ErrVersionConflict. Bên
// gọi kiểm quyền theo loại đề nghị.
func (w Writer) DecideRequest(ctx context.Context, tx pgx.Tx, id uuid.UUID, d Decision, a Actor, now time.Time) (ChangeRequest, error) {
	atLeast := requestReasonMin
	if d.Approve {
		atLeast = 0
	}
	note, err := reviewNote(d.Note, atLeast)
	if err != nil {
		return ChangeRequest{}, err
	}
	r, err := GetRequest(ctx, tx, id)
	switch {
	case err != nil:
		return ChangeRequest{}, err
	case r.Status != RequestOpen:
		return ChangeRequest{}, ErrInvalidTransition
	case r.RequestedBy == a.StaffID:
		return ChangeRequest{}, ErrSelfApproval
	case d.Approve && r.Kind == RequestAttribution && d.BuyerTotal == nil:
		return ChangeRequest{}, invalid("buyerTotal")
	}
	status := RequestRejected
	apply := func() error {
		_, err := lockRequest(ctx, store.New(tx), id, d.Version)
		return err
	}
	switch {
	case d.Approve && r.Kind == RequestAttribution:
		status, apply = RequestApproved, func() error { return w.approveAttribution(ctx, tx, r, d, a, now) }
	case d.Approve:
		status, apply = RequestApproved, func() error { return approveAdjustment(ctx, tx, r, d.Version, a, now) }
	}
	if err := apply(); err != nil {
		return ChangeRequest{}, err
	}
	return w.closeRequest(ctx, tx, r, status, note, a, now)
}

func (w Writer) approveAttribution(ctx context.Context, tx pgx.Tx, r ChangeRequest, d Decision, a Actor, now time.Time) error {
	p, err := assess(ctx, tx, *r.OrderID, r.AffiliateID, d.Override)
	if err != nil {
		return err
	}
	if _, err := lockRequest(ctx, store.New(tx), r.ID, d.Version); err != nil {
		return err
	}
	if p.version() != r.AttributionVersion.Int64 || p.j.total > *d.BuyerTotal {
		return ErrVersionConflict
	}
	return w.attach(ctx, tx, p, r, a, now)
}

func approveAdjustment(ctx context.Context, tx pgx.Tx, r ChangeRequest, version int64, a Actor, now time.Time) error {
	f, err := lockAny(ctx, tx, r.AffiliateID)
	if err != nil {
		return err
	}
	if _, err := lockRequest(ctx, store.New(tx), r.ID, version); err != nil {
		return err
	}
	if !payable(f) {
		return ErrInvalidTransition
	}
	_, err = credit(ctx, tx, r, a, now)
	return err
}

// CancelRequest hủy đề nghị id đang mở: người đề nghị hay Chủ shop, người khác → ErrNotRequester.
func (w Writer) CancelRequest(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, a Actor, now time.Time) (ChangeRequest, error) {
	r, err := lockRequest(ctx, store.New(tx), id, version)
	if r.ID == id && r.RequestedBy != a.StaffID && !a.Owner {
		return ChangeRequest{}, ErrNotRequester
	}
	if err != nil {
		return ChangeRequest{}, err
	}
	return w.closeRequest(ctx, tx, r, RequestCancelled, "", a, now)
}

// RequestFilter là bộ lọc danh sách đề nghị. ID: đúng một đề nghị, kể cả của đơn đã xóa.
type RequestFilter struct {
	Status, Kind                     string
	AffiliateID, OrderID, ID, Before *uuid.UUID
	Limit                            int
}

// ListRequests trả đề nghị theo bộ lọc, mới nhất trước.
func ListRequests(ctx context.Context, tx pgx.Tx, f RequestFilter) ([]ChangeRequestRow, error) {
	rows, err := store.New(tx).ListChangeRequests(ctx, store.ListChangeRequestsParams{
		Status: text(f.Status), Kind: text(f.Kind), AffiliateID: f.AffiliateID, OrderID: f.OrderID, ID: f.ID, Before: f.Before,
		Lim: int32(f.Limit), //nolint:gosec // G115: ≤ 100
	})
	if err != nil {
		return nil, fmt.Errorf("danh sách đề nghị: %w", err)
	}
	s, _, err := LoadSettings(ctx, tx)
	if err != nil {
		return nil, err
	}
	out := make([]ChangeRequestRow, 0, len(rows))
	for _, r := range rows {
		x := ChangeRequestRow{ListChangeRequestsRow: r}
		if q := r.AffiliateChangeRequest; q.Status == RequestOpen && q.OrderID != nil {
			b, err := readBuyer(ctx, tx, s, *q.OrderID, q.AffiliateID)
			if err != nil && !errors.Is(err, ErrNotFound) {
				return nil, err
			}
			if err == nil {
				x.OverThreshold, x.BuyerTotal = b.Total >= s.BuyerHoldAmount, &b.Total
			}
		}
		out = append(out, x)
	}
	return out, nil
}

// CountRequests đếm mọi dòng của bộ lọc f, không kể con trỏ trang.
func CountRequests(ctx context.Context, tx pgx.Tx, f RequestFilter) (int, error) {
	n, err := store.New(tx).CountChangeRequests(ctx, store.CountChangeRequestsParams{
		Status: text(f.Status), Kind: text(f.Kind), AffiliateID: f.AffiliateID, OrderID: f.OrderID,
	})
	if err != nil {
		return 0, fmt.Errorf("đếm đề nghị: %w", err)
	}
	return int(n), nil
}

// buyerPage là số đơn tối đa màn xem người mua nhận.
const buyerPage = 50

// BuyerOrder là một đơn của người nhận qua CTV. Không mang SĐT, địa chỉ.
type BuyerOrder struct {
	ID                              uuid.UUID
	Code, ReviewStatus              string
	CreatedAt                       time.Time
	Amount                          int64
	SamePhone, SameAddress, Current bool
}

// Buyer là các đơn mà judge cộng vào tổng của người nhận: Total, OrderCount tính mọi đơn; Orders chỉ có đơn đang xét và đơn
// trong phạm vi xem của người gọi, mới nhất trước, tối đa buyerPage.
type Buyer struct {
	Total, HoldAmount    int64
	HoldDays, OrderCount int
	Orders               []BuyerOrder
}

// AttributionBuyer trả các đơn của người nhận đơn mang ghi nhận id, qua CTV đang được ghi nhận.
func AttributionBuyer(ctx context.Context, tx pgx.Tx, id uuid.UUID) (Buyer, error) {
	att, err := AttributionByID(ctx, tx, id)
	if err != nil {
		return Buyer{}, err
	}
	s, _, err := LoadSettings(ctx, tx)
	if err != nil {
		return Buyer{}, err
	}
	return readBuyer(ctx, tx, s, att.OrderID, att.AffiliateID)
}

func readBuyer(ctx context.Context, tx pgx.Tx, s Settings, orderID, affiliateID uuid.UUID) (Buyer, error) {
	q := store.New(tx)
	o, err := q.GetOrder(ctx, orderID)
	if err := found(err, ErrNotFound, "đọc đơn"); err != nil {
		return Buyer{}, err
	}
	if o.Deleted {
		return Buyer{}, ErrNotFound
	}
	f, address, err := buyerFacts(ctx, q, o)
	if err != nil {
		return Buyer{}, err
	}
	rows, err := buyerOrders(ctx, q, s, o, affiliateID, f, address)
	if err != nil {
		return Buyer{}, err
	}
	out := Buyer{HoldAmount: s.BuyerHoldAmount, HoldDays: s.BuyerHoldDays, OrderCount: len(rows), Orders: []BuyerOrder{}}
	slices.SortFunc(rows, func(a, b buyerOrder) int {
		if c := b.CreatedAt.Compare(a.CreatedAt); c != 0 {
			return c
		}
		return slices.Compare(b.ID[:], a.ID[:])
	})
	for _, r := range rows {
		out.Total += r.Goods
		if (r.Visible || r.ID == o.ID) && len(out.Orders) < buyerPage {
			out.Orders = append(out.Orders, BuyerOrder{
				ID: r.ID, Code: r.Code, ReviewStatus: r.ReviewStatus, CreatedAt: r.CreatedAt, Amount: r.Goods,
				SamePhone: r.samePhone, SameAddress: r.sameAddress, Current: r.ID == o.ID,
			})
		}
	}
	return out, nil
}
