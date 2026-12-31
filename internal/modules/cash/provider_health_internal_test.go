package cash

import (
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
)

const downCode = ProviderSePay + checkUnavailable

// minute là phút thứ n kể từ một mốc cố định; tsAt là cùng lúc đó ở dạng cột timestamptz.
func minute(n int) time.Time {
	return time.Date(2026, 12, 31, 3, 0, 0, 0, time.UTC).Add(time.Duration(n) * time.Minute)
}

func tsAt(n int) pgtype.Timestamptz { return pgtype.Timestamptz{Time: minute(n), Valid: true} }

// Luật chuỗi lỗi của tự kiểm kết nối, không cần database: lịch không gọi được 2 lần chưa mất, lần 3 mới mất và mốc là lần lỗi
// đầu; một lần đạt là hết và đặt mốc tải bù; câu trả lời hỏng rõ (khóa sai, không có tài khoản, ngân hàng tắt) mất ngay; người
// bấm kiểm gặp lỗi nào cũng mất ngay; mốc tải bù cũ hơn được giữ.
func TestHealthAfter(t *testing.T) {
	t.Parallel()

	h := health{}.after(downCode, minute(0), false).after(downCode, minute(2), false)
	if h.streak != 2 || h.lostSince.Valid || h.failSince != tsAt(0) {
		t.Fatalf("hai lần lỗi liền: %+v", h)
	}
	if blip := h.after(checkOK, minute(4), false); blip != (health{}) {
		t.Errorf("chập chờn rồi đạt phải sạch, không tải bù: %+v", blip)
	}
	h = h.after(downCode, minute(4), false)
	if h.lostSince != tsAt(0) || h.pullFrom.Valid {
		t.Fatalf("lần lỗi thứ ba: %+v", h)
	}
	h = h.after(downCode, minute(6), false)
	if h.lostSince != tsAt(0) || h.streak != lostAfterFailures {
		t.Errorf("lỗi tiếp khi đang mất: %+v", h)
	}
	h = h.after(checkOK, minute(8), false)
	if h.lostSince.Valid || h.failSince.Valid || h.streak != 0 || h.pullFrom != tsAt(0) {
		t.Fatalf("nối lại: %+v", h)
	}
	// Mất lần nữa khi mốc tải bù cũ chưa xong: giữ mốc cũ hơn.
	h = h.after(ProviderSePay+checkCredentials, minute(10), false).after(checkOK, minute(12), true)
	if h.lostSince.Valid || h.pullFrom != tsAt(0) {
		t.Errorf("mốc tải bù cũ hơn bị mất: %+v", h)
	}
}

// Câu trả lời hỏng rõ của nhà cung cấp và lần bấm kiểm của người dùng có hiệu lực ngay, không chờ đủ 3 lần.
func TestHealthAfter_AtOnce(t *testing.T) {
	t.Parallel()
	for _, code := range []string{ProviderSePay + checkCredentials, ProviderSePay + checkAccountMissing, ProviderSePay + checkBankInactive} {
		if got := (health{}).after(code, minute(0), false); got.lostSince != tsAt(0) {
			t.Errorf("%s phải mất ngay: %+v", code, got)
		}
		// Sau một lần không gọi được: mốc vẫn là lần lỗi đầu của chuỗi.
		if got := (health{}).after(downCode, minute(0), false).after(code, minute(2), false); got.lostSince != tsAt(0) {
			t.Errorf("%s sau một lần lỗi: %+v", code, got)
		}
	}
	if got := (health{}).after(downCode, minute(0), true); got.lostSince != tsAt(0) {
		t.Errorf("bấm kiểm gặp lỗi phải mất ngay: %+v", got)
	}
	if got := (health{}).after(downCode, minute(0), true).after(checkOK, minute(1), true); got.lostSince.Valid || got.pullFrom != tsAt(0) {
		t.Errorf("bấm kiểm đạt phải hết ngay và đặt mốc tải bù: %+v", got)
	}
}

// Câu nguyên nhân của cảnh báo: mỗi mã một câu riêng, mã lạ rơi về "không hỏi được"; nguyên nhân cho băng cũng vậy.
func TestLostCause(t *testing.T) {
	t.Parallel()
	seen := map[string]bool{}
	for code, want := range map[string]string{
		"sepay_unavailable": CauseUnavailable, "sepay_credentials": CauseCredentials, "sepay_account_missing": CauseAccountMissing,
		"sepay_bank_inactive": CauseBankInactive, "": CauseUnavailable, "la": CauseUnavailable,
	} {
		if got := lostCause(code); got != want {
			t.Errorf("lostCause(%q) = %q, muốn %q", code, got, want)
		}
		seen[lostCauseText(code)] = true
	}
	if len(seen) != 4 {
		t.Errorf("câu cảnh báo: %d câu khác nhau, muốn 4", len(seen))
	}
}
