package history

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/conversation/internal/store"
	"elimaz.com.vn/crm/internal/platform/datadeletion"
)

// EraseCustomers là hàm dọn theo tenant (Task 607; ADR-49 mục 6; QĐ-607-7) cho dữ liệu chat của khách đã dọn 30 ngày
// (customers_v.purged_at) chưa có dấu conversation.erased_customers, tối đa datadeletion.ErasureBatch khách: khóa mọi
// hội thoại của khách (SKIP LOCKED, id tăng; thiếu dòng → để kỳ sau); xóa lịch sử sửa, ghi nhận chốt live, mọi tin
// (cờ app.retention như việc dọn hạn giữ); xóa hội thoại không còn hẹn gọi lại hay nhật ký gọi, hội thoại còn giữ thì
// bỏ đoạn trích, ảnh đại diện; ghi chú hẹn gọi lại, ghi chú cuộc gọi về rỗng (cờ app.erasure); đánh dấu xóa tệp đính kèm,
// ảnh đại diện không còn chỗ nào dùng; ghi dấu và gọi audit (nil → không ghi). Trả số khách đã dọn. Chạy lại được.
func EraseCustomers(ctx context.Context, tx pgx.Tx, now time.Time, audit datadeletion.ErasureAudit) (int64, error) {
	q := store.New(tx)
	ids, err := q.ErasureCandidates(ctx, datadeletion.ErasureBatch)
	if err != nil {
		return 0, fmt.Errorf("chọn khách cần dọn dữ liệu chat: %w", err)
	}
	return datadeletion.EraseEach(ctx, tx, ids, "conversation", audit, func(id uuid.UUID) (map[string]int64, bool, error) { //nolint:wrapcheck // lỗi đã bọc bên trong
		return eraseCustomer(ctx, tx, q, id, now)
	})
}

// eraseCustomer dọn một khách; ok false khi hội thoại đang bị giữ hay lượt khác đã ghi dấu (không đổi gì nhìn thấy
// được: cả tx của lượt đó vẫn đúng vì mọi câu chỉ xóa dữ liệu còn lại).
func eraseCustomer(ctx context.Context, tx pgx.Tx, q *store.Queries, id uuid.UUID, now time.Time) (map[string]int64, bool, error) {
	counts := map[string]int64{}
	total, err := q.CountCustomerConversations(ctx, id)
	if err != nil {
		return counts, false, fmt.Errorf("đếm hội thoại của khách cần dọn: %w", err)
	}
	convs, err := q.LockCustomerConversations(ctx, id)
	if err != nil {
		return counts, false, fmt.Errorf("khóa hội thoại của khách cần dọn: %w", err)
	}
	if len(convs) != int(total) {
		return counts, false, nil // có hội thoại đang bị giữ: kỳ sau
	}
	fileIDs, err := eraseConversations(ctx, q, convs, counts)
	if err != nil {
		return counts, false, err
	}
	if err := datadeletion.WithErasure(ctx, tx, func() error {
		n, err := q.BlankCallNotes(ctx, id)
		counts["callNotes"] = n
		return wrapErr("xóa ghi chú cuộc gọi của khách đã dọn", err)
	}); err != nil {
		return counts, false, err //nolint:wrapcheck // đã bọc
	}
	if counts["files"], err = countMarked(ctx, tx, q, fileIDs); err != nil {
		return counts, false, err
	}
	n, err := q.InsertErasedCustomer(ctx, store.InsertErasedCustomerParams{CustomerID: id, Now: now})
	if err != nil {
		return counts, false, fmt.Errorf("ghi dấu đã dọn dữ liệu chat: %w", err)
	}
	return counts, n == 1, nil
}

// eraseConversations xóa tin (kèm lịch sử sửa, ghi nhận chốt) của các hội thoại convs đã khóa, xóa hội thoại rỗng
// không còn hẹn/nhật ký gọi, làm rỗng phần còn giữ; ghi số dòng vào counts; trả tệp cần đánh dấu xóa.
func eraseConversations(ctx context.Context, q *store.Queries, convs []uuid.UUID, counts map[string]int64) ([]uuid.UUID, error) {
	if len(convs) == 0 {
		return nil, nil
	}
	if err := q.EnableRetention(ctx); err != nil {
		return nil, fmt.Errorf("bật cờ xóa tin: %w", err)
	}
	msgs, err := q.MessagesOfConversations(ctx, convs)
	if err != nil {
		return nil, fmt.Errorf("đọc tin của khách cần dọn: %w", err)
	}
	if len(msgs) > 0 {
		if _, err := q.DeleteRevisionsOfMessages(ctx, msgs); err != nil {
			return nil, fmt.Errorf("xóa lịch sử sửa của khách cần dọn: %w", err)
		}
		if _, err := q.DeleteClaimsOfMessages(ctx, msgs); err != nil {
			return nil, fmt.Errorf("xóa ghi nhận chốt của khách cần dọn: %w", err)
		}
	}
	atts, err := q.DeleteMessagesOfConversations(ctx, convs)
	if err != nil {
		return nil, fmt.Errorf("xóa tin của khách cần dọn: %w", err)
	}
	counts["messages"] = int64(len(atts))
	fileIDs := attachmentFiles(atts)
	gone, err := q.DeleteErasedConversations(ctx, convs)
	if err != nil {
		return nil, fmt.Errorf("xóa hội thoại của khách cần dọn: %w", err)
	}
	counts["conversations"] = int64(len(gone))
	for _, g := range gone {
		fileIDs = appendFile(fileIDs, g.AvatarFileID.Bytes, g.AvatarFileID.Valid)
	}
	kept, err := q.BlankKeptConversations(ctx, convs)
	if err != nil {
		return nil, fmt.Errorf("làm rỗng hội thoại còn giữ: %w", err)
	}
	for _, a := range kept {
		fileIDs = appendFile(fileIDs, a.Bytes, a.Valid)
	}
	if counts["reminderNotes"], err = q.BlankReminderNotes(ctx, convs); err != nil {
		return nil, fmt.Errorf("xóa ghi chú hẹn gọi lại: %w", err)
	}
	if err := q.DisableRetention(ctx); err != nil {
		return nil, fmt.Errorf("tắt cờ xóa tin: %w", err)
	}
	return fileIDs, nil
}

// countMarked đánh dấu xóa các tệp ids không còn chỗ dùng (markFiles của việc dọn hạn giữ); trả số tệp.
func countMarked(ctx context.Context, tx pgx.Tx, q *store.Queries, ids []uuid.UUID) (int64, error) {
	n, err := markFiles(ctx, tx, q, ids)
	return int64(n), err
}

// attachmentFiles trả mã tệp (không trùng) trong danh sách đính kèm của các tin đã xóa.
func attachmentFiles(atts [][]byte) []uuid.UUID {
	var out []uuid.UUID
	for _, raw := range atts {
		var items []struct {
			FileID *uuid.UUID `json:"fileId"`
		}
		if err := json.Unmarshal(raw, &items); err != nil {
			continue // đính kèm không đúng dạng: không có tệp để đánh dấu
		}
		for _, it := range items {
			if it.FileID != nil {
				out = appendFile(out, *it.FileID, true)
			}
		}
	}
	return out
}

// appendFile thêm id (khi valid) vào ids nếu chưa có.
func appendFile(ids []uuid.UUID, id uuid.UUID, valid bool) []uuid.UUID {
	if !valid || slices.Contains(ids, id) {
		return ids
	}
	return append(ids, id)
}

// wrapErr bọc err với việc đang làm; nil → nil.
func wrapErr(doing string, err error) error {
	if err == nil {
		return nil
	}
	return fmt.Errorf("%s: %w", doing, err)
}
