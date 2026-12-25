package promotion

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/promotion/internal/store"
)

// Giới hạn của đợt mã (docs/plan/khuyen-mai.md, KM-1; đợt website có trần riêng maxWebBatchQuantity). Chèn theo lô 1.000
// (kế hoạch M2-14).
const (
	maxBatchQuantity = 20000
	maxTypedCodes    = 10000
	maxBatchUses     = 1000000 // số lần dùng của mỗi mã
	maxTakenCodes    = 20      // số mã trùng kê trong CodesTakenError
	batchChunk       = 1000
)

// CouponTemplate là điều khoản chung của mọi mã trong đợt (không gắn khách). MaxUses là số lần dùng của mỗi mã,
// 1–1.000.000; nil là 1. Đợt đọc từ database luôn có MaxUses.
type CouponTemplate struct {
	Name             string
	DiscountKind     string
	Value            int64
	MaxDiscount      *int64
	MinSubtotal      int64
	Channels         []string
	PerCustomerLimit *int32
	ValidFrom        time.Time
	ValidTo          time.Time
	MaxUses          *int32
}

// BatchInput là đợt mã mới: Quantity mã theo Template; BoundPhones khác rỗng thì đúng Quantity SĐT khác nhau, mỗi SĐT
// một mã gắn SĐT đó (Q11). Prefix (chữ hoa, số, tối đa 8) khác rỗng → mã "<Prefix>-<8 ký tự>". Codes khác rỗng: đợt
// gồm đúng các mã tự nhập này (tối đa 10.000), không kèm Prefix, BoundPhones; Quantity để 0 hoặc bằng số mã.
type BatchInput struct {
	Name        string
	Prefix      string
	Quantity    int
	Template    CouponTemplate
	BoundPhones []string
	Codes       []string
	Status      string // rỗng là StatusActive; StatusDisabled: mọi mã tắt theo đợt tới khi bật đợt
}

// Batch là một đợt mã đã tạo.
type Batch struct {
	ID        uuid.UUID
	Name      string
	Prefix    string
	Quantity  int
	Template  CouponTemplate
	CreatedBy uuid.UUID
	CreatedAt time.Time
	Purpose   string // PurposeManual, PurposeBirthday, PurposeImported (Task 197)
	Status    string // StatusActive, StatusDisabled (KM-2)
	Version   int64
}

// templateJSON là cột template của coupon_batches: khóa đúng tên cột của coupons (Q-X2).
type templateJSON struct {
	Name             string    `json:"name"`
	DiscountKind     string    `json:"discount_kind"`
	Value            int64     `json:"value"`
	MaxDiscount      *int64    `json:"max_discount"`
	MinSubtotal      int64     `json:"min_subtotal"`
	Channels         []string  `json:"channels"`
	PerCustomerLimit *int32    `json:"per_customer_limit"`
	ValidFrom        time.Time `json:"valid_from"`
	ValidTo          time.Time `json:"valid_to"`
	MaxUses          *int32    `json:"max_uses"`
}

// CreateBatch tạo đợt mã in trong tx của bên gọi: ghi đợt rồi chèn mã theo lô 1.000 (ADR-46 nhóm 10: coupon_batches →
// coupons); mã sinh trùng mã có sẵn thì chỉ mã đó được sinh lại, tối đa 5 lần mỗi mã. Mã tự nhập trùng nhau hay trùng mã
// có sẵn (không phân biệt hoa thường) → *CodesTakenError, bên gọi phải lùi tx. Đầu vào sai → ErrInvalidInput; SĐT sai →
// customer.ErrInvalidPhone (lỗi không nêu số).
func (w Writer) CreateBatch(ctx context.Context, tx pgx.Tx, a Actor, in BatchInput) (Batch, error) {
	tpl := in.Template
	tpl.Name = strings.TrimSpace(tpl.Name)
	tpl.Channels = channelsOrEmpty(tpl.Channels)
	tpl.MaxUses = usesOrOne(tpl.MaxUses)
	name := strings.TrimSpace(in.Name)
	if len(in.Codes) > 0 {
		if err := checkTypedCodes(in); err != nil {
			return Batch{}, err
		}
		in.Quantity = len(in.Codes)
	}
	status := cmp.Or(in.Status, StatusActive)
	if err := validateTerms(tpl.coupon(status)); err != nil {
		return Batch{}, err
	}
	switch {
	case !validName(name):
		return Batch{}, fmt.Errorf("tên đợt mã: %w", ErrInvalidInput)
	case !prefixPattern.MatchString(in.Prefix):
		return Batch{}, fmt.Errorf("tiền tố đợt mã: %w", ErrInvalidInput)
	case in.Quantity < 1 || in.Quantity > maxBatchQuantity:
		return Batch{}, fmt.Errorf("số lượng mã: %w", ErrInvalidInput)
	case *tpl.MaxUses > maxBatchUses:
		return Batch{}, fmt.Errorf("số lần dùng của mỗi mã: %w", ErrInvalidInput)
	}
	phones, err := batchPhones(in)
	if err != nil {
		return Batch{}, err
	}
	raw, err := json.Marshal(templateJSON(tpl))
	if err != nil {
		return Batch{}, fmt.Errorf("ghi mẫu đợt mã: %w", err)
	}
	var maxDiscount pgtype.Int8
	var perCustomer pgtype.Int4
	if tpl.MaxDiscount != nil {
		maxDiscount = pgtype.Int8{Int64: *tpl.MaxDiscount, Valid: true}
	}
	if tpl.PerCustomerLimit != nil {
		perCustomer = pgtype.Int4{Int32: *tpl.PerCustomerLimit, Valid: true}
	}
	q := store.New(tx)
	row, err := q.InsertBatch(ctx, store.InsertBatchParams{
		Name: name, CodePrefix: in.Prefix, Quantity: int32(in.Quantity), Template: raw,
		CreatedBy: a.UserID, Status: status, ValidFrom: tpl.ValidFrom, ValidTo: tpl.ValidTo,
	})
	if err != nil {
		return Batch{}, fmt.Errorf("ghi đợt mã: %w", err)
	}
	p := store.InsertCouponsBulkParams{
		BatchID: row.ID, Name: tpl.Name, DiscountKind: tpl.DiscountKind, Value: tpl.Value,
		MaxDiscount: maxDiscount, MinSubtotal: tpl.MinSubtotal, Channels: tpl.Channels,
		PerCustomerLimit: perCustomer, ValidFrom: tpl.ValidFrom, ValidTo: tpl.ValidTo,
		CreatedBy: a.UserID, MaxUses: *tpl.MaxUses, Status: status,
	}
	if len(in.Codes) > 0 {
		err = insertTypedCodes(ctx, q, in.Codes, p)
	} else {
		err = w.insertBatchCoupons(ctx, q, in.Prefix, phones, p)
	}
	if err != nil {
		return Batch{}, err
	}
	b, err := batchFrom(store.GetBatchRow(row))
	if err != nil {
		return Batch{}, err
	}
	return b, w.signal(ctx, tx, a.TenantID, "coupon_batch", b.ID)
}

// coupon là điều khoản của mẫu dưới dạng một mã ở trạng thái status, để dùng chung luật kiểm với mã lẻ.
func (t CouponTemplate) coupon(status string) Coupon {
	return Coupon{
		Name: t.Name, DiscountKind: t.DiscountKind, Value: t.Value, MaxDiscount: t.MaxDiscount,
		MinSubtotal: t.MinSubtotal, Channels: t.Channels, MaxUses: t.MaxUses, PerCustomerLimit: t.PerCustomerLimit,
		ValidFrom: t.ValidFrom, ValidTo: t.ValidTo, Status: status,
	}
}

// usesOrOne trả số lần dùng của mỗi mã; nil (template ghi trước KM-1, website) là 1.
func usesOrOne(n *int32) *int32 {
	if n == nil {
		return new(int32(1))
	}
	return n
}

// checkTypedCodes kiểm danh sách mã tự nhập in.Codes: số mã, dạng mã, không kèm tiền tố hay SĐT; trùng nhau →
// *CodesTakenError.
func checkTypedCodes(in BatchInput) error {
	if len(in.Codes) > maxTypedCodes || in.Prefix != "" || len(in.BoundPhones) > 0 ||
		(in.Quantity != 0 && in.Quantity != len(in.Codes)) {
		return fmt.Errorf("danh sách mã tự nhập: %w", ErrInvalidInput)
	}
	times := make(map[string]int, len(in.Codes))
	var dup []string
	for _, c := range in.Codes {
		if !codePattern.MatchString(c) {
			return fmt.Errorf("mã tự nhập: %w", ErrInvalidInput)
		}
		key := strings.ToUpper(c)
		if times[key]++; times[key] == 2 {
			dup = append(dup, c)
		}
	}
	return codesTaken(dup)
}

// codesTaken trả *CodesTakenError kê tối đa maxTakenCodes mã; không mã nào → nil.
func codesTaken(codes []string) error {
	if len(codes) == 0 {
		return nil
	}
	return &CodesTakenError{Codes: codes[:min(len(codes), maxTakenCodes)]}
}

// insertTypedCodes chèn đúng các mã codes (đã kiểm, không trùng nhau) theo lô, thứ tự chữ để hai danh sách lưu cùng lúc
// không khóa chéo nhau; mã nào đã có → *CodesTakenError theo thứ tự nhập.
func insertTypedCodes(ctx context.Context, q *store.Queries, codes []string, p store.InsertCouponsBulkParams) error {
	sorted := slices.Clone(codes)
	slices.SortFunc(sorted, func(a, b string) int { return strings.Compare(strings.ToUpper(a), strings.ToUpper(b)) })
	done := make(map[string]bool, len(codes))
	for chunk := range slices.Chunk(sorted, batchChunk) {
		p.Codes, p.Phones = chunk, make([]string, len(chunk))
		inserted, err := q.InsertCouponsBulk(ctx, p)
		if err != nil {
			return fmt.Errorf("ghi mã tự nhập: %w", err)
		}
		for _, c := range inserted {
			done[c] = true
		}
	}
	var taken []string
	for _, c := range codes {
		if !done[c] {
			taken = append(taken, c)
		}
	}
	return codesTaken(taken)
}

// batchPhones trả SĐT (dạng +84…) của từng mã trong đợt; đợt không gắn SĐT → Quantity chuỗi rỗng.
func batchPhones(in BatchInput) ([]string, error) {
	if len(in.BoundPhones) == 0 {
		return make([]string, in.Quantity), nil
	}
	if len(in.BoundPhones) != in.Quantity {
		return nil, fmt.Errorf("số SĐT khác số lượng mã: %w", ErrInvalidInput)
	}
	out := make([]string, 0, len(in.BoundPhones))
	seen := make(map[string]bool, len(in.BoundPhones))
	for _, raw := range in.BoundPhones {
		p, err := customer.NormalizePhone(raw)
		if err != nil {
			return nil, fmt.Errorf("SĐT của đợt mã: %w", err)
		}
		if seen[string(p)] {
			return nil, fmt.Errorf("SĐT trùng trong đợt mã: %w", ErrInvalidInput)
		}
		seen[string(p)] = true
		out = append(out, string(p))
	}
	return out, nil
}

// insertBatchCoupons chèn một mã cho mỗi phần tử của phones (rỗng: không gắn SĐT). Mỗi vòng sinh mã cho các phần tử
// chưa có mã rồi chèn theo lô; mã trùng (trong vòng hay với mã có sẵn) để lại cho vòng sau; tối đa codeAttempts vòng.
func (w Writer) insertBatchCoupons(ctx context.Context, q *store.Queries, prefix string, phones []string,
	p store.InsertCouponsBulkParams,
) error {
	pending := phones
	for range codeAttempts {
		if len(pending) == 0 {
			return nil
		}
		var err error
		if pending, err = w.insertRound(ctx, q, prefix, pending, p); err != nil {
			return err
		}
	}
	if len(pending) > 0 {
		return errCodeSpace
	}
	return nil
}

// insertRound sinh một mã cho mỗi phần tử của pending, chèn theo lô batchChunk; trả các phần tử chưa có mã (mã sinh
// trùng trong vòng hay trùng mã có sẵn).
func (w Writer) insertRound(ctx context.Context, q *store.Queries, prefix string, pending []string,
	p store.InsertCouponsBulkParams,
) (retry []string, err error) {
	byCode := make(map[string]string, len(pending)) // mã viết hoa → SĐT (so như citext)
	codes, codePhones := make([]string, 0, len(pending)), make([]string, 0, len(pending))
	for _, phone := range pending {
		code, err := w.generate(prefix)
		if err != nil {
			return nil, err
		}
		key := strings.ToUpper(code)
		if _, dup := byCode[key]; dup {
			retry = append(retry, phone)
			continue
		}
		byCode[key] = phone
		codes, codePhones = append(codes, code), append(codePhones, phone)
	}
	for start := 0; start < len(codes); start += batchChunk {
		end := min(start+batchChunk, len(codes))
		p.Codes, p.Phones = codes[start:end], codePhones[start:end]
		inserted, err := q.InsertCouponsBulk(ctx, p)
		if err != nil {
			return nil, fmt.Errorf("ghi mã của đợt: %w", err)
		}
		for _, c := range inserted {
			delete(byCode, strings.ToUpper(c))
		}
	}
	for _, phone := range byCode { // trùng mã có sẵn: sinh lại vòng sau
		retry = append(retry, phone)
	}
	return retry, nil
}

// GetBatch đọc đợt mã id; không có → ErrNotFound.
func GetBatch(ctx context.Context, tx pgx.Tx, id uuid.UUID) (Batch, error) {
	row, err := store.New(tx).GetBatch(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return Batch{}, ErrNotFound
	}
	if err != nil {
		return Batch{}, fmt.Errorf("đọc đợt mã: %w", err)
	}
	return batchFrom(row)
}

func batchFrom(r store.GetBatchRow) (Batch, error) {
	var t templateJSON
	if err := json.Unmarshal(r.Template, &t); err != nil {
		return Batch{}, fmt.Errorf("đọc mẫu đợt mã: %w", err)
	}
	t.MaxUses = usesOrOne(t.MaxUses)
	return Batch{
		ID: r.ID, Name: r.Name, Prefix: r.CodePrefix, Quantity: int(r.Quantity), Template: CouponTemplate(t),
		CreatedBy: r.CreatedBy, CreatedAt: r.CreatedAt, Purpose: r.Purpose,
		Status: r.Status, Version: r.Version,
	}, nil
}
