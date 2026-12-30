package httpapi

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/db"
)

// Chuyển khoản QR của đơn web (TT-4): mở lượt lúc tạo đơn, website hỏi lại lượt.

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
			return order.ErrNotFound //nolint:wrapcheck // sentinel của order
		}
		return err //nolint:wrapcheck // cash đã bọc
	}); err != nil {
		return nil, fmt.Errorf("đọc lượt thanh toán của đơn web: %w", err)
	}
	return new(webPaymentOut(*v)), nil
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
