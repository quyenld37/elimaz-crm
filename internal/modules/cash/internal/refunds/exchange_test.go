package refunds

import (
	"testing"

	"pgregory.net/rapid"
)

// Quy luật chia tiền đổi hàng (vùng rủi ro cao, ADR-25): với tổng đơn thay thế G, đã thu P ≤ G, tiền hoàn R ≥ 0 và tiền
// hoàn cuối R' ≥ 0: cấn trừ C = min(R, G − P) trong [0, R]; P + C ≤ G nên COD còn thu G − P − C ≥ 0; C + dư = max(R', C)
// (khách nhận lại đủ R' khi R' ≥ C, không bao giờ âm).
func TestExchangeSplitProperty(t *testing.T) {
	t.Parallel()
	rapid.Check(t, func(t *rapid.T) {
		g := rapid.Int64Range(0, 1_000_000_000).Draw(t, "grand")
		p := rapid.Int64Range(0, g).Draw(t, "paid")
		r := rapid.Int64Range(0, 1_000_000_000).Draw(t, "refund")
		final := rapid.Int64Range(0, 1_000_000_000).Draw(t, "final")
		c := creditAmount(r, g, p)
		if c < 0 || c > r || p+c > g || c != min(r, g-p) {
			t.Fatalf("cấn trừ %d (R %d, G %d, P %d)", c, r, g, p)
		}
		s := surplus(final, c)
		if s < 0 || c+s != max(final, c) {
			t.Fatalf("dư %d (R' %d, C %d)", s, final, c)
		}
	})
}

// Ca biên: đã thu vượt tổng đơn (dữ liệu cũ) → cấn trừ 0, không âm; dư khi tiền hoàn cuối nhỏ hơn cấn trừ → 0.
func TestExchangeSplitEdges(t *testing.T) {
	t.Parallel()
	for _, c := range []struct{ r, g, p, want int64 }{
		{177049, 180000, 0, 177049}, {177049, 150000, 0, 150000}, {177049, 100, 200, 0}, {0, 180000, 0, 0},
	} {
		if got := creditAmount(c.r, c.g, c.p); got != c.want {
			t.Errorf("creditAmount(%d, %d, %d) = %d, muốn %d", c.r, c.g, c.p, got, c.want)
		}
	}
	if got := surplus(100000, 150000); got != 0 {
		t.Errorf("surplus(100.000, 150.000) = %d", got)
	}
	if got := surplus(177049, 150000); got != 27049 {
		t.Errorf("surplus(177.049, 150.000) = %d", got)
	}
}

// Tiền chênh lúc lập phiếu đổi (đơn thay thế chưa thu gì): chỉ có khi món mới rẻ hơn món trả.
func TestSurplusAtCreate(t *testing.T) {
	t.Parallel()
	for _, c := range []struct{ refund, grand, want int64 }{
		{250000, 250000, 0}, {250000, 300000, 0}, {250000, 180000, 70000}, {250000, 249999, 1}, {250000, 0, 250000}, {0, 100000, 0}, {0, 0, 0},
	} {
		if got := SurplusAtCreate(c.refund, c.grand); got != c.want {
			t.Errorf("hoàn %d, đơn mới %d: %d, muốn %d", c.refund, c.grand, got, c.want)
		}
	}
}

// Khoản phải hoàn của phiếu đổi 250.000 đã nhận theo tình trạng đơn thay thế.
func TestReplacementOwed(t *testing.T) {
	t.Parallel()
	const final = 250000
	for _, c := range []struct {
		name string
		s    replacementState
		want int64
	}{
		{"đổi ngang, chưa cấn trừ", replacementState{status: "confirmed", grand: 250000}, 0},
		{"đổi ngang, đã cấn trừ", replacementState{status: "confirmed", grand: 250000, credit: 250000, paid: 250000}, 0},
		{"đã cấn trừ, đã gửi hãng", replacementState{status: "confirmed", grand: 250000, credit: 250000, paid: 250000, shipped: true}, 0},
		{"đắt hơn", replacementState{status: "new", grand: 300000}, 0},
		{"rẻ hơn, chưa cấn trừ", replacementState{status: "confirmed", grand: 180000}, 70000},
		{"sửa rẻ đi sau cấn trừ", replacementState{status: "confirmed", grand: 180000, credit: 250000, paid: 250000}, 70000},
		{"khách đã cọc 100.000", replacementState{status: "confirmed", grand: 250000, paid: 100000}, 100000},
		{"khách bù thêm 50.000 rồi sửa về 250.000", replacementState{status: "confirmed", grand: 250000, credit: 250000, paid: 300000}, 50000},
		{"đã hủy sau cấn trừ", replacementState{status: "cancelled", grand: 250000, credit: 250000, paid: 250000}, final},
		{"đang chờ hãng hủy", replacementState{status: "cancel_requested", grand: 250000, credit: 250000, paid: 250000, shipped: true}, final},
		{"giao hỏng, đã về kho", replacementState{status: "returned", grand: 250000, credit: 250000, paid: 250000, shipped: true}, final},
		{"gửi không cấn trừ", replacementState{status: "confirmed", grand: 250000, shipped: true}, final},
		{"giao xong, không cấn trừ", replacementState{status: "delivered", grand: 250000}, final},
		{"đã mở nghĩa vụ, không cấn trừ", replacementState{status: "confirmed", grand: 250000, settled: true}, final},
	} {
		if got := c.s.owed(final); got != c.want {
			t.Errorf("%s: %d, muốn %d", c.name, got, c.want)
		}
	}
}

// Nghĩa vụ sau khi tính lại: theo số phải hoàn mới, không đòi lại tiền đã trả, giữ quyết định "không hoàn" của người.
func TestRefundRowAfter(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name string
		row  refundRow
		due  int64
		want refundRow
	}{
		{"tăng", refundRow{amount: 100, status: "open"}, 150, refundRow{amount: 150, status: "open"}},
		{"giảm", refundRow{amount: 100, status: "open"}, 40, refundRow{amount: 40, status: "open"}},
		{"không còn phải hoàn", refundRow{amount: 100, status: "open"}, 0, refundRow{amount: 100, status: "waived", reason: reasonNotDue}},
		{"máy đóng rồi lại phải hoàn", refundRow{amount: 100, status: "waived", reason: reasonNotDue}, 30, refundRow{amount: 30, status: "open"}},
		{"đã trả đủ, tăng thêm", refundRow{amount: 100, paid: 100, status: "paid"}, 150, refundRow{amount: 150, paid: 100, status: "open"}},
		{"đã trả đủ, giảm", refundRow{amount: 100, paid: 100, status: "paid"}, 0, refundRow{amount: 100, paid: 100, status: "paid"}},
		{"trả dở 60, còn phải hoàn 60", refundRow{amount: 100, paid: 60, status: "open"}, 60, refundRow{amount: 60, paid: 60, status: "paid"}},
		{"người chọn không hoàn", refundRow{amount: 100, status: "waived", reason: "khách cho"}, 100, refundRow{amount: 100, status: "waived", reason: "khách cho"}},
		{"không hoàn rồi tăng thêm", refundRow{amount: 100, status: "waived", reason: "khách cho"}, 101, refundRow{amount: 101, status: "open"}},
	} {
		if got := c.row.after(c.due); got != c.want {
			t.Errorf("%s: %+v, muốn %+v", c.name, got, c.want)
		}
	}
}
