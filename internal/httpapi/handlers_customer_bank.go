package httpapi

import (
	"context"
	"errors"
	"net/http"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/queue"
)

// Tài khoản ngân hàng nhận tiền hoàn của khách (migration 0916). cash không nhập customer: danh sách nghĩa vụ hoàn và
// lần chi ghép hai module ở đây.

// bankWriter là đường ghi của customer kèm khóa mã hóa trường (FIELD_ENC_KEYS, cùng bộ khóa với kênh, CTV).
func (h *handler) bankWriter() customer.Writer {
	return customer.Writer{Events: h.d.Events, Queue: queue.NewQueue(), Realtime: h.d.Realtime, Keys: h.d.ChannelKeys}
}

func bankAccountOut(b customer.BankAccount) gen.CustomerBankAccount {
	return gen.CustomerBankAccount{
		BankBin: b.BankBIN, BankName: b.BankName, BankLast4: b.Last4, AccountHolder: string(b.Holder), SavedAt: b.SavedAt,
	}
}

// putBankAccount lưu tài khoản của khách id; customer ghi audit (chỉ tên trường) trong cùng transaction.
func (h *handler) putBankAccount(ctx context.Context, id uuid.UUID, req *gen.CustomerBankAccountInput) (*gen.CustomerBankAccount, error) {
	w := h.bankWriter()
	in := customer.BankAccountInput{BankBIN: req.BankBin, BankName: req.BankName, Number: req.BankAccount, Holder: req.AccountHolder}
	out, err := h.refusableWrite(ctx, http.StatusOK, isCustomerRefusal, "lưu tài khoản của khách",
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			b, err := w.SaveBankAccount(ctx, tx, id, in, careStaff(ctx, u), h.now())
			if err != nil {
				return nil, err //nolint:wrapcheck // sentinel của customer
			}
			body := bankAccountOut(b)
			return &body, nil
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.CustomerBankAccount), nil //nolint:forcetypeassert // fn trên trả *gen.CustomerBankAccount
}

// PutCustomerBankAccount (PUT /api/v1/customers/{id}/bank-account, customer.write).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) PutCustomerBankAccount(ctx context.Context, req *gen.CustomerBankAccountInput, params gen.PutCustomerBankAccountParams) (gen.PutCustomerBankAccountRes, error) {
	return h.putBankAccount(ctx, params.ID, req)
}

// PutRefundCustomerBankAccount (PUT /api/v1/refund-obligations/customers/{id}/bank-account, cash.refunds.record): cùng
// việc với PutCustomerBankAccount cho người ghi hoàn tiền; guard chỉ nhận một quyền mỗi route nên "quyền này hoặc quyền
// kia" là hai route.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) PutRefundCustomerBankAccount(ctx context.Context, req *gen.CustomerBankAccountInput, params gen.PutRefundCustomerBankAccountParams) (gen.PutRefundCustomerBankAccountRes, error) {
	return h.putBankAccount(ctx, params.ID, req)
}

// RevealCustomerBankAccount (POST /api/v1/customers/{id}/bank-account/reveal, cash.refunds.record, no-replay): trả số
// tài khoản đầy đủ một lần; customer ghi audit customer.bank_account.revealed.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) RevealCustomerBankAccount(ctx context.Context, params gen.RevealCustomerBankAccountParams) (gen.RevealCustomerBankAccountRes, error) {
	w := h.bankWriter()
	out, err := h.refusableWrite(ctx, http.StatusOK, isCustomerRefusal, "xem số tài khoản của khách",
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			b, number, err := w.RevealBankAccount(ctx, tx, params.ID, careStaff(ctx, u))
			if err != nil {
				return nil, err //nolint:wrapcheck // sentinel của customer
			}
			return &gen.CustomerBankAccountFull{
				BankBin: b.BankBIN, BankName: b.BankName, BankLast4: b.Last4, AccountHolder: string(b.Holder), SavedAt: b.SavedAt,
				BankAccount: number,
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

// refundAccount khóa khách của nghĩa vụ obligationID (ADR-46 nhóm 5, trước đơn và nghĩa vụ) và trả tài khoản nhận tiền hoàn
// đang lưu để chụp vào phiếu chi; khách chưa có tài khoản → nil.
func (h *handler) refundAccount(ctx context.Context, tx pgx.Tx, obligationID uuid.UUID) (*cash.RefundAccount, error) {
	cust, err := h.d.Cash.RefundCustomer(ctx, tx, obligationID)
	if err != nil {
		return nil, err //nolint:wrapcheck // sentinel của cash
	}
	b, err := customer.LockBankAccount(ctx, tx, cust)
	if errors.Is(err, customer.ErrNotFound) || (err == nil && b == nil) {
		return nil, nil //nolint:nilnil // không có tài khoản: chi như trước
	}
	if err != nil {
		return nil, err //nolint:wrapcheck // customer đã bọc
	}
	return &cash.RefundAccount{
		AccountID: b.ID, BankBIN: b.BankBIN, BankName: b.BankName, Holder: string(b.Holder), Last4: b.Last4,
	}, nil
}
