package affiliate

import (
	"bytes"
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/affiliate/internal/store"
	"elimaz.com.vn/crm/internal/platform/textnorm"
)

// Xét đơn: hoa hồng chỉ trả khi CTV thật sự mang khách về (docs/plan/ky-thuat/ctv-chong-gian-lan.md). judge là chỗ duy nhất
// ra kết quả cho một đơn và một CTV; settle chạy nó lúc ghi nhận, ở mọi sự kiện đơn và ngay trước lượt duyệt. SĐT, địa
// chỉ chỉ đi qua bộ nhớ để so: không vào log, audit, thông điệp lỗi.

// Mã lý do ở review_reason. Dòng cũ còn same_address, burst.
const (
	reasonSelfPurchase     = "self_purchase"       // CTV của đơn chính là người mua
	reasonBuyerIsAffiliate = "buyer_is_affiliate"  // người mua là CTV khác
	reasonBuyerTotal       = "buyer_total"         // một người nhận mua quá mốc qua một CTV
	reasonManual           = "manual"              // người bấm Không tính
	reasonSeller           = "seller_not_enrolled" // người bán không tham gia
)

// judgement là kết quả xét một đơn cho một CTV. key là băm của người nhận (khách gốc, SĐT, khóa địa chỉ), total là tổng tiền
// hàng của người nhận đó qua CTV: người bấm Cho tính thì lưu hai số này để biết sau đó đơn có đổi không.
type judgement struct {
	status, reason string
	key            []byte
	total          int64
}

// judge xét đơn o nếu ghi cho CTV affiliateID theo cách source; o chưa cần có ghi nhận. Chỉ đọc.
func judge(ctx context.Context, q *store.Queries, s Settings, o store.GetOrderRow, affiliateID uuid.UUID, source string) (judgement, error) {
	b, address, err := buyerFacts(ctx, q, o)
	if err != nil {
		return judgement{}, err
	}
	key := sha256.Sum256([]byte(strings.Join([]string{b.RootID.String(), o.ShipPhone, address}, "\n")))
	j := judgement{status: ReviewOK, key: key[:]}
	if j.total, err = buyerTotal(ctx, q, s, o, affiliateID, b, address); err != nil {
		return judgement{}, err
	}
	kind, err := q.SellerKind(ctx, o.SellerID)
	if err != nil {
		return judgement{}, fmt.Errorf("đọc người bán: %w", err)
	}
	buyer, err := buyerAsAffiliate(ctx, q, o, affiliateID, b.RootID)
	if err != nil {
		return judgement{}, err
	}
	switch {
	case kind != "own":
		j.status, j.reason = ReviewRejected, reasonSeller
	case source == SourceProxyOrder && !s.ProxyOrders:
		j.status, j.reason = ReviewRejected, reasonSelfPurchase
	case buyer != "":
		j.status, j.reason = ReviewRejected, buyer
	case j.total >= s.BuyerHoldAmount:
		j.status, j.reason = ReviewHeld, reasonBuyerTotal
	}
	return j, nil
}

// buyerFacts đọc khách gốc, địa chỉ nhận của đơn o và khóa so địa chỉ (rỗng: không so).
func buyerFacts(ctx context.Context, q *store.Queries, o store.GetOrderRow) (b store.BuyerFactsRow, address string, err error) {
	if b, err = q.BuyerFacts(ctx, store.BuyerFactsParams{CustomerID: o.CustomerID, OrderID: o.ID}); err != nil {
		return b, "", fmt.Errorf("đọc người nhận của đơn: %w", err)
	}
	return b, textnorm.AddressKey(b.ProvinceCode, b.WardCode, b.Street), nil
}

// buyerAsAffiliate trả lý do khi người mua là CTV: chính CTV của đơn, hay CTV khác đã được duyệt trước lúc đặt đơn và đang
// hoạt động hoặc tạm dừng. Rỗng: người mua không phải CTV.
func buyerAsAffiliate(ctx context.Context, q *store.Queries, o store.GetOrderRow, affiliateID, root uuid.UUID) (string, error) {
	fs, err := q.BuyerAffiliates(ctx, store.BuyerAffiliatesParams{ShipPhone: o.ShipPhone, RootID: root})
	if err != nil {
		return "", fmt.Errorf("so người mua với CTV: %w", err)
	}
	reason := ""
	for _, f := range fs {
		if f.ID == affiliateID {
			return reasonSelfPurchase, nil
		}
		if (f.Status == StatusActive || f.Status == StatusSuspended) && !f.Erased && f.ApprovedAt != nil && !f.ApprovedAt.After(o.CreatedAt) {
			reason = reasonBuyerIsAffiliate
		}
	}
	return reason, nil
}

// buyerTotal cộng tiền hàng các đơn của người nhận (buyerOrders).
func buyerTotal(ctx context.Context, q *store.Queries, s Settings, o store.GetOrderRow, affiliateID uuid.UUID, b store.BuyerFactsRow, address string) (int64, error) {
	rows, err := buyerOrders(ctx, q, s, o, affiliateID, b, address)
	var total int64
	for _, r := range rows {
		total += r.Goods
	}
	return total, err
}

// buyerOrder là một đơn của người nhận, kèm vì sao coi là cùng người nhận với đơn đang xét.
type buyerOrder struct {
	store.BuyerOrdersRow
	samePhone, sameAddress bool
}

// buyerOrders trả các đơn của người nhận (cùng SĐT hoặc cùng khóa địa chỉ) qua CTV trong BuyerHoldDays ngày tới lúc đặt đơn
// o, gồm đơn o.
func buyerOrders(ctx context.Context, q *store.Queries, s Settings, o store.GetOrderRow, affiliateID uuid.UUID, b store.BuyerFactsRow,
	address string,
) ([]buyerOrder, error) {
	rows, err := q.BuyerOrders(ctx, store.BuyerOrdersParams{
		OrderID: o.ID, ShipPhone: o.ShipPhone, WardCode: b.WardCode, ProvinceCode: b.ProvinceCode, AffiliateID: affiliateID,
		Since: o.CreatedAt.AddDate(0, 0, -s.BuyerHoldDays), At: o.CreatedAt,
	})
	if err != nil {
		return nil, fmt.Errorf("đọc đơn của người nhận: %w", err)
	}
	out := make([]buyerOrder, 0, len(rows))
	for _, r := range rows {
		x := buyerOrder{BuyerOrdersRow: r, samePhone: o.ShipPhone != "" && r.ShipPhone == o.ShipPhone}
		x.sameAddress = address != "" && textnorm.AddressKey(r.ProvinceCode, r.WardCode, r.Street) == address
		if r.ID == o.ID || x.samePhone || x.sameAddress {
			out = append(out, x)
		}
	}
	return out, nil
}

// verdict là trạng thái máy ghi vào ghi nhận.
type verdict struct {
	status, reason string
	fromOriginal   bool // chỉ do đơn gốc của đơn đổi
}

// origin là kết quả một đơn truyền xuống các đơn đổi của nó: cái nặng hơn giữa chính nó và đơn trước nó. byPerson: trong
// chuỗi có đơn bị người bấm Không tính, nên khoản đã duyệt, đã trả của các đơn sau cũng thu lại.
type origin struct {
	affiliateID    uuid.UUID
	status, reason string
	byPerson       bool
}

// handDown là kết quả đơn của ghi nhận att truyền xuống; parent là kết quả nó nhận từ đơn trước (nil: không theo đơn nào).
func handDown(att Attribution, parent *origin) origin {
	out := origin{affiliateID: att.AffiliateID, status: att.ReviewStatus, reason: att.ReviewReason}
	out.byPerson = att.ReviewStatus == ReviewRejected && att.ReviewReason == reasonManual && !att.FromOriginal
	if parent == nil {
		return out
	}
	out.byPerson = out.byPerson || parent.byPerson
	if severity(parent.status) > severity(out.status) {
		out.status, out.reason = parent.status, parent.reason
	}
	return out
}

// releasedByPerson báo judged_key, judged_amount của att là dữ kiện người đã xem khi bấm Cho tính. Ở đơn đang giữ vì chính
// nó, hai cột đó chỉ là lần xét gần nhất của máy.
func releasedByPerson(att Attribution) bool {
	return len(att.JudgedKey) > 0 && (att.ReviewStatus == ReviewOK || att.FromOriginal)
}

// sameFacts báo kết quả xét j có cùng người nhận và tổng tiền với dữ kiện đang lưu ở att.
func sameFacts(att Attribution, j judgement) bool {
	return bytes.Equal(att.JudgedKey, j.key) && att.JudgedAmount.Valid && att.JudgedAmount.Int64 == j.total
}

// decide ghép kết quả xét j với trạng thái đang có của ghi nhận att và kết quả orig của đơn gốc (nil: không phải đơn đổi).
// Người đã Cho tính chỉ thắng kết quả held: người mua là CTV thì vẫn loại.
func decide(att Attribution, j judgement, orig *origin) verdict {
	v := verdict{status: j.status, reason: j.reason}
	// Đã dính luật 1 (người mua là CTV): sửa SĐT không tự thoát được, chỉ chuyển sang chờ người xem.
	caught := att.ReviewStatus != ReviewOK && !att.FromOriginal &&
		(att.ReviewReason == reasonSelfPurchase || att.ReviewReason == reasonBuyerIsAffiliate)
	released := releasedByPerson(att) && bytes.Equal(att.JudgedKey, j.key) && j.total <= att.JudgedAmount.Int64
	switch {
	case caught && j.status != ReviewRejected:
		v = verdict{status: ReviewHeld, reason: att.ReviewReason}
	case released && j.status == ReviewHeld:
		v = verdict{status: ReviewOK}
	}
	if orig == nil || severity(orig.status) <= severity(v.status) {
		return v
	}
	if v.status == ReviewOK {
		v.reason, v.fromOriginal = orig.reason, true
	}
	v.status = orig.status
	return v
}

// severity xếp trạng thái xét từ nhẹ tới nặng.
func severity(status string) int {
	return slices.Index([]string{ReviewOK, ReviewHeld, ReviewRejected}, status)
}

// follows báo ghi nhận att của đơn đổi còn theo đơn gốc của CTV origAffiliate: chép từ đơn gốc, hoặc nhân viên gắn lại cùng CTV.
func follows(att Attribution, origAffiliate uuid.UUID) bool {
	return att.SourceType == SourceExchange || att.AffiliateID == origAffiliate
}

// rejudge xét lại ghi nhận att của đơn o và lưu khi kết quả đổi. Không đụng: đơn hủy, hoàn; người đã Không tính; đơn có
// khoản đã duyệt hay đã trả (trừ khi người từ chối một đơn trước nó). Đơn đang giữ thì lưu dữ kiện của lần xét này, đổi là
// tăng version: người đang xem số cũ bấm Cho tính sẽ bị từ chối.
func rejudge(ctx context.Context, q *store.Queries, s Settings, o store.GetOrderRow, att Attribution, orig *origin, now time.Time) (Attribution, error) {
	final := att.ReviewStatus == ReviewRejected && !att.FromOriginal &&
		(att.ReviewReason == reasonManual || att.ReviewReason == reasonSeller)
	if final || o.Status == "cancelled" || o.Status == "returned" {
		return att, nil
	}
	settled, err := q.OrderSettled(ctx, o.ID)
	if err != nil {
		return att, fmt.Errorf("đọc hoa hồng đã duyệt của đơn: %w", err)
	}
	if settled && (orig == nil || !orig.byPerson) {
		return att, nil
	}
	j, err := judge(ctx, q, s, o, att.AffiliateID, att.SourceType)
	if err != nil {
		return att, err
	}
	v := decide(att, j, orig)
	waiting := v.status == ReviewHeld && !v.fromOriginal // chờ người xem ở chính đơn này
	if v == (verdict{status: att.ReviewStatus, reason: att.ReviewReason, fromOriginal: att.FromOriginal}) &&
		(!waiting || sameFacts(att, j)) {
		return att, nil
	}
	p := store.RejudgeAttributionParams{
		ReviewStatus: v.status, ReviewReason: v.reason, FromOriginal: v.fromOriginal, Now: now, ID: att.ID,
	}
	switch {
	case waiting:
		p.JudgedKey, p.JudgedAmount = j.key, pgtype.Int8{Int64: j.total, Valid: true}
	case releasedByPerson(att):
		p.JudgedKey, p.JudgedAmount = att.JudgedKey, att.JudgedAmount
	}
	out, err := q.RejudgeAttribution(ctx, p)
	if err != nil {
		return att, fmt.Errorf("lưu kết quả xét đơn: %w", err)
	}
	return out, nil
}

// family là các đơn nối nhau qua đổi hàng, đơn gốc trước đơn đổi. Đơn không đổi hàng là họ một đơn.
type family []store.ExchangeFamiliesRow

func (fam family) orders() []uuid.UUID {
	out := make([]uuid.UUID, 0, len(fam))
	for _, m := range fam {
		out = append(out, m.OrderID)
	}
	return out
}

// lockOrders khóa tư vấn mọi họ có đơn trong ids (theo mã đơn gốc tăng dần) rồi trả các đơn của chúng. Gọi trước mọi khóa
// dòng: xét đơn đổi cần đơn gốc và ngược lại, nên cả họ chung một khóa.
func lockOrders(ctx context.Context, q *store.Queries, ids ...uuid.UUID) (family, error) {
	roots, err := q.ExchangeRoots(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("tìm đơn gốc: %w", err)
	}
	for _, id := range roots {
		if err := q.LockOrder(ctx, id); err != nil {
			return nil, fmt.Errorf("khóa đơn: %w", err)
		}
	}
	fam, err := q.ExchangeFamilies(ctx, roots)
	if err != nil {
		return nil, fmt.Errorf("tìm đơn đổi: %w", err)
	}
	return fam, nil
}

// lockAffiliates khóa một lần, theo mã tăng dần, mọi CTV dính tới các đơn của fam và các CTV extra. Gọi sau lockOrders và
// trước mọi lần ghi ghi nhận, hoa hồng của fam.
func lockAffiliates(ctx context.Context, q *store.Queries, fam family, extra ...uuid.UUID) ([]uuid.UUID, error) {
	ids, err := q.OrderAffiliateIDs(ctx, fam.orders())
	if err != nil {
		return nil, fmt.Errorf("đọc CTV của đơn: %w", err)
	}
	if ids, err = q.LockAffiliates(ctx, append(ids, extra...)); err != nil {
		return nil, fmt.Errorf("khóa CTV: %w", err)
	}
	return ids, nil
}

// parentOrigin là kết quả đơn parent truyền xuống ghi nhận att; nil: không có đơn trước, hay att không theo CTV của nó.
func parentOrigin(done map[uuid.UUID]origin, parent uuid.UUID, att Attribution) *origin {
	if p, ok := done[parent]; ok && follows(att, p.affiliateID) {
		return &p
	}
	return nil
}

// settle xét lại các đơn của fam từ đơn gốc xuống và đưa hoa hồng của đơn nào đổi kết quả về đúng chỗ. Đơn focus (uuid.Nil:
// không có) luôn được tính lại hoa hồng; keep: người vừa quyết đơn focus, không xét lại nó. Bên gọi đã lockOrders,
// lockAffiliates.
func (w Writer) settle(ctx context.Context, tx pgx.Tx, tenant uuid.UUID, fam family, focus uuid.UUID, keep bool, now time.Time) error {
	q := store.New(tx)
	s, _, err := LoadSettings(ctx, tx)
	if err != nil {
		return err
	}
	done := map[uuid.UUID]origin{}
	for _, m := range fam {
		o, att, err := attributedOrder(ctx, q, m.OrderID)
		if errors.Is(err, pgx.ErrNoRows) {
			continue
		}
		if err != nil {
			return err
		}
		orig := parentOrigin(done, m.ParentID, att)
		next := att
		if m.OrderID != focus || !keep {
			if next, err = rejudge(ctx, q, s, o, att, orig, now); err != nil {
				return err
			}
		}
		done[m.OrderID] = handDown(next, orig)
		if m.OrderID == focus || next.Version != att.Version {
			if err := w.syncOrder(ctx, tx, tenant, o, next, now); err != nil {
				return err
			}
		}
	}
	return nil
}

// attributedOrder đọc đơn và ghi nhận của nó; chưa ghi nhận hay không có đơn → pgx.ErrNoRows.
func attributedOrder(ctx context.Context, q *store.Queries, orderID uuid.UUID) (store.GetOrderRow, Attribution, error) {
	att, err := q.GetAttributionByOrder(ctx, orderID)
	if err != nil {
		return store.GetOrderRow{}, att, fmt.Errorf("đọc ghi nhận: %w", err)
	}
	o, err := q.GetOrder(ctx, orderID)
	if err != nil {
		return o, att, fmt.Errorf("đọc đơn: %w", err)
	}
	return o, att, nil
}

// originCounted: ghi nhận att của đơn đổi còn theo một đơn gốc chưa được tính → ErrInvalidTransition (xử lý ở đơn gốc).
func originCounted(ctx context.Context, q *store.Queries, fam family, att Attribution) error {
	i := slices.IndexFunc(fam, func(m store.ExchangeFamiliesRow) bool { return m.OrderID == att.OrderID })
	if i < 0 {
		return nil
	}
	orig, err := q.GetAttributionByOrder(ctx, fam[i].ParentID)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return nil
	case err != nil:
		return fmt.Errorf("đọc ghi nhận của đơn gốc: %w", err)
	case follows(att, orig.AffiliateID) && orig.ReviewStatus != ReviewOK:
		return ErrInvalidTransition
	}
	return nil
}

// releasable xét đơn của ghi nhận đang giữ att để người bấm Cho tính. ErrInvalidTransition: đơn đổi có đơn gốc chưa được
// tính (xử lý ở đơn gốc). ErrVersionConflict: kết quả đã khác lần xét gần nhất, tức khác số người đó xem; bên gọi chạy
// RefreshReview ở transaction riêng để lần tải lại sau thấy số mới.
func releasable(ctx context.Context, tx pgx.Tx, fam family, att Attribution) (judgement, error) {
	q := store.New(tx)
	if err := originCounted(ctx, q, fam, att); err != nil {
		return judgement{}, err
	}
	s, _, err := LoadSettings(ctx, tx)
	if err != nil {
		return judgement{}, err
	}
	o, err := q.GetOrder(ctx, att.OrderID)
	if err := found(err, ErrNotFound, "đọc đơn"); err != nil {
		return judgement{}, err
	}
	j, err := judge(ctx, q, s, o, att.AffiliateID, att.SourceType)
	switch {
	case err != nil:
		return judgement{}, err
	case o.Status == "cancelled" || o.Status == "returned": // máy không xét lại nữa, cũng không còn hoa hồng
		if j.status == ReviewRejected {
			return judgement{}, ErrInvalidTransition
		}
	case j.status == ReviewRejected || !sameFacts(att, j):
		return judgement{}, ErrVersionConflict
	}
	return j, nil
}

// RefreshReview xét lại đơn của ghi nhận id và lưu kết quả. Gọi ở transaction mới sau khi ReviewAttribution trả
// ErrVersionConflict: lần bấm đó đã lùi nên chưa lưu được số mới.
func (w Writer) RefreshReview(ctx context.Context, tx pgx.Tx, tenant, id uuid.UUID, now time.Time) error {
	q := store.New(tx)
	att, err := q.GetAttribution(ctx, id)
	if err := found(err, ErrNotFound, "đọc ghi nhận"); err != nil {
		return err
	}
	fam, err := lockOrders(ctx, q, att.OrderID)
	if err != nil {
		return err
	}
	if _, err := lockAffiliates(ctx, q, fam); err != nil {
		return err
	}
	return w.settle(ctx, tx, tenant, fam, uuid.Nil, false, now)
}
