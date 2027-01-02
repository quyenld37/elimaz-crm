package httpapi

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// Chuyển khoản QR của đơn web (TT-4): mở lượt lúc tạo đơn, website hỏi lại lượt; link nhân viên gửi khách (TT-8).

// opWebPaymentLink: đường dẫn có token của link, không vào dấu vết (hideSpanPath).
const opWebPaymentLink = "getWebPaymentLink"

// placeWebOrder tạo đơn web in và, khi khách chọn chuyển khoản, mở lượt thanh toán của nó, tất cả trong một savepoint: shop
// tắt chuyển khoản (cash.ErrPaymentMethodUnavailable) thì đơn cũng không còn. Đơn đã có của cùng mã ngoài → trả lại lượt mới
// nhất của đơn, không xét công tắc. Đơn 0đ không có gì để chuyển nên không có lượt.
func (h *handler) placeWebOrder(ctx context.Context, tx pgx.Tx, in order.WebOrderInput, a order.Actor,
) (res order.WebOrderResult, pay *cash.AttemptView, err error) {
	if h.d.Cash == nil && in.AwaitPayment {
		return res, nil, errNoCash
	}
	err = db.Savepoint(ctx, tx, func(sp pgx.Tx) error {
		pay = nil
		var err error
		if res, err = h.d.webOrders.Create(ctx, sp, in, a); err != nil {
			return err //nolint:wrapcheck // kiểu lỗi của order giữ nguyên để errors_web.go đổi mã
		}
		switch {
		case res.Replayed && h.d.Cash != nil:
			pay, err = h.d.Cash.LatestAttempt(ctx, sp, res.OrderID)
		case !res.Replayed && in.AwaitPayment && res.GrandTotal > 0:
			var v cash.AttemptView
			v, err = h.d.Cash.OpenAttempt(ctx, sp, a.TenantID,
				cash.OpenAttemptInput{OrderID: res.OrderID, Origin: cash.AttemptWebCheckout}, cash.Actor{Type: cash.ActorSystem})
			pay = &v
		}
		return err //nolint:wrapcheck // sentinel của cash
	})
	if err != nil {
		return order.WebOrderResult{}, nil, err //nolint:wrapcheck // như trên
	}
	return res, pay, nil
}

// GetWebOrderPayment (GET /api/v1/web/orders/{externalRef}/payment, web.orders.read): lượt mới nhất của đơn web; đơn của shop
// khác, đơn không có lượt → 404. Không có dữ liệu khách.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetWebOrderPayment(ctx context.Context, params gen.GetWebOrderPaymentParams) (gen.GetWebOrderPaymentRes, error) {
	if h.d.Cash == nil {
		return nil, errNoCash
	}
	var v *cash.AttemptView
	if err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		seller, err := catalog.DefaultSeller(ctx, tx)
		if err != nil {
			return fmt.Errorf("người bán của đơn web: %w", err)
		}
		id, err := order.WebOrderID(ctx, tx, seller, params.ExternalRef)
		if err != nil {
			return err //nolint:wrapcheck // sentinel của order
		}
		if v, err = h.d.Cash.LatestAttempt(ctx, tx, id); err == nil && v == nil {
			return order.ErrNotFound
		}
		return err //nolint:wrapcheck // cash đã bọc
	}); err != nil {
		return nil, fmt.Errorf("đọc lượt thanh toán của đơn web: %w", err)
	}
	return new(webPaymentOut(*v)), nil
}

// GetWebPaymentLink (GET /api/v1/web/payment-links/{token}, web.orders.read): lượt của link nhân viên gửi khách, kèm mã đơn.
// Token sai, của shop khác, link đã hủy → 404; link đã đóng của đơn đã gửi hãng hay đã đủ tiền → 200 kèm closedReason. Không có dữ liệu khách, món hàng; token không vào lỗi, log, dấu vết.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetWebPaymentLink(ctx context.Context, params gen.GetWebPaymentLinkParams) (gen.GetWebPaymentLinkRes, error) {
	if h.d.Cash == nil {
		return nil, errNoCash
	}
	var (
		v    cash.AttemptView
		code string
	)
	if err := h.catalogRead(ctx, func(tx pgx.Tx) (err error) {
		if v, err = h.d.Cash.AttemptByLink(ctx, tx, logging.Secret(params.Token)); err != nil {
			return err //nolint:wrapcheck // sentinel của cash
		}
		seller, err := catalog.DefaultSeller(ctx, tx)
		if err != nil {
			return fmt.Errorf("người bán của đơn: %w", err)
		}
		codes, err := order.Codes(ctx, tx, seller, []uuid.UUID{v.OrderID})
		if code = codes[v.OrderID]; err == nil && code == "" {
			return order.ErrNotFound
		}
		return err //nolint:wrapcheck // order đã bọc
	}); err != nil {
		return nil, fmt.Errorf("đọc link thanh toán: %w", err)
	}
	out := &gen.WebPaymentLink{OrderCode: code, Payment: webPaymentOut(v)}
	if v.CloseReason != "" {
		out.ClosedReason = gen.NewOptWebPaymentLinkClosedReason(gen.WebPaymentLinkClosedReason(v.CloseReason))
	}
	if v.Status != cash.AttemptPending && v.Status != cash.AttemptPaid {
		// Link đã đóng (đơn đã gửi hãng, hết hạn): không đưa chỗ chuyển tiền nữa, tiền chuyển vào lúc này chỉ thành việc Cần xử lý.
		p := &out.Payment
		p.QrPayload, p.BankBin, p.BankName, p.AccountNumber, p.AccountName = "", "", "", "", ""
	}
	return out, nil
}

func webPaymentOut(v cash.AttemptView) gen.WebOrderPayment {
	return gen.WebOrderPayment{
		Status: gen.PaymentAttemptStatus(v.Status), Amount: gen.Money(v.Amount), TransferCode: v.TransferCode,
		QrPayload: string(v.QRPayload), BankBin: v.BankBin, BankName: v.BankName, AccountNumber: string(v.AccountNumber),
		AccountName: v.AccountName, ExpiresAt: v.ExpiresAt, PaidAt: optTime(v.PaidAt),
	}
}

// paymentAttemptOut là lượt v cho màn nhân viên, now là giờ máy chủ.
func paymentAttemptOut(v cash.AttemptView, now time.Time) gen.PaymentAttempt {
	return gen.PaymentAttempt{
		ID: v.ID, Origin: gen.PaymentAttemptOrigin(v.Origin), Amount: gen.Money(v.Amount), TransferCode: v.TransferCode,
		QrPayload: string(v.QRPayload), BankName: v.BankName, AccountNumber: string(v.AccountNumber), AccountName: v.AccountName,
		Status: gen.PaymentAttemptStatus(v.Status), ExpiresAt: v.ExpiresAt, PaidAt: optTime(v.PaidAt), ServerNow: now.UTC(),
		Version: v.Version,
	}
}
