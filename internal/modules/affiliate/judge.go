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
	b, err := q.BuyerFacts(ctx, store.BuyerFactsParams{CustomerID: o.CustomerID, OrderID: o.ID})
	if err != nil {
		return judgement{}, fmt.Errorf("đọc người nhận của đơn: %w", err)
	}
	address := textnorm.AddressKey(b.ProvinceCode, b.WardCode, b.Street)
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

// buyerTotal cộng tiền hàng các đơn của người nhận (cùng SĐT hoặc cùng khóa địa chỉ) qua CTV trong BuyerHoldDays ngày tới
// lúc đặt đơn o, gồm đơn o.
func buyerTotal(ctx context.Context, q *store.Queries, s Settings, o store.GetOrderRow, affiliateID uuid.UUID, b store.BuyerFactsRow, address string) (int64, error) {
	rows, err := q.BuyerOrders(ctx, store.BuyerOrdersParams{
		OrderID: o.ID, ShipPhone: o.ShipPhone, WardCode: b.WardCode, ProvinceCode: b.ProvinceCode, AffiliateID: affiliateID,
		Since: o.CreatedAt.AddDate(0, 0, -s.BuyerHoldDays), At: o.CreatedAt,
	})
	if err != nil {
		return 0, fmt.Errorf("cộng đơn của người nhận: %w", err)
	}
	var total int64
	for _, r := range rows {
		samePhone := o.ShipPhone != "" && r.ShipPhone == o.ShipPhone
		if r.ID == o.ID || samePhone || (address != "" && textnorm.AddressKey(r.ProvinceCode, r.WardCode, r.Street) == address) {
			total += r.Goods
		}
	}
	return total, nil
}

// verdict là trạng thái máy ghi vào ghi nhận.
type verdict struct {
	status, reason string
	fromOriginal   bool // chỉ do đơn gốc của đơn đổi
}

// decide ghép kết quả xét j với trạng thái đang có của ghi nhận att và ghi nhận orig của đơn gốc (nil: không phải đơn đổi).
func decide(att Attribution, j judgement, orig *Attribution) verdict {
	v := verdict{status: j.status, reason: j.reason}
	// Đã dính luật 1 (người mua là CTV): sửa SĐT không tự thoát được, chỉ chuyển sang chờ người xem.
	caught := att.ReviewStatus != ReviewOK && !att.FromOriginal &&
		(att.ReviewReason == reasonSelfPurchase || att.ReviewReason == reasonBuyerIsAffiliate)
	released := bytes.Equal(att.JudgedKey, j.key) && j.total <= att.JudgedAmount.Int64
	switch {
	case caught && j.status != ReviewRejected:
		v = verdict{status: ReviewHeld, reason: att.ReviewReason}
	case !caught && released:
		v = verdict{status: ReviewOK}
	}
	if orig == nil || severity(orig.ReviewStatus) <= severity(v.status) {
		return v
	}
	if v.status == ReviewOK {
		v.reason, v.fromOriginal = orig.ReviewReason, true
	}
	v.status = orig.ReviewStatus
	return v
}

// severity xếp trạng thái xét từ nhẹ tới nặng.
func severity(status string) int {
	return slices.Index([]string{ReviewOK, ReviewHeld, ReviewRejected}, status)
}

// follows báo ghi nhận att của đơn đổi còn theo ghi nhận orig của đơn gốc: chép từ đơn gốc, hoặc nhân viên gắn lại cùng CTV.
func follows(att, orig Attribution) bool {
	return att.SourceType == SourceExchange || att.AffiliateID == orig.AffiliateID
}

// rejudge xét lại ghi nhận att của đơn o và lưu khi kết quả đổi. Không đụng: đơn hủy, hoàn; người đã Không tính; đơn có
// khoản đã duyệt hay đã trả (trừ khi người từ chối đơn gốc).
func rejudge(ctx context.Context, q *store.Queries, s Settings, o store.GetOrderRow, att Attribution, orig *Attribution, now time.Time) (Attribution, error) {
	final := att.ReviewStatus == ReviewRejected && !att.FromOriginal &&
		(att.ReviewReason == reasonManual || att.ReviewReason == reasonSeller)
	if final || o.Status == "cancelled" || o.Status == "returned" {
		return att, nil
	}
	settled, err := q.OrderSettled(ctx, o.ID)
	if err != nil {
		return att, fmt.Errorf("đọc hoa hồng đã duyệt của đơn: %w", err)
	}
	if settled && (orig == nil || orig.ReviewStatus != ReviewRejected || orig.ReviewReason != reasonManual) {
		return att, nil
	}
	j, err := judge(ctx, q, s, o, att.AffiliateID, att.SourceType)
	if err != nil {
		return att, err
	}
	v := decide(att, j, orig)
	if v == (verdict{status: att.ReviewStatus, reason: att.ReviewReason, fromOriginal: att.FromOriginal}) {
		return att, nil
	}
	out, err := q.RejudgeAttribution(ctx, store.RejudgeAttributionParams{
		ReviewStatus: v.status, ReviewReason: v.reason, FromOriginal: v.fromOriginal, Now: now, ID: att.ID,
	})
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

// settle xét lại các đơn của fam từ đơn gốc xuống và đưa hoa hồng của đơn nào đổi kết quả về đúng chỗ. Đơn focus (uuid.Nil:
// không có) luôn được tính lại hoa hồng; keep: người vừa quyết đơn focus, không xét lại nó. Bên gọi đã lockOrders,
// lockAffiliates.
func (w Writer) settle(ctx context.Context, tx pgx.Tx, tenant uuid.UUID, fam family, focus uuid.UUID, keep bool, now time.Time) error {
	q := store.New(tx)
	s, _, err := LoadSettings(ctx, tx)
	if err != nil {
		return err
	}
	done := map[uuid.UUID]Attribution{}
	for _, m := range fam {
		o, att, err := attributedOrder(ctx, q, m.OrderID)
		if errors.Is(err, pgx.ErrNoRows) {
			continue
		}
		if err != nil {
			return err
		}
		next := att
		if m.OrderID != focus || !keep {
			var orig *Attribution
			if p, ok := done[m.ParentID]; ok && follows(att, p) {
				orig = &p
			}
			if next, err = rejudge(ctx, q, s, o, att, orig, now); err != nil {
				return err
			}
		}
		done[m.OrderID] = next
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

// releasable xét đơn của ghi nhận đang giữ att để người bấm Cho tính. ErrInvalidTransition: đơn đổi có đơn gốc chưa được
// tính (xử lý ở đơn gốc), hoặc người mua đang là CTV mà màn chưa kịp báo.
func releasable(ctx context.Context, tx pgx.Tx, fam family, att Attribution) (judgement, error) {
	q := store.New(tx)
	if i := slices.IndexFunc(fam, func(m store.ExchangeFamiliesRow) bool { return m.OrderID == att.OrderID }); i >= 0 {
		orig, err := q.GetAttributionByOrder(ctx, fam[i].ParentID)
		switch {
		case errors.Is(err, pgx.ErrNoRows):
		case err != nil:
			return judgement{}, fmt.Errorf("đọc ghi nhận của đơn gốc: %w", err)
		case follows(att, orig) && orig.ReviewStatus != ReviewOK:
			return judgement{}, ErrInvalidTransition
		}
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
	if err == nil && j.status == ReviewRejected {
		return judgement{}, ErrInvalidTransition
	}
	return j, err
}
