package spx

import (
	"bytes"
	"context"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
)

// Nhãn (1.5 batch_get_shipping_label): trả data.awb_link (link PDF trên host của SPX, kèm access_token trong query;
// hạn nửa giờ, mở tối đa 10 lần) và fail_list. Danh sách API ghi ≤ 30 mã một lần, trang 1.5 ghi ≤ 100: lấy 30 (phía
// an toàn, docs/carriers/spx.md).
const (
	maxLabelCodes = 30
	// maxLabelPDF là cỡ tối đa của tệp nhãn (Task 107: ≤ 20 MB).
	maxLabelPDF = 20 << 20
	pdfMagic    = "%PDF-"
)

type labelData struct {
	AWBLink  string     `json:"awb_link"`
	FailList []failItem `json:"fail_list"`
}

// Labels lấy nhãn PDF của 1–30 vận đơn SPX một lần (LabelsBatch): 1.5 lấy awb_link rồi tải PDF. Số mã sai hay mã
// rỗng → từ chối, không gọi hãng. Có mã trong fail_list (13201: mã lạ…) → lỗi theo classifyFail của mã đó, không tải
// (không in thiếu nhãn). Pages = số vận đơn (một nhãn mỗi vận đơn). Link không bao giờ vào lỗi hay log (có
// access_token). Tải nhãn là việc đọc: lỗi tạm là chưa gửi.
func (a *Adapter) Labels(ctx context.Context, acc fulfillment.Account, trackingCodes []string) (fulfillment.Label, error) {
	if len(trackingCodes) == 0 || len(trackingCodes) > maxLabelCodes {
		return fulfillment.Label{}, fmt.Errorf("lấy nhãn SPX: %w", rejected(codeLabelCount, "in nhãn SPX mỗi lần 1–30 vận đơn"))
	}
	for _, c := range trackingCodes {
		if c == "" {
			return fulfillment.Label{}, fmt.Errorf("lấy nhãn SPX: %w", rejected(codeNoTracking, "thiếu mã vận đơn SPX"))
		}
	}
	u, err := userOf(acc)
	if err != nil {
		return fulfillment.Label{}, fmt.Errorf("lấy nhãn SPX: %w", err)
	}
	var d labelData
	if err := a.call(ctx, kindRead, "/open/api/v1/order/batch_get_shipping_label", trackingBody{user: u, TrackingNos: trackingCodes}, &d); err != nil {
		return fulfillment.Label{}, fmt.Errorf("lấy link nhãn SPX: %w", err)
	}
	if len(d.FailList) > 0 {
		return fulfillment.Label{}, fmt.Errorf("lấy link nhãn SPX: %w", classifyFail(kindRead, d.FailList[0].RetCode))
	}
	if d.AWBLink == "" {
		return fulfillment.Label{}, fmt.Errorf("lấy link nhãn SPX: %w", notSent(codeBadReply))
	}
	pdf, err := a.downloadLabel(ctx, d.AWBLink)
	if err != nil {
		return fulfillment.Label{}, fmt.Errorf("tải nhãn SPX: %w", err)
	}
	return fulfillment.Label{PDF: pdf, Pages: len(trackingCodes)}, nil
}

// labelAllowed: link nhãn chỉ được tải khi cùng scheme và host (cả cổng) với SPX_BASE_URL, không có user:pass — chống
// SSRF (Task 107): link do hãng trả không bao giờ dẫn adapter tới IP nội bộ hay tên miền khác. Môi trường thử 30/11:
// awb_link cùng host test-stable.spx.vn.
func labelAllowed(base, raw string) bool {
	u, err := url.Parse(raw)
	b, berr := url.Parse(base)
	return err == nil && berr == nil && u.User == nil && u.Host != "" && b.Host != "" &&
		u.Scheme == b.Scheme && strings.EqualFold(u.Host, b.Host)
}

// downloadLabel tải PDF ở link (GET, không gửi header ký), không theo chuyển hướng (3xx → permanent): 429, 5xx theo
// classifyHTTP (đọc lại được); mã khác 200 → permanent http_<mã>; thân JSON (môi trường thử: đơn đã hủy → retcode
// 1000 "data not found in db") → từ chối spx_label_not_found; quá 20 MB → permanent; không bắt đầu %PDF- → permanent.
func (a *Adapter) downloadLabel(ctx context.Context, link string) ([]byte, error) {
	if !labelAllowed(a.base, link) {
		return nil, permanent(codeLabelHost)
	}
	ctx, cancel := context.WithTimeout(ctx, kindRead.timeout())
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, link, nil)
	if err != nil {
		return nil, permanent(codeLabelHost)
	}
	hc := *a.hc
	hc.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	rep, err := do(&hc, kindRead, req, maxLabelPDF+1)
	if err != nil {
		return nil, err
	}
	switch st := rep.status; {
	case st >= 300 && st < 400:
		return nil, permanent(codeLabelRedir)
	case st == http.StatusTooManyRequests || st >= 500:
		return nil, classifyHTTP(kindRead, st, rep.header)
	case st != http.StatusOK:
		return nil, permanent("http_" + strconv.Itoa(st)) // link không dùng khóa: 401/403 không phải lỗi khóa tài khoản
	}
	b := rep.body
	switch {
	case len(b) > maxLabelPDF:
		return nil, permanent(codeTooLarge)
	case bytes.HasPrefix(bytes.TrimSpace(b), []byte("{")):
		return nil, rejected(codeLabelMissing, "SPX không có nhãn của vận đơn (đơn đã hủy?)")
	case !bytes.HasPrefix(b, []byte(pdfMagic)):
		return nil, permanent(codeInvalidPDF)
	}
	return b, nil
}
