package spx_test

import (
	"fmt"
	"strings"
	"testing"

	"elimaz.com.vn/crm/internal/adapters/carrier/carriertest"
	"elimaz.com.vn/crm/internal/adapters/carrier/spx/spxtest"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
)

// labelToken là access_token mà spxtest gắn vào awb_link: không được lộ ra lỗi.
const labelToken = "e85f41c9-0000-4000-8000-00000000a11b"

// noToken: lỗi không chứa link nhãn (access_token).
func noToken(t *testing.T, what string, err error) {
	t.Helper()
	if err != nil && (strings.Contains(err.Error(), labelToken) || strings.Contains(err.Error(), "access_token")) {
		t.Errorf("%s: lỗi lộ link nhãn: %v", what, err)
	}
}

// Nhãn (1.5): hai vận đơn một lần → awb_link → GET → PDF, Pages = 2, tải đúng một lần; thân gửi tracking_no_list.
func TestLabels(t *testing.T) {
	e := newEnv(t)
	t1, t2 := mustShip(t, e, "E261130LBL001"), mustShip(t, e, "E261130LBL002")
	l, err := e.ad.Labels(ctx(t), e.acc, []string{t1, t2})
	if err != nil || !strings.HasPrefix(string(l.PDF), "%PDF-") || l.Pages != 2 {
		t.Fatalf("nhãn = %d trang %q %v", l.Pages, l.PDF[:min(len(l.PDF), 8)], err)
	}
	if n := e.srv.Calls(spxtest.OpLabelFile); n != 1 {
		t.Errorf("tải tệp nhãn %d lần, muốn 1", n)
	}
	if b := string(e.srv.Requests(carriertest.OpLabels)[0].Body); !strings.Contains(b, fmt.Sprintf(`"tracking_no_list":[%q,%q]`, t1, t2)) {
		t.Errorf("thân 1.5 = %s", b)
	}
}

// Nhãn bị từ chối trước khi gọi mạng (0 mã, 31 mã — danh sách API ≤ 30, mã rỗng); fail_list 13201 (mã lạ; mã "thất bại chung", Task 628) → chưa gửi, gửi lại an toàn,
// không tải; đơn đã hủy → link trả JSON retcode 1000 → rejected spx_label_not_found; link ngoài host SPX_BASE_URL →
// permanent, không tải (SSRF); 302 → permanent, không theo; 403 → permanent; 429 → rate_limited; thân không phải PDF →
// permanent. Không lỗi nào lộ link (access_token).
func TestLabelsErrors(t *testing.T) {
	e := newEnv(t)
	tr := mustShip(t, e, "E261130LBL010")
	many := make([]string, 31)
	for i := range many {
		many[i] = tr
	}
	for name, codes := range map[string][]string{"0 mã": nil, "31 mã": many, "mã rỗng": {tr, ""}} {
		_, err := e.ad.Labels(ctx(t), e.acc, codes)
		carrierErr(t, name, err, fulfillment.ClassRejected, "")
	}
	if n := e.srv.Calls(carriertest.OpLabels); n != 0 {
		t.Errorf("từ chối trước mạng mà vẫn gọi 1.5 %d lần", n)
	}
	if _, err := e.ad.Labels(ctx(t), e.acc, many[:30]); err != nil {
		t.Errorf("30 mã: %v", err)
	}

	_, err := e.ad.Labels(ctx(t), e.acc, []string{tr, "SPXVN000000000009"})
	safeRetry(t, "fail_list 13201 (Task 628: mã chung)", err, "spx_13201")

	gone := mustShip(t, e, "E261130LBL011")
	if _, err := e.ad.Cancel(ctx(t), e.acc, gone); err != nil {
		t.Fatal(err)
	}
	_, err = e.ad.Labels(ctx(t), e.acc, []string{gone})
	carrierErr(t, "đơn đã hủy (JSON 1000)", err, fulfillment.ClassRejected, "spx_label_not_found")
	noToken(t, "JSON 1000", err)

	files := e.srv.Calls(spxtest.OpLabelFile)
	e.srv.SetMode(carriertest.OpLabels, spxtest.ModeForeignLink)
	_, err = e.ad.Labels(ctx(t), e.acc, []string{tr})
	e.srv.SetMode(carriertest.OpLabels, carriertest.ModeOK)
	carrierErr(t, "link ngoài host", err, fulfillment.ClassPermanent, "spx_label_host")
	noToken(t, "link ngoài host", err)
	if e.srv.Calls(spxtest.OpLabelFile) != files {
		t.Error("link ngoài host vẫn được tải")
	}

	for _, c := range []struct {
		mode  string
		class fulfillment.ErrorClass
		code  string
	}{
		{spxtest.ModeRedirect, fulfillment.ClassPermanent, "spx_label_redirect"},
		{spxtest.ModeForbidden, fulfillment.ClassPermanent, "http_403"},
		{carriertest.ModeRateLimited, fulfillment.ClassRateLimited, "http_429"},
		{spxtest.ModeNotPDF, fulfillment.ClassPermanent, "invalid_pdf"},
	} {
		e.srv.SetMode(spxtest.OpLabelFile, c.mode)
		_, err = e.ad.Labels(ctx(t), e.acc, []string{tr})
		carrierErr(t, "tải nhãn "+c.mode, err, c.class, c.code)
		noToken(t, "tải nhãn "+c.mode, err)
	}
	if n := e.srv.Calls(spxtest.OpRedirected); n != 0 {
		t.Errorf("đi theo chuyển hướng %d lần", n)
	}
}
