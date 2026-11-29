package customer

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/customer/internal/store"
)

// Nhóm khách dựng sẵn của màn Khách hàng (Task 576, HV19 rà UI 29/11): bộ lọc segment của List và các ô của
// CountSegments dùng cùng một định nghĩa (queries/customer/segments.sql, search.sql).
const (
	SegmentRegular       = "regular"        // khách quen: giao thành công ≥ RegularMinDelivered đơn
	SegmentFirstPurchase = "first_purchase" // đơn đầu tiên (trừ nháp, đã hủy) trong FirstPurchaseDays ngày qua
	SegmentLapsed        = "lapsed"         // đã mua, đơn gần nhất trước LapsedDays ngày
	SegmentProspect      = "prospect"       // chưa có đơn nào (trừ nháp, đã hủy)
)

// SegmentThresholds là ngưỡng của các nhóm khách. Chủ shop chốt mặc định 29/11 (DefaultSegmentThresholds); sửa trong
// Cài đặt là việc của task màn Khách hàng (M5 rà UI).
type SegmentThresholds struct {
	RegularMinDelivered, FirstPurchaseDays, LapsedDays int
}

// DefaultSegmentThresholds trả ngưỡng mặc định: khách quen ≥ 3 đơn thành công; mua lần đầu trong 30 ngày; lâu chưa
// mua > 90 ngày.
func DefaultSegmentThresholds() SegmentThresholds {
	return SegmentThresholds{RegularMinDelivered: 3, FirstPurchaseDays: 30, LapsedDays: 90}
}

// TagCount là số khách gốc mang một nhãn (ở bất kỳ hồ sơ nào của nhóm).
type TagCount struct {
	TagID uuid.UUID
	Count int
}

// SegmentCounts là số khách gốc của tenant theo nhóm dựng sẵn và theo nhãn (mọi nhãn, theo tên; nhãn chưa ai mang là 0).
type SegmentCounts struct {
	Total, Regular, FirstPurchase, Lapsed, Prospect int
	Tags                                            []TagCount
}

// CountSegments đếm khách gốc theo nhóm dựng sẵn với ngưỡng th, mốc now (tx của tenancy.WithTenant).
func CountSegments(ctx context.Context, tx pgx.Tx, now time.Time, th SegmentThresholds) (SegmentCounts, error) {
	q := store.New(tx)
	r, err := q.CountSegments(ctx, store.CountSegmentsParams{
		RegularMin:   int32(th.RegularMinDelivered), //nolint:gosec // ngưỡng nhỏ
		LapsedBefore: now.AddDate(0, 0, -th.LapsedDays),
		Since:        now.AddDate(0, 0, -th.FirstPurchaseDays),
	})
	if err != nil {
		return SegmentCounts{}, fmt.Errorf("đếm nhóm khách: %w", err)
	}
	tags, err := q.CountTaggedRoots(ctx)
	if err != nil {
		return SegmentCounts{}, fmt.Errorf("đếm khách theo nhãn: %w", err)
	}
	out := SegmentCounts{
		Total: int(r.Total), Regular: int(r.Regular), FirstPurchase: int(r.FirstPurchase), Lapsed: int(r.Lapsed),
		Prospect: int(r.Prospect), Tags: make([]TagCount, 0, len(tags)),
	}
	for _, t := range tags {
		out.Tags = append(out.Tags, TagCount{TagID: t.TagID, Count: int(t.N)})
	}
	return out, nil
}

// segmentParams đặt điều kiện nhóm segment (mốc now, ngưỡng th) vào tham số của ListRoots; segment rỗng: không lọc,
// lạ → ErrInvalidInput.
func segmentParams(p *store.ListRootsParams, segment string, now time.Time, th SegmentThresholds) error {
	switch segment {
	case "":
	case SegmentRegular:
		p.RegularMin = pgtype.Int4{Int32: int32(th.RegularMinDelivered), Valid: true} //nolint:gosec // ngưỡng nhỏ
	case SegmentFirstPurchase:
		p.FirstSince = pgtype.Timestamptz{Time: now.AddDate(0, 0, -th.FirstPurchaseDays), Valid: true}
	case SegmentLapsed:
		p.LapsedBefore = pgtype.Timestamptz{Time: now.AddDate(0, 0, -th.LapsedDays), Valid: true}
	case SegmentProspect:
		p.ProspectOnly = true
	default:
		return fmt.Errorf("nhóm khách %q: %w", segment, ErrInvalidInput)
	}
	return nil
}
