package httpapi

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/conversation"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/db"
)

const (
	// opUploadMedia là operation có cổng riêng mediaGate.
	opUploadMedia = "uploadConversationMedia"
	// maxMediaUploads: số tệp đi qua máy chủ cùng lúc (mỗi tệp tới 15 MB nằm trong bộ nhớ).
	maxMediaUploads = 4
	// mediaReadTimeout: hạn nhận trọn thân tệp; máy chủ không đặt hạn đọc chung, thiếu nó thì vài mạng chậm giữ hết chỗ.
	mediaReadTimeout = 2 * time.Minute
)

// mediaGate đứng trước chống trùng (bước đó đọc trọn thân) của uploadConversationMedia: hết chỗ → 503 retry_later; không
// được gửi (quyền, chỉ xem, cửa sổ, kênh không nhận) → từ chối khi chưa đọc thân; loại tệp nhận dạng theo các byte đầu,
// quá cỡ của loại → 413. Giữ chỗ tới khi trả lời xong.
func mediaGate(d Deps, next http.Handler) http.Handler {
	h := &handler{d: d}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case d.mediaSlots <- struct{}{}:
			defer func() { <-d.mediaSlots }()
		default:
			writeRetryLater(w, r)
			return
		}
		conv, err := uuid.Parse(r.PathValue("id"))
		if err != nil {
			writeError(w, r, http.StatusBadRequest, codeBadRequest)
			return
		}
		if _, err := h.checkMedia(r.Context(), conv); err != nil {
			writeHandlerError(d, w, r, err)
			return
		}
		rc := http.NewResponseController(w)
		_ = rc.SetReadDeadline(time.Now().Add(mediaReadTimeout)) // writer không hỗ trợ hạn (test): đọc không hạn
		body := bufio.NewReader(&mediaReader{r: r.Body, rc: rc})
		head, _ := body.Peek(conversation.MediaSniffLen) // tệp ngắn hay lỗi đọc: SniffMedia từ chối
		typ, err := conversation.SniffMedia(head)
		if err == nil && r.ContentLength > typ.MaxBytes {
			err = conversation.ErrMediaTooLarge
		}
		if err != nil {
			writeHandlerError(d, w, r, err)
			return
		}
		r.Body = http.MaxBytesReader(w, struct {
			io.Reader
			io.Closer
		}{body, r.Body}, typ.MaxBytes)
		next.ServeHTTP(w, r)
	})
}

// mediaReader đọc thân tệp dưới mediaReadTimeout. Đọc xong hay lỗi thì bỏ hạn: hạn còn lại sẽ hủy yêu cầu khi đang gọi
// kênh. Quá hạn → db.ErrRetryLater (503).
type mediaReader struct {
	r  io.Reader
	rc *http.ResponseController
}

func (m *mediaReader) Read(p []byte) (int, error) {
	n, err := m.r.Read(p)
	if err != nil {
		_ = m.rc.SetReadDeadline(time.Time{})
	}
	if errors.Is(err, os.ErrDeadlineExceeded) {
		return n, fmt.Errorf("nhận tệp quá hạn: %w", db.ErrRetryLater)
	}
	return n, err //nolint:wrapcheck // io.EOF và lỗi cỡ giữ nguyên
}

// checkMedia chạy conversation.CheckMedia trong một transaction chỉ đọc ngắn.
func (h *handler) checkMedia(ctx context.Context, conv uuid.UUID) (conversation.MediaTarget, error) {
	var t conversation.MediaTarget
	err := h.inventoryRead(ctx, func(tx pgx.Tx, u identity.AuthUser) (err error) {
		t, err = conversation.CheckMedia(ctx, tx, h.sendEnv(ctx), h.d.ChannelKeys, u, conv, h.now())
		return err //nolint:wrapcheck // sentinel của conversation
	})
	if err != nil {
		return conversation.MediaTarget{}, fmt.Errorf("kiểm hội thoại nhận tệp: %w", err)
	}
	return t, nil
}

// UploadConversationMedia (POST /api/v1/conversations/{id}/media, conversation.reply trên Page của hội thoại): đưa một
// ảnh, video của nhân viên thẳng lên kênh rồi ghi mã tệp (HC-5). mediaGate đã kiểm quyền, loại, cỡ; ở đây kiểm lại vì
// đọc thân có thể lâu. Gọi kênh ngoài transaction. Nội dung không vào kho tệp, database, log.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) UploadConversationMedia(ctx context.Context, req gen.UploadConversationMediaReq, params gen.UploadConversationMediaParams,
) (gen.UploadConversationMediaRes, error) {
	data, err := mediaBytes(req.Data)
	if err != nil {
		return nil, err
	}
	typ, err := conversation.SniffMedia(data)
	if err != nil {
		return nil, fmt.Errorf("nhận dạng tệp gửi khách: %w", err)
	}
	t, err := h.checkMedia(ctx, params.ID)
	if err != nil {
		return nil, err
	}
	start := time.Now()
	contentID, err := t.Upload(ctx, typ, data)
	h.d.Logger.LogAttrs(ctx, slog.LevelInfo, "tải tệp lên kênh", slog.String("kind", typ.Kind), slog.Int("size", len(data)),
		slog.Int64("ms", time.Since(start).Milliseconds()), slog.Bool("ok", err == nil),
		slog.String("code", conversation.UploadLabel(err)))
	if err != nil {
		return nil, fmt.Errorf("gửi tệp lên kênh: %w", err)
	}
	size := int64(len(data))
	out, err := h.refusableWrite(ctx, http.StatusCreated, isConversationRefusal, "ghi tệp vừa tải lên kênh",
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			m, err := conversation.SaveMedia(ctx, tx, u, t, typ, contentID, size, h.now())
			if err != nil {
				return nil, err //nolint:wrapcheck // sentinel của conversation
			}
			return &gen.ConversationMedia{MediaId: m.ID, Kind: gen.ConversationMediaKind(m.Kind), ExpiresAt: m.ExpiresAt}, nil
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.ConversationMedia), nil //nolint:forcetypeassert // fn trên trả *gen.ConversationMedia
}

// mediaBytes lấy nội dung tệp: thân đã nằm trong bộ nhớ (idempotent) thì dùng thẳng.
func mediaBytes(r io.Reader) ([]byte, error) {
	if b, ok := r.(*bufferedBody); ok {
		return b.raw, nil
	}
	data, err := io.ReadAll(r)
	if err != nil {
		return nil, fmt.Errorf("đọc tệp gửi khách: %w", err)
	}
	return data, nil
}
