package httpapi

import (
	"bytes"
	"context"
	"encoding/csv"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// Màn Xác nhận thanh toán (TT-7), quyền cash.payments.record: danh sách, số đếm, tệp xuất, và các lệnh xử lý tay một dòng Cần
// xử lý. Audit chỉ có mã, số tiền, tình trạng, cách đóng: không nội dung chuyển khoản, số tài khoản, tên người chuyển, ghi chú.

const entityBankTxn = "cash.bank_transaction"

// txnFilter dựng bộ lọc từ tham số: from, to là ngày theo giờ Việt Nam, to tính hết ngày.
func txnFilter(from, to gen.OptDate, amountFrom, amountTo gen.OptInt64, q, orderCode, account gen.OptString) cash.BankTxnFilter {
	day := func(d time.Time) time.Time { return time.Date(d.Year(), d.Month(), d.Day(), 0, 0, 0, 0, vnZone()) }
	f := cash.BankTxnFilter{
		Q: strings.TrimSpace(q.Or("")), OrderCode: strings.TrimSpace(orderCode.Or("")),
		Account: logging.Text(strings.TrimSpace(account.Or(""))),
	}
	if from.Set {
		f.From = new(day(from.Value))
	}
	if to.Set {
		f.To = new(day(to.Value).AddDate(0, 0, 1))
	}
	if amountFrom.Set {
		f.AmountFrom = new(amountFrom.Value)
	}
	if amountTo.Set {
		f.AmountTo = new(amountTo.Value)
	}
	return f
}

// txnCursor đọc tham số cursor ("<micro giây>.<mã dòng>"); không gửi → nil; sai dạng → cash.ErrInvalidInput.
func txnCursor(c gen.OptString) (*cash.BankTxnCursor, error) {
	if !c.Set {
		return nil, nil //nolint:nilnil // trang đầu
	}
	at, id, ok := strings.Cut(c.Value, ".")
	micro, errAt := strconv.ParseInt(at, 10, 64)
	rowID, errID := uuid.Parse(id)
	if !ok || errAt != nil || errID != nil {
		return nil, fmt.Errorf("%w: tham số cursor", cash.ErrInvalidInput)
	}
	return &cash.BankTxnCursor{At: time.UnixMicro(micro).UTC(), ID: rowID}, nil
}

func bankTxnOut(it cash.BankTxnItem, names map[uuid.UUID]string) gen.BankTransaction {
	out := gen.BankTransaction{ID: it.ID, Amount: gen.Money(it.Amount), State: gen.BankTransactionState(it.State), Version: it.Version}
	if it.OrderID != nil {
		out.OrderId, out.OrderCode = gen.NewOptUUID(*it.OrderID), gen.NewOptString(it.OrderCode)
		out.OrderCancelled = gen.NewOptBool(it.OrderCancelled)
		if it.RefundedBeforeReopen {
			out.RefundedBeforeReopen = gen.NewOptBool(true)
		}
		if it.RefundRemaining > 0 {
			out.RefundRemaining = gen.NewOptMoney(gen.Money(it.RefundRemaining))
		}
	}
	if it.Waiting {
		if it.ExpiresAt != nil {
			out.ExpiresAt = gen.NewOptDateTime(*it.ExpiresAt)
		}
		return out
	}
	out.OccurredAt, out.ProviderTxnId = gen.NewOptDateTime(it.At), gen.NewOptString(it.ProviderTxnID)
	out.Content = gen.NewOptString(string(it.Content))
	if it.PayerName != "" {
		out.PayerName = gen.NewOptString(string(it.PayerName))
	}
	if it.PayerAccount != "" {
		out.PayerAccount = gen.NewOptString(string(it.PayerAccount))
	}
	if it.Expected > 0 {
		out.Expected = gen.NewOptMoney(gen.Money(it.Expected))
	}
	if it.ReviewReason != "" {
		out.ReviewReason = gen.NewOptBankTransactionReviewReason(gen.BankTransactionReviewReason(it.ReviewReason))
	}
	if it.Resolution != "" {
		out.Resolution = gen.NewOptBankTransactionResolution(gen.BankTransactionResolution(it.Resolution))
	}
	if it.ResolvedBy != nil && names[*it.ResolvedBy] != "" {
		out.ConfirmedBy = gen.NewOptString(names[*it.ResolvedBy])
	}
	return out
}

func txnResolver(it cash.BankTxnItem) *uuid.UUID { return it.ResolvedBy }

// ListBankTransactions (GET /api/v1/bank-transactions).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListBankTransactions(ctx context.Context, params gen.ListBankTransactionsParams) (gen.ListBankTransactionsRes, error) {
	if h.d.Cash == nil {
		return nil, errNoCash
	}
	before, err := txnCursor(params.Cursor)
	if err != nil {
		return nil, fmt.Errorf("đọc giao dịch ngân hàng: %w", err)
	}
	f := txnFilter(params.From, params.To, params.AmountFrom, params.AmountTo, params.Q, params.OrderCode, params.Account)
	out := &gen.BankTransactionPage{}
	if err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		items, next, err := h.d.Cash.ListBankTxns(ctx, tx, string(params.Tab.Or(gen.ListBankTransactionsTabAll)), f, before, int(params.Limit.Or(0)))
		if err != nil {
			return err //nolint:wrapcheck // cash đã bọc
		}
		names, err := actorNamesOf(ctx, tx, items, txnResolver)
		if err != nil {
			return err
		}
		out.Items, out.NextCursor = make([]gen.BankTransaction, 0, len(items)), gen.OptString{}
		for _, it := range items {
			out.Items = append(out.Items, bankTxnOut(it, names))
		}
		if next != nil {
			out.NextCursor = gen.NewOptString(strconv.FormatInt(next.At.UnixMicro(), 10) + "." + next.ID.String())
		}
		return nil
	}); err != nil {
		return nil, fmt.Errorf("đọc giao dịch ngân hàng: %w", err)
	}
	return out, nil
}

// CountBankTransactions (GET /api/v1/bank-transactions/counts).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CountBankTransactions(ctx context.Context, params gen.CountBankTransactionsParams) (gen.CountBankTransactionsRes, error) {
	if h.d.Cash == nil {
		return nil, errNoCash
	}
	f := txnFilter(params.From, params.To, params.AmountFrom, params.AmountTo, params.Q, params.OrderCode, params.Account)
	var c cash.BankTxnCounts
	if err := h.catalogRead(ctx, func(tx pgx.Tx) (err error) {
		c, err = h.d.Cash.CountBankTxns(ctx, tx, f)
		return err //nolint:wrapcheck // cash đã bọc
	}); err != nil {
		return nil, fmt.Errorf("đếm giao dịch ngân hàng: %w", err)
	}
	return &gen.BankTransactionCounts{All: c.All, Waiting: c.Waiting, Paid: c.Paid, Review: c.Review}, nil
}

// GetPaymentConnectionStatus (GET /api/v1/payments/connection-status): không trả số tài khoản, khóa, tên nhà cung cấp.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetPaymentConnectionStatus(ctx context.Context) (gen.GetPaymentConnectionStatusRes, error) {
	if h.d.Cash == nil {
		return nil, errNoCash
	}
	var s cash.ConnectionStatus
	if err := h.catalogRead(ctx, func(tx pgx.Tx) (err error) {
		s, err = h.d.Cash.PaymentConnection(ctx, tx)
		return err //nolint:wrapcheck // cash đã bọc
	}); err != nil {
		return nil, fmt.Errorf("đọc tình trạng nối nhà cung cấp thanh toán: %w", err)
	}
	out := &gen.PaymentConnectionStatus{Connected: s.Connected}
	if s.Since != nil {
		out.Since = gen.NewOptDateTime(*s.Since)
	}
	if s.Cause != "" {
		out.Cause = gen.NewOptPaymentConnectionStatusCause(gen.PaymentConnectionStatusCause(s.Cause))
	}
	if s.LastTransactionAt != nil {
		out.LastTransactionAt = gen.NewOptDateTime(*s.LastTransactionAt)
	}
	return out, nil
}

// ExportBankTransactions (POST /api/v1/bank-transactions/export, no-replay): tệp CSV theo bộ lọc; audit
// cash.bank_transactions.export chỉ có số dòng và tab.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ExportBankTransactions(ctx context.Context, req *gen.BankTransactionExportRequest, _ gen.ExportBankTransactionsParams) (gen.ExportBankTransactionsRes, error) {
	if h.d.Cash == nil {
		return nil, errNoCash
	}
	money := func(m gen.OptMoney) gen.OptInt64 { return gen.OptInt64{Value: int64(m.Value), Set: m.Set} }
	f := txnFilter(req.From, req.To, money(req.AmountFrom), money(req.AmountTo), req.Q, req.OrderCode, req.Account)
	tab, now := string(req.Tab.Or(gen.BankTransactionExportRequestTabAll)), h.now()
	out, err := h.refusableWrite(ctx, http.StatusOK, isCashRefusal, "xuất giao dịch ngân hàng", func(tx pgx.Tx, u identity.AuthUser) (any, error) {
		items, err := h.d.Cash.ExportBankTxns(ctx, tx, tab, f)
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của cash
		}
		names, err := actorNamesOf(ctx, tx, items, txnResolver)
		if err != nil {
			return nil, err
		}
		text, err := bankTxnCSV(items, names)
		if err != nil {
			return nil, err
		}
		body := &gen.BankTransactionExport{
			Filename: "giao-dich-" + now.In(vnZone()).Format("20060102-1504") + ".csv",
			Rows:     int32(len(items)), Csv: text, //nolint:gosec // G115: tối đa cash.ExportLimit dòng
		}
		return body, h.audit(ctx, tx, u, "cash.bank_transactions.export", "cash.bank_transactions", uuid.Must(uuid.NewV7()), nil,
			map[string]any{"rows": len(items), "tab": tab})
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.BankTransactionExport), nil //nolint:forcetypeassert // change trên trả *gen.BankTransactionExport
}

// bankTxnCSV: một dòng tiêu đề, mỗi dòng của màn một dòng; giờ theo giờ Việt Nam.
func bankTxnCSV(items []cash.BankTxnItem, names map[uuid.UUID]string) (string, error) {
	var buf bytes.Buffer
	buf.WriteString(csvBOM)
	w := csv.NewWriter(&buf)
	w.UseCRLF = true
	rows := [][]string{{
		"Mã đơn", "Tài khoản chuyển", "Người chuyển", "Mã giao dịch", "Thời gian", "Nội dung", "Số tiền", "Tình trạng", "Lý do",
		"Cách xử lý", "Người xác nhận",
	}}
	for _, it := range items {
		by := ""
		if it.ResolvedBy != nil {
			by = names[*it.ResolvedBy]
		}
		rows = append(rows, []string{
			it.OrderCode, csvSafe(string(it.PayerAccount)), csvSafe(string(it.PayerName)), csvSafe(it.ProviderTxnID),
			it.At.In(vnZone()).Format("02/01/2006 15:04"), csvSafe(string(it.Content)), strconv.FormatInt(it.Amount, 10), it.State,
			it.ReviewReason, it.Resolution, csvSafe(by),
		})
	}
	if err := w.WriteAll(rows); err != nil {
		return "", fmt.Errorf("ghi CSV giao dịch ngân hàng: %w", err)
	}
	return buf.String(), nil
}

// RecordCashAudit ghi một dòng audit do cash dựng cho việc hệ thống tự làm (tự đóng dòng chuyển thiếu, chuyển thừa; chạy cả
// ở worker, webhook; cash không nhập identity). cmd/crm truyền hàm này vào cash.Deps.Audit.
func RecordCashAudit(ctx context.Context, tx pgx.Tx, r cash.AuditRecord) error {
	return recordAudit(ctx, tx, identity.AuditEntry{
		TenantID: r.TenantID, ActorType: "system", ActorID: "cash", Action: r.Action, EntityType: r.EntityType,
		EntityID: r.EntityID.String(), After: r.After, RequestID: RequestID(ctx),
	})
}

// isBankTxnRefusal: lỗi nghiệp vụ của lệnh xử lý giao dịch (cả lỗi của đơn khi khôi phục), không lưu theo khóa chống trùng.
func isBankTxnRefusal(err error) bool { return isCashRefusal(err) || isOrderEditRefusal(err) }

// resolveTxn chạy một lệnh xử lý tay giao dịch id trong WriteTx: dòng ngoài giới hạn xem đơn của người gọi → 404 như không
// có; run đổi giao dịch; trả dòng sau khi đổi và ghi audit action.
func (h *handler) resolveTxn(ctx context.Context, what, action string, id uuid.UUID,
	run func(tx pgx.Tx, u identity.AuthUser) (cash.BankTxnView, error),
) (*gen.BankTransaction, error) {
	if h.d.Cash == nil {
		return nil, errNoCash
	}
	out, err := h.refusableWrite(ctx, http.StatusOK, isBankTxnRefusal, what, func(tx pgx.Tx, u identity.AuthUser) (any, error) {
		before, err := h.d.Cash.GetBankTxnItem(ctx, tx, id)
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của cash
		}
		if _, err := run(tx, u); err != nil {
			return nil, err
		}
		after, err := h.d.Cash.GetBankTxnItem(ctx, tx, id)
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của cash
		}
		names, err := actorNamesOf(ctx, tx, []cash.BankTxnItem{after}, txnResolver)
		if err != nil {
			return nil, err
		}
		body := bankTxnOut(after, names)
		return &body, h.audit(ctx, tx, u, action, entityBankTxn, id, bankTxnAudit(before), bankTxnAudit(after))
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.BankTransaction), nil //nolint:forcetypeassert // change trên trả *gen.BankTransaction
}

// bankTxnAudit: chỉ mã, số tiền, tình trạng; không nội dung, người chuyển, ghi chú.
func bankTxnAudit(it cash.BankTxnItem) map[string]any {
	out := map[string]any{"state": it.State, "reviewReason": it.ReviewReason, "resolution": it.Resolution, "amount": it.Amount}
	if it.OrderID != nil {
		out["orderId"] = it.OrderID.String()
	}
	return out
}

// AttachBankTransaction (POST /api/v1/bank-transactions/{id}/attach).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) AttachBankTransaction(ctx context.Context, req *gen.AttachBankTransactionRequest, params gen.AttachBankTransactionParams) (gen.AttachBankTransactionRes, error) {
	return h.resolveTxn(ctx, "gắn giao dịch vào đơn", "cash.bank_transaction.attach", params.ID,
		func(tx pgx.Tx, u identity.AuthUser) (cash.BankTxnView, error) {
			return h.d.Cash.AttachBankTxn(ctx, tx, u.TenantID, cash.BankTxnRef{ID: params.ID, Version: req.Version}, req.OrderId, cashActor(u))
		})
}

// RecordBankTransaction (POST /api/v1/bank-transactions/{id}/record).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) RecordBankTransaction(ctx context.Context, req *gen.BankTransactionVersion, params gen.RecordBankTransactionParams) (gen.RecordBankTransactionRes, error) {
	return h.resolveTxn(ctx, "ghi tiền của giao dịch nghi trùng", "cash.bank_transaction.record", params.ID,
		func(tx pgx.Tx, u identity.AuthUser) (cash.BankTxnView, error) {
			return h.d.Cash.RecordHeldBankTxn(ctx, tx, u.TenantID, cash.BankTxnRef{ID: params.ID, Version: req.Version}, cashActor(u))
		})
}

// RestoreOrderFromTransaction (POST /api/v1/bank-transactions/{id}/restore-order).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) RestoreOrderFromTransaction(ctx context.Context, req *gen.BankTransactionVersion, params gen.RestoreOrderFromTransactionParams) (gen.RestoreOrderFromTransactionRes, error) {
	return h.resolveTxn(ctx, "khôi phục đơn từ giao dịch", "cash.bank_transaction.restore_order", params.ID,
		func(tx pgx.Tx, u identity.AuthUser) (cash.BankTxnView, error) {
			v, o, err := h.d.Cash.RestoreOrderFromBankTxn(ctx, tx, u.TenantID, cash.BankTxnRef{ID: params.ID, Version: req.Version}, cashActor(u))
			if err != nil {
				return v, err //nolint:wrapcheck // sentinel của cash, order
			}
			after := o.AuditFields()
			after["bankTransactionId"], after["couponKept"] = params.ID.String(), true
			return v, h.audit(ctx, tx, u, "order.reopen", "order", o.ID, nil, after)
		})
}

// ResolveBankTransaction (POST /api/v1/bank-transactions/{id}/resolve): ghi chú không vào audit.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ResolveBankTransaction(ctx context.Context, req *gen.ResolveBankTransactionRequest, params gen.ResolveBankTransactionParams) (gen.ResolveBankTransactionRes, error) {
	return h.resolveTxn(ctx, "đóng giao dịch cần xử lý", "cash.bank_transaction.resolve", params.ID,
		func(tx pgx.Tx, u identity.AuthUser) (cash.BankTxnView, error) {
			return h.d.Cash.ResolveBankTxn(ctx, tx, u.TenantID, cash.BankTxnRef{ID: params.ID, Version: req.Version},
				string(req.Resolution), req.Note.Or(""), cashActor(u))
		})
}

// ConvertRemainderToCOD (POST /api/v1/bank-transactions/{id}/convert-to-cod).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ConvertRemainderToCOD(ctx context.Context, req *gen.BankTransactionVersion, params gen.ConvertRemainderToCODParams) (gen.ConvertRemainderToCODRes, error) {
	return h.resolveTxn(ctx, "chuyển phần còn thiếu sang thu hộ", "cash.bank_transaction.convert_to_cod", params.ID,
		func(tx pgx.Tx, u identity.AuthUser) (cash.BankTxnView, error) {
			return h.d.Cash.ConvertBankTxnToCOD(ctx, tx, u.TenantID, cash.BankTxnRef{ID: params.ID, Version: req.Version}, cashActor(u))
		})
}
