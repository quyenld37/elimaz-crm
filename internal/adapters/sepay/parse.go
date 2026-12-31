package sepay

import (
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/webhooks"
)

// Loại giao dịch bỏ qua, có đếm (chỉ số inbound_skipped, nhãn sepay:<loại>).
const (
	skippedOut    = "out"            // tiền ra
	skippedAmount = "invalid_amount" // số tiền không dương
)

// errBody là lỗi thân không đọc được; không trích nội dung thân (có tên, SĐT khách).
var errBody = errors.New("sepay: thân webhook không đọc được")

// transaction là thân webhook. transactionDate là giờ Việt Nam không kèm múi giờ; code là mã SePay tự tách.
type transaction struct {
	ID              int64  `json:"id"`
	TransactionDate string `json:"transactionDate"`
	Code            string `json:"code"`
	Content         string `json:"content"`
	TransferType    string `json:"transferType"`
	TransferAmount  int64  `json:"transferAmount"`
	ReferenceCode   string `json:"referenceCode"`
}

// SplitRouted đọc một giao dịch gửi tới tài khoản ở routeKey. Tiền ra, số tiền không dương: chỉ đếm. DedupeKey để trống:
// mỗi lần gửi là một việc, cash.Ingest chống trùng theo (tài khoản, mã giao dịch) và thấy được mã trùng mà khác số tiền.
func (Source) SplitRouted(raw []byte, routeKey string) (webhooks.SplitResult, error) {
	var t transaction
	if err := json.Unmarshal(raw, &t); err != nil {
		return webhooks.SplitResult{}, errBody
	}
	switch {
	case t.TransferType == "out":
		return webhooks.SplitResult{Skipped: map[string]int{skippedOut: 1}}, nil
	case t.TransferType != "in":
		return webhooks.SplitResult{}, fmt.Errorf("%w: transferType lạ", errBody)
	case t.TransferAmount <= 0:
		return webhooks.SplitResult{Skipped: map[string]int{skippedAmount: 1}}, nil
	case t.ID <= 0:
		return webhooks.SplitResult{}, fmt.Errorf("%w: thiếu id", errBody)
	}
	at, err := time.ParseInLocation(time.DateTime, t.TransactionDate, time.FixedZone("ICT", 7*60*60))
	if err != nil {
		return webhooks.SplitResult{}, fmt.Errorf("%w: transactionDate", errBody)
	}
	payload, err := json.Marshal(cash.BankTxnEvent{RouteKey: logging.Secret(routeKey), Txn: cash.Incoming{
		ProviderTxnID: strconv.FormatInt(t.ID, 10), Amount: t.TransferAmount, OccurredAt: at.UTC(),
		Content: logging.Text(clean(t.Content)), BankRef: clean(t.ReferenceCode), ProviderCode: logging.Text(clean(t.Code)),
	}})
	if err != nil {
		return webhooks.SplitResult{}, fmt.Errorf("mã hóa giao dịch: %w", err)
	}
	return webhooks.SplitResult{Events: []webhooks.InboundEvent{{
		Type: cash.BankTxnEventType, OccurredAt: at.UTC(), Payload: payload,
		Route: webhooks.Route{Kind: cash.RouteKindPaymentAccount, ExternalKey: routeKey},
	}}}, nil
}

// clean bỏ ký tự NUL: PostgreSQL không lưu được trong cột text.
func clean(s string) string { return strings.ReplaceAll(s, "\x00", "") }
