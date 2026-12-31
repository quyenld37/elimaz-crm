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
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// Gọi nhà cung cấp thanh toán theo lệnh của nhân viên (TT-6): kiểm kết nối (việc nền), hỏi lại cho một đơn, tải giao dịch theo
// khoảng ngày. Hai lệnh sau gọi mạng TRƯỚC, ngoài transaction (cash tự ghi từng giao dịch trong transaction riêng, chống ghi
// trùng), rồi mới mở WriteTx để ghi audit và lưu câu trả lời. Audit không có khóa, số tài khoản, nội dung chuyển khoản.

// CheckPaymentAccount (POST /api/v1/payment-accounts/{id}/check): ghi lệnh kiểm kết nối, trả 202 {jobId}; kết quả vào
// lastCheckResult của tài khoản.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CheckPaymentAccount(ctx context.Context, params gen.CheckPaymentAccountParams) (gen.CheckPaymentAccountRes, error) {
	if h.d.Cash == nil {
		return nil, errNoCash
	}
	out, err := h.refusableWrite(ctx, http.StatusAccepted, isCashRefusal, "kiểm kết nối tài khoản nhận tiền",
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			job, err := h.d.Cash.CheckProviderAccount(ctx, tx, u.TenantID, params.ID)
			if err != nil {
				return nil, err //nolint:wrapcheck // sentinel của cash
			}
			return &gen.JobAccepted{JobId: job}, h.audit(ctx, tx, u, "cash.payment_account.check", entityPaymentAccount, params.ID, nil,
				map[string]any{"jobId": job.String()})
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.JobAccepted), nil //nolint:forcetypeassert // change trên trả *gen.JobAccepted
}

// RecheckOrderPayment (POST /api/v1/orders/{id}/payment-recheck): hỏi nhà cung cấp ngay cho lượt mới nhất của đơn.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) RecheckOrderPayment(ctx context.Context, params gen.RecheckOrderPaymentParams) (gen.RecheckOrderPaymentRes, error) {
	return h.bankSync(ctx, "hỏi lại thanh toán của đơn", "order.payment_recheck", "", "order", params.ID, nil,
		func(ctx context.Context, tenantID uuid.UUID) (cash.SyncResult, error) {
			return h.d.Cash.RecheckOrder(ctx, tenantID, params.ID)
		})
}

// PullBankTransactions (POST /api/v1/bank-transactions/pull): tải giao dịch tiền vào từ đầu ngày from tới hết ngày to, giờ
// Việt Nam.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) PullBankTransactions(ctx context.Context, req *gen.PullBankTransactionsRequest, _ gen.PullBankTransactionsParams) (gen.PullBankTransactionsRes, error) {
	day := func(d time.Time) time.Time { return time.Date(d.Year(), d.Month(), d.Day(), 0, 0, 0, 0, vnZone()) }
	from, to := day(req.From), day(req.To).AddDate(0, 0, 1).Add(-time.Second)
	audit := map[string]any{"from": req.From.Format(time.DateOnly), "to": req.To.Format(time.DateOnly)}
	return h.bankSync(ctx, "tải giao dịch ngân hàng", "cash.bank_transactions.pull", "cash.bank_transactions.pull_failed",
		"cash.bank_transactions", uuid.Nil, audit,
		func(ctx context.Context, tenantID uuid.UUID) (cash.SyncResult, error) {
			return h.d.Cash.PullBank(ctx, tenantID, from, to)
		})
}

// bankSync chạy run (gọi nhà cung cấp, ghi giao dịch) ngoài transaction rồi ghi audit action và lưu câu trả lời trong WriteTx.
// Lỗi nghiệp vụ của run (nhà cung cấp chưa gọi được, khoảng ngày sai, đơn không có lượt) là câu trả lời không lưu: gửi lại
// cùng khóa thì hỏi lại. Route có mã đơn: xét phạm vi xem đơn trước khi gọi mạng. failAction khác rỗng: run đã gọi nhà cung
// cấp mà lỗi (có thể đã ghi được một phần giao dịch) thì ghi audit failAction trong transaction riêng, để biết ai đã bấm.
func (h *handler) bankSync(ctx context.Context, what, action, failAction, entityType string, entityID uuid.UUID, after map[string]any,
	run func(ctx context.Context, tenantID uuid.UUID) (cash.SyncResult, error),
) (*gen.BankSyncResult, error) {
	u, ok := authUser(ctx)
	switch {
	case !ok:
		return nil, errNoAuthUser
	case h.d.Cash == nil:
		return nil, errNoCash
	}
	var res cash.SyncResult
	runErr := tenancy.WithTenant(ctx, h.d.DB, u.TenantID, func(tx pgx.Tx) error { return checkOrderScope(ctx, tx) }, db.TxAPIRead)
	if runErr != nil {
		runErr = fmt.Errorf("xét phạm vi xem đơn trước khi hỏi nhà cung cấp: %w", runErr)
	} else if res, runErr = run(ctx, u.TenantID); runErr != nil {
		if failAction != "" && !errors.Is(runErr, cash.ErrPullRange) {
			runErr = errors.Join(runErr, tenancy.WithTenant(ctx, h.d.DB, u.TenantID, func(tx pgx.Tx) error {
				return h.audit(ctx, tx, u, failAction, entityType, entityID, nil, syncAudit(res, after))
			}, db.TxAPI))
		}
		runErr = fmt.Errorf("%s: %w", what, runErr)
	}
	out, err := h.refusableWrite(ctx, http.StatusOK, isBankSyncRefusal, what, func(tx pgx.Tx, u identity.AuthUser) (any, error) {
		if runErr != nil {
			return nil, runErr
		}
		// Số giao dịch không vượt int32: một lần hỏi tối đa 10.000 dòng (trần trang của lớp nối).
		return &gen.BankSyncResult{Added: int32(res.Added), Skipped: int32(res.Skipped)}, //nolint:gosec // xem dòng trên
			h.audit(ctx, tx, u, action, entityType, entityID, nil, syncAudit(res, after))
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.BankSyncResult), nil //nolint:forcetypeassert // change trên trả *gen.BankSyncResult
}

// syncAudit: số giao dịch đã ghi, đã bỏ qua và các ô của lệnh; không có khóa, số tài khoản, nội dung chuyển khoản.
func syncAudit(res cash.SyncResult, extra map[string]any) map[string]any {
	entry := map[string]any{"added": res.Added, "skipped": res.Skipped}
	for k, v := range extra {
		entry[k] = v
	}
	return entry
}

// isBankSyncRefusal: lỗi nghiệp vụ của lệnh hỏi nhà cung cấp, không lưu vào khóa chống trùng.
func isBankSyncRefusal(err error) bool {
	return errors.Is(err, errOrderHidden) || isCashRefusal(err)
}
