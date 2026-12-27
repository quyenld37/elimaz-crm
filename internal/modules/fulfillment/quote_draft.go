package fulfillment

import (
	"cmp"
	"context"
	"errors"
	"slices"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/fulfillment/internal/store"
	"elimaz.com.vn/crm/internal/modules/order"
)

// Báo phí cho đơn đang nhập, chưa lưu (PR 11): hỏi hãng ngay trong yêu cầu, không ghi gì. PrepareDraftQuotes đọc trong
// transaction ngắn, DraftQuotes.Run gọi hãng sau khi transaction đã đóng.

// DraftQuoteInput là đầu vào báo phí của đơn chưa lưu: chỉ mã tỉnh, xã, không tên, SĐT, số nhà. WeightGrams ≤ 0: cân mặc
// định × ItemCount. Options nil: tùy chọn mặc định của từng tài khoản.
type DraftQuoteInput struct {
	SellerID, WarehouseID                    uuid.UUID
	ProvinceCode, WardCode                   string
	ItemCount                                int
	WeightGrams, LengthCm, WidthCm, HeightCm int
	COD, DeclaredValue                       int64
	Options                                  *Options
}

// DraftQuotes là các tài khoản sẽ hỏi (khóa API đã giải mã, chỉ giữ trong một yêu cầu) và đầu vào của từng tài khoản.
type DraftQuotes struct {
	s            *Service
	validMinutes int
	targets      []draftTarget
}

type draftTarget struct {
	id          uuid.UUID
	name, key   string
	acc         Account
	in          QuoteInput
	unavailable bool
}

// PrepareDraftQuotes đọc tài khoản báo phí được của người bán ở kho in.WarehouseID, bảng địa giới và cài đặt trong tx của
// bên gọi (bên gọi đã kiểm fulfillment.quote ở kho đó). Tài khoản không giải được khóa → dòng unavailable.
func (s *Service) PrepareDraftQuotes(ctx context.Context, tx pgx.Tx, in DraftQuoteInput) (*DraftQuotes, error) {
	q := store.New(tx)
	o := order.Order{SellerID: in.SellerID, WarehouseID: in.WarehouseID}
	rows, err := s.quoteAccounts(ctx, q, o, nil)
	if err != nil {
		return nil, err
	}
	st, _, err := LoadSettings(ctx, tx)
	if err != nil {
		return nil, err
	}
	o.Items = []order.Item{{Qty: int32(min(max(in.ItemCount, 1), 1<<31-1))}} //nolint:gosec // đã chặn
	parcel := QuoteParcel(o, in.WeightGrams, in.DeclaredValue, st)
	parcel.LengthCm, parcel.WidthCm, parcel.HeightCm = in.LengthCm, in.WidthCm, in.HeightCm
	out := &DraftQuotes{s: s, validMinutes: st.QuoteValidMinutes, targets: make([]draftTarget, 0, len(rows))}
	for _, r := range rows {
		t := draftTarget{id: r.ID, name: r.Name, key: r.CarrierKey}
		row, err := getAccount(ctx, q, r.ID)
		if err != nil {
			return nil, err
		}
		accs := make([]Account, 1)
		accs[0], err = s.account(ctx, q, row)
		switch {
		case errors.Is(err, ErrKeysMissing), errors.Is(err, ErrCredentialsUnreadable):
			t.unavailable = true
			out.targets = append(out.targets, t)
			continue
		case err != nil:
			return nil, err
		}
		if err := s.attachLocations(ctx, tx, accs); err != nil {
			return nil, err
		}
		t.acc = accs[0]
		t.in = QuoteInput{
			From: t.acc.Pickup, To: Address{ProvinceCode: in.ProvinceCode, WardCode: in.WardCode}, Parcel: parcel,
			COD: in.COD, Options: requestOptions(in.Options, r.DefaultOptions).options(),
		}
		out.targets = append(out.targets, t)
	}
	return out, nil
}

// Run hỏi các hãng song song (mỗi hãng tối đa timeout, ≤ 0 → 10 s), ngoài transaction: ok theo phí tăng dần, rồi lỗi. Dòng
// không có QuoteID: chưa có đơn để gắn, gửi hãng phải so phí lại trên đơn đã lưu.
func (d *DraftQuotes) Run(ctx context.Context, timeout time.Duration) []QuoteRow {
	quotes := make([]FeeQuote, len(d.targets))
	var wg sync.WaitGroup
	for i, t := range d.targets {
		if !t.unavailable {
			wg.Go(func() { quotes[i] = d.s.QuoteNow(ctx, []Account{t.acc}, t.in, timeout)[0] })
		}
	}
	wg.Wait()
	limit := d.s.d.Now().UTC().Add(time.Duration(d.validMinutes) * time.Minute)
	var ok, bad []QuoteRow
	for i, t := range d.targets {
		row := QuoteRow{CarrierAccountID: t.id, AccountName: t.name, CarrierKey: t.key, Status: quoteStatusUnavailable}
		if code := quotes[i].ErrorCode; code != "" {
			row.Status, row.ErrorCode = quoteStatusError, code
		}
		if len(quotes[i].Results) == 0 {
			bad = append(bad, row)
			continue
		}
		for _, r := range quotes[i].Results {
			ok = append(ok, okDraftRow(row, r, limit))
		}
	}
	slices.SortStableFunc(ok, func(a, b QuoteRow) int { return cmp.Compare(*a.FeeTotal, *b.FeeTotal) })
	return append(ok, bad...)
}

// okDraftRow là dòng có phí của kết quả r; hạn là limit, sớm hơn khi hãng nói vậy.
func okDraftRow(row QuoteRow, r QuoteResult, limit time.Time) QuoteRow {
	row.Status, row.Service, row.ServiceName, row.FeeTotal, row.ValidUntil = quoteStatusOK, r.Service, r.ServiceName, &r.Total, &limit
	if r.ValidUntil != nil && r.ValidUntil.Before(limit) {
		until := r.ValidUntil.UTC()
		row.ValidUntil = &until
	}
	if r.ExpectedDays >= 0 {
		row.ExpectedDays = &r.ExpectedDays
	}
	if f := r.Breakdown["partial_delivery"]; f > 0 {
		row.PartialDeliveryFee = &f
	}
	return row
}
