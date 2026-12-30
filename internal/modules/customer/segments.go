package customer

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/customer/internal/store"
	"elimaz.com.vn/crm/internal/platform/db"
)

// Nhóm khách dựng sẵn của màn Khách hàng (Task 576, HV19 rà UI 29/11; bốn nhóm của Nhanh từ Task 573, QĐ-573-1): mỗi khách
// gốc thuộc đúng một nhóm theo thứ tự ưu tiên của biểu thức CASE trong queries/customer/segments.sql và search.sql
// (bộ lọc segment của List và các ô của CountSegments dùng cùng một định nghĩa).
const (
	SegmentProspect   = "prospect"    // Tiềm năng: chưa có đơn nào (trừ nháp, đã hủy)
	SegmentLapsed     = "lapsed"      // Lâu không mua: đơn gần nhất trước LapsedDays ngày
	SegmentBigSpender = "big_spender" // Mua nhiều: đã chi ≥ BigSpendMin đồng
	SegmentFrequent   = "frequent"    // Mua thường xuyên: giao thành công ≥ FrequentMinDelivered đơn
	SegmentCommon     = "common"      // Phổ thông: còn lại
)

// SegmentThresholds là ngưỡng của các nhóm khách; sửa được (LoadSegmentSettings, SaveSegmentSettings).
type SegmentThresholds struct {
	FrequentMinDelivered int   `json:"frequentMinDelivered"`
	BigSpendMin          int64 `json:"bigSpendMin"` // đồng
	LapsedDays           int   `json:"lapsedDays"`
}

// DefaultSegmentThresholds trả ngưỡng mặc định: mua thường xuyên ≥ 3 đơn giao thành công; mua nhiều ≥ 5.000.000 đ
// (QĐ-573-2); lâu không mua > 90 ngày (chủ shop chốt 29/11).
func DefaultSegmentThresholds() SegmentThresholds {
	return SegmentThresholds{FrequentMinDelivered: 3, BigSpendMin: 5_000_000, LapsedDays: 90}
}

// TagCount là số khách gốc mang một nhãn (ở bất kỳ hồ sơ nào của nhóm).
type TagCount struct {
	TagID uuid.UUID
	Count int
}

// SegmentCounts là số khách gốc của tenant theo nhóm dựng sẵn và theo nhãn (mọi nhãn, theo tên; nhãn chưa ai mang là 0).
type SegmentCounts struct {
	Total, Common, Lapsed, Frequent, BigSpender, Prospect int
	Tags                                                  []TagCount
}

// CountSegments đếm khách gốc theo nhóm dựng sẵn với ngưỡng th, mốc now (tx của tenancy.WithTenant); level khác nil thì chỉ
// khách đang ở hạng đó.
func CountSegments(ctx context.Context, tx pgx.Tx, now time.Time, th SegmentThresholds, level *uuid.UUID) (SegmentCounts, error) {
	q := store.New(tx)
	r, err := q.CountSegments(ctx, store.CountSegmentsParams{
		FrequentMin:  int32(th.FrequentMinDelivered), //nolint:gosec // ngưỡng đã qua Validate
		LapsedBefore: now.AddDate(0, 0, -th.LapsedDays),
		BigSpendMin:  th.BigSpendMin,
		LevelID:      db.NullUUID(level),
	})
	if err != nil {
		return SegmentCounts{}, fmt.Errorf("đếm nhóm khách: %w", err)
	}
	tags, err := q.CountTaggedRoots(ctx, db.NullUUID(level))
	if err != nil {
		return SegmentCounts{}, fmt.Errorf("đếm khách theo nhãn: %w", err)
	}
	out := SegmentCounts{
		Total: int(r.Total), Common: int(r.Common), Lapsed: int(r.Lapsed), Frequent: int(r.Frequent),
		BigSpender: int(r.BigSpender), Prospect: int(r.Prospect), Tags: make([]TagCount, 0, len(tags)),
	}
	for _, t := range tags {
		out.Tags = append(out.Tags, TagCount{TagID: t.TagID, Count: int(t.N)})
	}
	return out, nil
}

// segmentParams đặt nhóm segment (mốc now, ngưỡng th) vào tham số của ListRoots; segment rỗng: không lọc, lạ →
// ErrInvalidInput.
func segmentParams(p *store.ListRootsParams, segment string, now time.Time, th SegmentThresholds) error {
	switch segment {
	case "":
	case SegmentProspect, SegmentLapsed, SegmentBigSpender, SegmentFrequent, SegmentCommon:
		p.Segment = pgtype.Text{String: segment, Valid: true}
	default:
		return fmt.Errorf("nhóm khách %q: %w", segment, ErrInvalidInput)
	}
	p.LapsedBefore = now.AddDate(0, 0, -th.LapsedDays)
	p.BigSpendMin = th.BigSpendMin
	p.FrequentMin = int32(th.FrequentMinDelivered) //nolint:gosec // ngưỡng đã qua Validate
	return nil
}
