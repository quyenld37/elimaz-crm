package httpapi

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/conversation"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/queue"
)

// Tài khoản ngân hàng nhận tiền hoàn của khách (migration 0916). cash không nhập customer: danh sách nghĩa vụ hoàn và
// lần chi ghép hai module ở đây.

// Thân của hai route lưu tài khoản có số tài khoản đầy đủ: mã băm thân lưu cùng khóa chống trùng được bọc HMAC
// (requestHash), để bản sao database không dò lại được số từ mã băm.
const (
	opPutCustomerBankAccount = "putCustomerBankAccount"
	opPutRefundBankAccount   = "putRefundBankAccount"
)

// bankWriter là đường ghi của customer kèm khóa mã hóa trường (FIELD_ENC_KEYS, cùng bộ khóa với kênh, CTV).
func (h *handler) bankWriter() customer.Writer {
	return customer.Writer{Events: h.d.Events, Queue: queue.NewQueue(), Realtime: h.d.Realtime, Keys: h.d.ChannelKeys}
}

func bankAccountOut(b customer.BankAccount) gen.CustomerBankAccount {
	return gen.CustomerBankAccount{
		ID: b.ID, BankBin: b.BankBIN, BankName: b.BankName, BankLast4: b.Last4, AccountHolder: string(b.Holder),
		SavedAt: b.SavedAt,
	}
}

// saveBankAccount lưu tài khoản req cho khách customerID trong tx của bên gọi và trả thân dạng che; customer ghi audit
// (chỉ tên trường).
func (h *handler) saveBankAccount(ctx context.Context, tx pgx.Tx, customerID uuid.UUID, req *gen.CustomerBankAccountInput,
	u identity.AuthUser,
) (any, error) {
	in := customer.BankAccountInput{BankBIN: req.BankBin, BankName: req.BankName, Number: req.BankAccount, Holder: req.AccountHolder}
	b, err := h.bankWriter().SaveBankAccount(ctx, tx, customerID, in, careStaff(ctx, u), h.now())
	if err != nil {
		return nil, err //nolint:wrapcheck // sentinel của customer
	}
	body := bankAccountOut(b)
	return &body, nil
}

// isRefundBankRefusal: lỗi nghiệp vụ của đường tài khoản đi theo khoản hoàn, từ cash (khoản hoàn) hoặc customer (hồ sơ).
func isRefundBankRefusal(err error) bool { return isCashRefusal(err) || isCustomerRefusal(err) }

// GetCustomerBankAccount (GET /api/v1/customers/{id}/bank-account, customer.detail): tài khoản nhận tiền hoàn dạng che để
// hiện trong hồ sơ khách. Hồ sơ gốc đã xóa hay "Khách lẻ" → storable false, không kèm tài khoản (như danh sách hoàn).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetCustomerBankAccount(ctx context.Context, params gen.GetCustomerBankAccountParams) (gen.GetCustomerBankAccountRes, error) {
	out := &gen.CustomerBankAccountSlot{}
	err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		slots, err := customer.BankAccountsOf(ctx, tx, []uuid.UUID{params.ID})
		if err != nil {
			return err //nolint:wrapcheck // customer đã bọc
		}
		slot, ok := slots[params.ID]
		if !ok {
			return customer.ErrNotFound
		}
		*out = gen.CustomerBankAccountSlot{Storable: slot.Storable}
		if slot.Storable && slot.Account != nil {
			out.BankAccount = gen.NewOptCustomerBankAccount(bankAccountOut(*slot.Account))
		}
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("tài khoản nhận hoàn của khách: %w", err)
	}
	return out, nil
}

// PutCustomerBankAccount (PUT /api/v1/customers/{id}/bank-account, customer.write): người sửa hồ sơ khách lưu tài khoản
// nhận tiền hoàn; customer ghi audit (chỉ tên trường) trong cùng transaction.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) PutCustomerBankAccount(ctx context.Context, req *gen.CustomerBankAccountInput, params gen.PutCustomerBankAccountParams) (gen.PutCustomerBankAccountRes, error) {
	out, err := h.refusableWrite(ctx, http.StatusOK, isCustomerRefusal, "lưu tài khoản của khách",
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			return h.saveBankAccount(ctx, tx, params.ID, req, u)
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.CustomerBankAccount), nil //nolint:forcetypeassert // fn trên trả *gen.CustomerBankAccount
}

// refundBankWrite chạy change với khách của khoản hoàn đang mở id: khoản phải thuộc người bán mặc định (cashSellerOwns) và
// qua giới hạn xem đơn (orderRoutes: refRefund), khách do máy chủ lấy từ đơn. Người ghi hoàn tiền vì vậy chỉ chạm được
// tài khoản của khách đang có khoản phải hoàn mà mình thấy, không chạm được khách bất kỳ.
func (h *handler) refundBankWrite(ctx context.Context, what string, id uuid.UUID,
	change func(tx pgx.Tx, u identity.AuthUser, customerID uuid.UUID) (any, error),
) (any, error) {
	if h.d.Cash == nil {
		return nil, errNoCash
	}
	return h.refusableWrite(ctx, http.StatusOK, isRefundBankRefusal, what, func(tx pgx.Tx, u identity.AuthUser) (any, error) {
		if err := cashSellerOwns(ctx, tx, cash.ScopeRefundObligation, id); err != nil {
			return nil, err
		}
		cust, err := h.d.Cash.OpenRefundCustomer(ctx, tx, id)
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của cash
		}
		return change(tx, u, cust)
	})
}

// PutRefundBankAccount (PUT /api/v1/refund-obligations/{id}/bank-account, cash.refunds.record): người ghi hoàn tiền lưu
// tài khoản cho khách của khoản hoàn đang mở id. guard chỉ nhận một quyền mỗi route nên "customer.write hoặc
// cash.refunds.record" là hai route; route này đi theo khoản hoàn để có kiểm theo đối tượng.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) PutRefundBankAccount(ctx context.Context, req *gen.CustomerBankAccountInput, params gen.PutRefundBankAccountParams) (gen.PutRefundBankAccountRes, error) {
	out, err := h.refundBankWrite(ctx, "lưu tài khoản nhận hoàn", params.ID,
		func(tx pgx.Tx, u identity.AuthUser, customerID uuid.UUID) (any, error) {
			return h.saveBankAccount(ctx, tx, customerID, req, u)
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.CustomerBankAccount), nil //nolint:forcetypeassert // fn trên trả *gen.CustomerBankAccount
}

// RevealRefundBankAccount (POST /api/v1/refund-obligations/{id}/bank-account/reveal, cash.refunds.record, no-replay):
// trả số tài khoản đầy đủ của khách của khoản hoàn đang mở id một lần; customer ghi audit customer.bank_account.revealed.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) RevealRefundBankAccount(ctx context.Context, params gen.RevealRefundBankAccountParams) (gen.RevealRefundBankAccountRes, error) {
	w := h.bankWriter()
	out, err := h.refundBankWrite(ctx, "xem số tài khoản nhận hoàn", params.ID,
		func(tx pgx.Tx, u identity.AuthUser, customerID uuid.UUID) (any, error) {
			b, number, err := w.RevealBankAccount(ctx, tx, customerID, careStaff(ctx, u))
			if err != nil {
				return nil, err //nolint:wrapcheck // sentinel của customer
			}
			return &gen.CustomerBankAccountFull{
				ID: b.ID, BankBin: b.BankBIN, BankName: b.BankName, BankLast4: b.Last4, AccountHolder: string(b.Holder),
				SavedAt: b.SavedAt, BankAccount: number,
			}, nil
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.CustomerBankAccountFull), nil //nolint:forcetypeassert // fn trên trả *gen.CustomerBankAccountFull
}

// attachBankAccounts gắn hồ sơ gốc và tài khoản (dạng che) của khách vào từng nghĩa vụ trong page, một câu cho cả trang.
// Hồ sơ đã xóa hay "Khách lẻ" thì không có customerId: màn hình không mời lưu tài khoản.
func attachBankAccounts(ctx context.Context, tx pgx.Tx, items []cash.RefundObligation, page []gen.RefundObligation) error {
	ids := make([]uuid.UUID, 0, len(items))
	for _, r := range items {
		if r.CustomerID != nil {
			ids = append(ids, *r.CustomerID)
		}
	}
	slots, err := customer.BankAccountsOf(ctx, tx, ids)
	if err != nil {
		return err //nolint:wrapcheck // customer đã bọc
	}
	for i, r := range items {
		if r.CustomerID == nil {
			continue
		}
		slot, ok := slots[*r.CustomerID]
		if !ok || !slot.Storable {
			continue
		}
		page[i].CustomerId = gen.NewOptUUID(slot.RootID)
		if slot.Account != nil {
			page[i].BankAccount = gen.NewOptCustomerBankAccount(bankAccountOut(*slot.Account))
		}
	}
	return nil
}

// attachAccountAsks gắn cuộc chat để nhắn xin tài khoản và mốc đã nhắn xin vào các nghĩa vụ đang mở mà khách còn lưu
// được tài khoản nhưng chưa có (page đã qua attachBankAccounts), một lượt đọc cho cả trang. cash không nhập conversation:
// ghép ở đây. Cuộc chat theo Page u được đọc; mốc đã nhắn thì ai xem danh sách cũng thấy.
func attachAccountAsks(ctx context.Context, tx pgx.Tx, u identity.AuthUser, now time.Time, items []cash.RefundObligation,
	page []gen.RefundObligation,
) error {
	asks := make([]conversation.AccountAsk, 0, len(items))
	for i, r := range items {
		root, ok := page[i].CustomerId.Get()
		if !ok || r.Status != cash.RefundOpen || page[i].BankAccount.Set {
			continue
		}
		asks = append(asks, conversation.AccountAsk{Key: r.ID, Root: root, OrderCode: r.OrderCode, Since: r.CreatedAt})
	}
	states, err := conversation.AccountAsks(ctx, tx, u, asks, now)
	if err != nil {
		return err //nolint:wrapcheck // conversation đã bọc
	}
	for i, r := range items {
		s, ok := states[r.ID]
		if !ok {
			continue
		}
		if s.Chat != nil {
			page[i].Chat = gen.NewOptCareChat(gen.CareChat{ID: s.Chat.ID, OpenUntil: optTime(s.Chat.OpenUntil)})
		}
		page[i].AccountAskedAt = optTime(s.AskedAt)
	}
	return nil
}

// refundAccount khóa khách của nghĩa vụ obligationID (ADR-46 nhóm 5, trước đơn và nghĩa vụ) và trả tài khoản nhận tiền hoàn
// đang lưu để chụp vào phiếu chi; khách chưa có tài khoản (hay hồ sơ đã xóa, "Khách lẻ") → nil. seen là mã bản tài khoản
// người ghi đã xem trên màn (nil: đã thấy "chưa có"): khác tài khoản vừa khóa → cash.ErrRefundAccountChanged, để phiếu
// chi không chép một tài khoản người ghi chưa hề thấy.
func (h *handler) refundAccount(ctx context.Context, tx pgx.Tx, obligationID uuid.UUID, seen *uuid.UUID) (*cash.RefundAccount, error) {
	cust, err := h.d.Cash.RefundCustomer(ctx, tx, obligationID)
	if err != nil {
		return nil, err //nolint:wrapcheck // sentinel của cash
	}
	b, err := customer.LockBankAccount(ctx, tx, cust)
	if errors.Is(err, customer.ErrNotFound) {
		b, err = nil, nil
	}
	if err != nil {
		return nil, err
	}
	if (b == nil) != (seen == nil) || (b != nil && b.ID != *seen) {
		return nil, cash.ErrRefundAccountChanged
	}
	if b == nil {
		return nil, nil //nolint:nilnil // không có tài khoản: chi như trước
	}
	return &cash.RefundAccount{
		AccountID: b.ID, BankBIN: b.BankBIN, BankName: b.BankName, Holder: string(b.Holder), Last4: b.Last4,
	}, nil
}
