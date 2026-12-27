package affiliate

import (
	"testing"

	"github.com/jackc/pgx/v5/pgtype"
)

// Bảng "đang là gì, xét lại ra gì" của docs/plan/ky-thuat/ctv-chong-gian-lan.md.
func TestDecide(t *testing.T) {
	key, other := []byte("người nhận cũ"), []byte("người nhận mới")
	is := func(status, reason string) Attribution {
		return Attribution{ReviewStatus: status, ReviewReason: reason}
	}
	released := func(a Attribution, amount int64) Attribution {
		a.JudgedKey, a.JudgedAmount = key, pgtype.Int8{Int64: amount, Valid: true}
		return a
	}
	byOriginal := func(a Attribution) Attribution { a.FromOriginal = true; return a }
	ok := judgement{status: ReviewOK, key: key, total: 100}
	held := judgement{status: ReviewHeld, reason: reasonBuyerTotal, key: key, total: 100}
	self := judgement{status: ReviewRejected, reason: reasonSelfPurchase, key: key, total: 100}
	moved := held
	moved.key = other
	origOK, origHeld, origRejected := origin{status: ReviewOK}, origin{status: ReviewHeld, reason: reasonBuyerTotal}, origin{status: ReviewRejected, reason: reasonManual}

	for _, c := range []struct {
		name string
		att  Attribution
		j    judgement
		orig *origin
		want verdict
	}{
		{name: "máy để tính, nay quá mốc", att: is(ReviewOK, ""), j: held, want: verdict{ReviewHeld, reasonBuyerTotal, false}},
		{name: "máy để tính, nay người mua là CTV", att: is(ReviewOK, ""), j: self, want: verdict{ReviewRejected, reasonSelfPurchase, false}},
		{name: "máy giữ, hết dấu hiệu", att: is(ReviewHeld, reasonBuyerTotal), j: ok, want: verdict{ReviewOK, "", false}},
		{name: "dòng cũ giữ vì cùng địa chỉ", att: is(ReviewHeld, "same_address"), j: ok, want: verdict{ReviewOK, "", false}},
		{name: "loại vì tự mua, SĐT đã đổi", att: is(ReviewRejected, reasonSelfPurchase), j: ok, want: verdict{ReviewHeld, reasonSelfPurchase, false}},
		{name: "chờ người xem, xét lại lần nữa", att: is(ReviewHeld, reasonBuyerIsAffiliate), j: ok, want: verdict{ReviewHeld, reasonBuyerIsAffiliate, false}},
		{name: "chờ người xem, lại quá mốc", att: is(ReviewHeld, reasonSelfPurchase), j: held, want: verdict{ReviewHeld, reasonSelfPurchase, false}},
		{name: "chờ người xem, lại là CTV", att: is(ReviewHeld, reasonBuyerIsAffiliate), j: self, want: verdict{ReviewRejected, reasonSelfPurchase, false}},
		{name: "người đã cho tính", att: released(is(ReviewOK, ""), 100), j: held, want: verdict{ReviewOK, "", false}},
		{name: "người đã cho tính, tổng lớn hơn", att: released(is(ReviewOK, ""), 99), j: held, want: verdict{ReviewHeld, reasonBuyerTotal, false}},
		{name: "người đã cho tính, người nhận đổi", att: released(is(ReviewOK, ""), 100), j: moved, want: verdict{ReviewHeld, reasonBuyerTotal, false}},
		{name: "người đã cho tính, nay người mua là CTV", att: released(is(ReviewOK, ""), 100), j: self, want: verdict{ReviewRejected, reasonSelfPurchase, false}},
		{name: "máy giữ, dữ kiện như lần xét trước", att: released(is(ReviewHeld, reasonBuyerTotal), 100), j: held, want: verdict{ReviewHeld, reasonBuyerTotal, false}},
		{name: "người đã cho tính rồi dính luật 1, đổi về như cũ", att: released(is(ReviewRejected, reasonSelfPurchase), 100), j: ok, want: verdict{ReviewHeld, reasonSelfPurchase, false}},

		{name: "đơn gốc được tính", att: is(ReviewOK, ""), j: held, orig: &origOK, want: verdict{ReviewHeld, reasonBuyerTotal, false}},
		{name: "đơn gốc bị giữ", att: is(ReviewOK, ""), j: ok, orig: &origHeld, want: verdict{ReviewHeld, reasonBuyerTotal, true}},
		{name: "cả hai cùng bị giữ", att: is(ReviewOK, ""), j: held, orig: &origHeld, want: verdict{ReviewHeld, reasonBuyerTotal, false}},
		{name: "đơn gốc bị từ chối", att: is(ReviewOK, ""), j: ok, orig: &origRejected, want: verdict{ReviewRejected, reasonManual, true}},
		{name: "đơn gốc bị từ chối, mình đang giữ", att: is(ReviewHeld, reasonBuyerTotal), j: held, orig: &origRejected, want: verdict{ReviewRejected, reasonBuyerTotal, false}},
		{name: "đơn gốc được tính lại", att: byOriginal(is(ReviewRejected, reasonManual)), j: ok, orig: &origOK, want: verdict{ReviewOK, "", false}},
		{name: "theo đơn gốc tự mua, đơn gốc được tính lại", att: byOriginal(is(ReviewRejected, reasonSelfPurchase)), j: ok, orig: &origOK, want: verdict{ReviewOK, "", false}},
		{name: "người đã cho tính, đơn gốc bị từ chối", att: released(is(ReviewOK, ""), 100), j: held, orig: &origRejected, want: verdict{ReviewRejected, reasonManual, true}},
		{name: "đã cho tính, đơn gốc hết bị từ chối", att: released(byOriginal(is(ReviewRejected, reasonManual)), 100), j: held, orig: &origOK, want: verdict{ReviewOK, "", false}},
	} {
		if got := decide(c.att, c.j, c.orig); got != c.want {
			t.Errorf("%s: %+v, muốn %+v", c.name, got, c.want)
		}
	}
}

// Kết quả truyền xuống chuỗi đơn đổi O → X → Y.
func TestHandDown(t *testing.T) {
	manual := handDown(Attribution{ReviewStatus: ReviewRejected, ReviewReason: reasonManual}, nil)
	own := Attribution{ReviewStatus: ReviewRejected, ReviewReason: reasonSelfPurchase}
	paid := Attribution{ReviewStatus: ReviewOK}
	for _, c := range []struct {
		name   string
		att    Attribution
		parent *origin
		want   origin
	}{
		{"đơn sau tự dính luật 1, người đã bỏ đơn gốc", own, &manual, origin{status: ReviewRejected, reason: reasonSelfPurchase, byPerson: true}},
		{"đơn sau máy không xét nữa, người đã bỏ đơn gốc", paid, &manual, origin{status: ReviewRejected, reason: reasonManual, byPerson: true}},
		{"máy loại, không ai bỏ", own, nil, origin{status: ReviewRejected, reason: reasonSelfPurchase}},
		{"đơn gốc máy loại, đơn sau đã trả", paid, &origin{status: ReviewRejected, reason: reasonSelfPurchase}, origin{status: ReviewRejected, reason: reasonSelfPurchase}},
	} {
		if got := handDown(c.att, c.parent); got != c.want {
			t.Errorf("%s: %+v, muốn %+v", c.name, got, c.want)
		}
	}
}
