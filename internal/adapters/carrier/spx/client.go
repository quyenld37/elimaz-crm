package spx

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strconv"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
)

// maxBody giới hạn thân trả lời JSON đọc vào.
const maxBody = 1 << 20

// envelope là phong bì trả lời chung của SPX (Guide "How to call the open API"): ret_code 0 là thành công. Thiếu
// ret_code → không phải trả lời của SPX. message của hãng chỉ vào CarrierError.Message (đã che), không vào chuỗi lỗi.
type envelope struct {
	RetCode *int            `json:"ret_code"`
	Message string          `json:"message"`
	Data    json.RawMessage `json:"data"`
}

// failItem là một dòng fail_list của API lô (2.1, 1.2, 1.3 theo order_id; 1.3, 1.4, 1.5, 2.2 theo tracking_no).
type failItem struct {
	RetCode    int    `json:"ret_code"`
	Message    string `json:"message"`
	OrderID    string `json:"order_id"`
	TrackingNo string `json:"tracking_no"`
}

// sign là check-sign của Guide "API authentication guide": hex(HMAC-SHA256(app-secret,
// "<app-id>_<timestamp>_<random-num>_<thân>")) trên đúng byte thân gửi đi.
func sign(appID int64, secret string, ts, rnd int64, body []byte) string {
	h := hmac.New(sha256.New, []byte(secret))
	_, _ = fmt.Fprintf(h, "%d_%d_%d_%s", appID, ts, rnd, body)
	return hex.EncodeToString(h.Sum(nil))
}

// call gửi in (mã hóa JSON một lần, ký trên đúng byte đó) tới path, đọc phong bì và giải data vào out (nil: bỏ data).
// Lỗi đã phân lớp theo loại việc k (errors.go). Data thiếu, null hay không giải được → lỗi sau khi gửi (tạo, hủy,
// ghi: không rõ; đọc: chưa gửi) — mọi API dùng ở đây đều trả data khi thành công (Task 628: "trả lời lạ").
func (a *Adapter) call(ctx context.Context, k kind, path string, in, out any) error {
	body, err := json.Marshal(in)
	if err != nil {
		return &fulfillment.CarrierError{
			Class: fulfillment.ClassNotSentRetry, Code: codeBuildRequest,
			Err: fmt.Errorf("mã hóa yêu cầu SPX: %w: %w", err, fulfillment.ErrNotSent),
		}
	}
	rep, err := a.post(ctx, k, path, body)
	if err != nil {
		return err
	}
	if rep.status != http.StatusOK {
		return classifyHTTP(k, rep.status, rep.header)
	}
	var env envelope
	if err := json.Unmarshal(rep.body, &env); err != nil || env.RetCode == nil {
		return afterSend(k, codeBadReply) // không phải phong bì của SPX: không biết hãng đã làm gì
	}
	if *env.RetCode != retOK {
		return classifyRet(k, *env.RetCode, env.Message)
	}
	if out != nil {
		if len(env.Data) == 0 || string(env.Data) == "null" {
			return afterSend(k, codeBadReply)
		}
		if err := json.Unmarshal(env.Data, out); err != nil {
			return afterSend(k, codeBadReply)
		}
	}
	return nil
}

// reply là trả lời thô của SPX.
type reply struct {
	status int
	header http.Header
	body   []byte
}

// post gửi body đã ký với hạn giờ của loại việc k. Không dựng được hay không nối được → chưa gửi; lỗi khác sau khi
// gửi (quá giờ, đứt) → afterSend. URL, thân (tên, SĐT, địa chỉ, user_secret) không bao giờ vào lỗi hay log.
func (a *Adapter) post(ctx context.Context, k kind, path string, body []byte) (reply, error) {
	if a.base == "" {
		return reply{}, &fulfillment.CarrierError{
			Class: fulfillment.ClassPermanent, Code: codeBuildRequest, Err: errors.New("dựng yêu cầu SPX: thiếu SPX_BASE_URL"),
		}
	}
	ctx, cancel := context.WithTimeout(ctx, k.timeout())
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, a.base+path, bytes.NewReader(body))
	if err != nil {
		return reply{}, &fulfillment.CarrierError{
			Class: fulfillment.ClassPermanent, Code: codeBuildRequest, Err: errors.New("dựng yêu cầu SPX: URL sai"),
		}
	}
	ts, rnd := a.now().Unix(), a.random()
	for name, v := range map[string]string{
		"Content-Type": "application/json", "app-id": strconv.FormatInt(a.appID, 10),
		"timestamp": strconv.FormatInt(ts, 10), "random-num": strconv.FormatInt(rnd, 10),
		"check-sign": sign(a.appID, string(a.secret), ts, rnd, body),
	} {
		req.Header.Set(name, v)
	}
	return do(a.hc, k, req, maxBody)
}

// do gửi req bằng hc và đọc tối đa limit byte thân trả lời; lỗi mạng phân lớp theo transportErr.
func do(hc *http.Client, k kind, req *http.Request, limit int64) (reply, error) {
	var rep reply
	resp, err := hc.Do(req)
	if err == nil {
		defer func() { _ = resp.Body.Close() }()
		rep.status, rep.header = resp.StatusCode, resp.Header
		rep.body, err = io.ReadAll(io.LimitReader(resp.Body, limit))
	}
	if err != nil {
		return reply{}, transportErr(k, err)
	}
	return rep, nil
}

// transportErr phân lớp lỗi mạng: không nối được (dial) → chưa gửi; còn lại → afterSend. Bỏ *url.Error (có URL) khỏi
// chuỗi lỗi; lỗi quá giờ vẫn khớp errors.Is(err, context.DeadlineExceeded).
func transportErr(k kind, err error) *fulfillment.CarrierError {
	var ue *url.Error
	if errors.As(err, &ue) {
		err = ue.Err
	}
	var op *net.OpError
	if errors.As(err, &op) && op.Op == "dial" {
		return notSent(codeDial)
	}
	ce := afterSend(k, codeTransport)
	ce.Err = fmt.Errorf("gọi SPX: %w: %w", ce.Err, err)
	return ce
}
