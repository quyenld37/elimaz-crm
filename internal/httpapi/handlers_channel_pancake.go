package httpapi

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// Nối trang Pancake từ màn Kênh kết nối (docs/plan/hop-chat.md, việc 7), cùng việc với lệnh crm pancake-connect. Mã truy cập
// của trang chỉ đi vào: không log, không audit, không có trong câu trả lời.

const (
	// opConnectPancakePage: thân có mã truy cập, mã băm thân lưu cùng khóa chống trùng được bọc HMAC (requestHash).
	opConnectPancakePage = "connectPancakePage"
	// pancakeHistoryDays là số ngày tin kéo về khi nối trang.
	pancakeHistoryDays = 7
)

// errPancakeName: tên trang chỉ có khoảng trắng (422 invalid_input).
var errPancakeName = errors.New("httpapi: thiếu tên trang")

// pancakeReady: tiến trình có khóa mã hóa để lưu được mã truy cập; không thì channel.ErrNoKeyring (503).
func (h *handler) pancakeReady() error {
	if h.d.ChannelKeys == nil {
		return channel.ErrNoKeyring
	}
	return nil
}

// CheckPancakePage (POST /api/v1/channels/pancake/check): đọc thử hội thoại của trang bằng mã truy cập, không ghi gì.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CheckPancakePage(ctx context.Context, req *gen.CheckPancakePageRequest) (gen.CheckPancakePageRes, error) {
	if err := h.pancakeReady(); err != nil {
		return nil, err
	}
	name, err := channel.CheckPancake(ctx, h.d.Channels, req.PageId, logging.Secret(req.Token))
	if err != nil {
		return nil, fmt.Errorf("kiểm trang Pancake: %w", err)
	}
	out := &gen.PancakePageCheck{Platform: gen.ChannelPlatform(channel.PlatformOf(channel.ChannelPancake, req.PageId))}
	if name != "" {
		out.Name = gen.NewOptString(name)
	}
	return out, nil
}

// ConnectPancakePage (POST /api/v1/channels/pancake/pages): kiểm mã truy cập ngoài transaction, rồi nối trang và ghi lệnh
// kéo tin pancakeHistoryDays ngày trong một WriteTx.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ConnectPancakePage(ctx context.Context, req *gen.ConnectPancakePageRequest, _ gen.ConnectPancakePageParams) (gen.ConnectPancakePageRes, error) {
	name := strings.TrimSpace(req.Name)
	if name == "" {
		return nil, errPancakeName
	}
	if err := h.pancakeReady(); err != nil {
		return nil, err
	}
	token := logging.Secret(req.Token)
	if _, err := channel.CheckPancake(ctx, h.d.Channels, req.PageId, token); err != nil {
		return nil, fmt.Errorf("kiểm trang Pancake: %w", err)
	}
	since := h.now().UTC().AddDate(0, 0, -pancakeHistoryDays)
	return h.channelChange(ctx, "nối trang Pancake", func(tx pgx.Tx, w channel.Writer, u identity.AuthUser) (channel.ChannelAccount, error) {
		seller, err := catalog.DefaultSeller(ctx, tx)
		if err != nil {
			return channel.ChannelAccount{}, fmt.Errorf("đọc người bán của shop: %w", err)
		}
		acc, err := w.Connect(ctx, tx, h.d.ChannelKeys, channel.ConnectInput{
			Channel: channel.ChannelPancake, PageID: req.PageId, Name: name, SellerID: seller, Token: token,
			TokenKind: channel.TokenPancakePage,
		}, u)
		if err != nil {
			return channel.ChannelAccount{}, err //nolint:wrapcheck // channel đã bọc
		}
		// Mỗi lần nối một lệnh kéo: trang mất kết nối rồi nối lại trong ngày vẫn phải lấy đủ tin đã lỡ (tin trùng bị bỏ theo
		// mã tin).
		dedupe := "pancake-connect:" + acc.ID.String() + ":" + uuid.NewString()
		if err := channel.EnqueueBackfill(ctx, tx, acc, since, dedupe); err != nil {
			return channel.ChannelAccount{}, err //nolint:wrapcheck // channel đã bọc
		}
		return acc, nil
	})
}
