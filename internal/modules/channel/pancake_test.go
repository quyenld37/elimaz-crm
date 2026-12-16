package channel_test

import (
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/modules/channel/channeltest"
	"elimaz.com.vn/crm/internal/platform/logging"
)

func connectPancake(e *connEnv, pageID, token, kind string) (channel.ChannelAccount, error) {
	w := channel.Writer{Realtime: e.bus, RequestID: "req-p"}
	var a channel.ChannelAccount
	err := e.in(e.t.Context(), func(tx pgx.Tx) (err error) {
		a, err = w.Connect(e.t.Context(), tx, e.kr, channel.ConnectInput{
			Channel: channel.ChannelPancake, PageID: pageID, Name: "Nàng Công Sở", SellerID: e.seller,
			Token: logging.Secret(token), TokenKind: kind,
		}, e.actor)
		return err //nolint:wrapcheck // test
	})
	return a, err
}

// Chủ shop 15/12/2026: nối page Pancake bằng page_access_token → tài khoản pancake token pancake_page, không lệnh đăng
// ký webhook; loại token khác bị từ chối; lịch channel.pancake_poll ghi mỗi kỳ 15 giây một lệnh hỏi bù 2 phút gần nhất
// cho page Pancake active (Page Facebook nối thẳng không có), hai lần chạy cùng kỳ chỉ một lệnh; ngắt → xóa token ngay,
// không lệnh hủy.
func TestPancake_ConnectAndPoll(t *testing.T) {
	t.Parallel()
	a := channeltest.NewConnectorAdapter(channel.ChannelPancake)
	e := newConnEnvFor(t, a, a)
	if _, err := connectPancake(e, "1487628587763358", "pk-token", channel.TokenPageUser); !errors.Is(err, channel.ErrInvalidTokenKind) {
		t.Fatalf("token page_user cho Pancake: %v, muốn ErrInvalidTokenKind", err)
	}
	acc, err := connectPancake(e, "1487628587763358", "pk-token", channel.TokenPancakePage)
	if err != nil {
		t.Fatal(err)
	}
	if acc.Channel != channel.ChannelPancake || acc.TokenKind != channel.TokenPancakePage || acc.Status != channel.StatusActive {
		t.Fatalf("tài khoản = %+v", acc)
	}
	if ps := e.payloads(channel.SubscribePageKind); len(ps) != 0 {
		t.Fatalf("lệnh đăng ký webhook = %v, muốn không có", ps)
	}
	now := time.Date(2026, 12, 16, 9, 0, 7, 0, vn())
	e.clock.Set(now)
	e.runSchedule(channel.PancakePollSchedule)
	e.runSchedule(channel.PancakePollSchedule)
	if ps := e.payloads(channel.BackfillKind); len(ps) != 1 || !strings.Contains(ps[0], acc.ID.String()) {
		t.Fatalf("lệnh hỏi = %v, muốn 1", ps)
	}
	e.staff.DrainJobs(t, e.worker)
	bf := a.Calls(channeltest.OpBackfill)
	if len(bf) != 1 || !bf[0].Since.Equal(now.Add(-2*time.Minute)) || bf[0].Token != "pk-token" {
		t.Fatalf("lần hỏi = %+v", bf)
	}
	e.clock.Set(now.Add(15 * time.Second))
	e.runSchedule(channel.PancakePollSchedule)
	if ps := e.payloads(channel.BackfillKind); len(ps) != 2 {
		t.Fatalf("kỳ sau: lệnh hỏi = %d, muốn 2", len(ps))
	}
	e.staff.DrainJobs(t, e.worker)
	off := e.disconnect(acc.ID)
	if off.Status != channel.StatusDisconnected || off.TokenKind != "" {
		t.Fatalf("sau khi ngắt = %+v, muốn disconnected, hết token", off)
	}
	if ps := e.payloads(channel.UnsubscribePageKind); len(ps) != 0 {
		t.Fatalf("lệnh hủy webhook = %v, muốn không có", ps)
	}
	e.clock.Set(now.Add(time.Minute))
	e.runSchedule(channel.PancakePollSchedule)
	if ps := e.payloads(channel.BackfillKind); len(ps) != 2 {
		t.Fatalf("page đã ngắt vẫn được hỏi: %d lệnh", len(ps))
	}
}

// Page Facebook nối thẳng không có lệnh hỏi Pancake; token pancake_page không dùng cho kênh khác.
func TestPancake_PollOnlyPancake(t *testing.T) {
	t.Parallel()
	e := newConnEnv(t)
	e.mustConnect("1001", "Shop Một", "EAAB-page-1", channel.TokenPageUser)
	if _, err := e.connect("1002", "Shop Hai", "x", channel.TokenPancakePage); !errors.Is(err, channel.ErrInvalidTokenKind) {
		t.Fatalf("token pancake_page cho Facebook: %v", err)
	}
	e.staff.DrainJobs(t, e.worker)
	e.clock.Set(time.Date(2026, 12, 16, 9, 0, 0, 0, vn()))
	e.runSchedule(channel.PancakePollSchedule)
	if ps := e.payloads(channel.BackfillKind); len(ps) != 0 {
		t.Fatalf("lệnh hỏi Pancake cho Page Facebook = %v", ps)
	}
}
