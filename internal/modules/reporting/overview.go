package reporting

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/identity"
)

// Số của màn Tổng quan theo kênh bán và theo ngày (docs/plan/ky-thuat/tong-quan-may-chu.md, PR TQ-1): mọi đơn giao hàng
// tạo trong kỳ, ở mọi trạng thái, kể cả đơn hủy và đơn hoàn, đúng cách tính của Nhanh. Khác tổng quan BC01 (dashboard.go),
// nơi doanh số là đơn đã lên chưa hủy.

// OverviewParams là kỳ và các kho của đơn (WarehouseIDs rỗng: mọi kho).
type OverviewParams struct {
	Period       Period
	WarehouseIDs []uuid.UUID
}

// OverviewTrio là doanh thu (tiền hàng sau giảm, không gồm phí ship), số đơn, tổng số lượng sản phẩm của các dòng đơn.
type OverviewTrio struct{ Revenue, Orders, Items int64 }

func (a OverviewTrio) add(b OverviewTrio) OverviewTrio {
	return OverviewTrio{a.Revenue + b.Revenue, a.Orders + b.Orders, a.Items + b.Items}
}

// OverviewChannel là số của một kênh ở kỳ đang xem và ở kỳ liền trước cùng số ngày; dòng Tổng có Channel rỗng.
type OverviewChannel struct {
	Channel       string
	Now, Previous OverviewTrio
}

// OverviewDay là số của một ngày giờ Việt Nam (YYYY-MM-DD) và một kênh.
type OverviewDay struct {
	Date, Channel   string
	Revenue, Orders int64
}

// Overview là số của Tổng quan. Channels theo channelOrder: ba kênh luôn có dòng, unknown chỉ khi có đơn. Days chỉ của
// kỳ đang xem, theo ngày tăng dần; ngày, kênh không có đơn thì không có dòng.
type Overview struct {
	Total    OverviewChannel
	Channels []OverviewChannel
	Days     []OverviewDay
}

// SalesOverview tính Tổng quan của kỳ p.Period và kỳ liền trước cho phạm vi s bằng một câu, nên tổng các ngày, tổng các
// kênh và Tổng luôn khớp. Thiếu người bán hay thiếu kỳ → ErrBadParams.
func SalesOverview(ctx context.Context, tx pgx.Tx, s DataScope, p OverviewParams) (Overview, error) {
	rows, err := overviewRows(ctx, tx, s, p)
	if err != nil {
		return Overview{}, err
	}
	return foldOverview(p.Period, rows), nil
}

// overviewRow là số của một ngày giờ VN và một kênh, ở kỳ đang xem hay kỳ trước.
type overviewRow struct {
	Day, Channel string
	Trio         OverviewTrio
}

// foldOverview gom các dòng (theo ngày tăng dần): ngày trước ngày đầu của p thuộc kỳ trước (so chuỗi YYYY-MM-DD).
func foldOverview(p Period, rows []overviewRow) Overview {
	out := Overview{Channels: make([]OverviewChannel, 0, len(channelOrder)), Days: []OverviewDay{}}
	byChannel := map[string]OverviewChannel{}
	for _, r := range rows {
		c := byChannel[r.Channel]
		if r.Day < p.FromDay {
			c.Previous, out.Total.Previous = c.Previous.add(r.Trio), out.Total.Previous.add(r.Trio)
		} else {
			c.Now, out.Total.Now = c.Now.add(r.Trio), out.Total.Now.add(r.Trio)
			out.Days = append(out.Days, OverviewDay{Date: r.Day, Channel: r.Channel, Revenue: r.Trio.Revenue, Orders: r.Trio.Orders})
		}
		byChannel[r.Channel] = c
	}
	for _, name := range channelOrder {
		c, ok := byChannel[name]
		if !ok && name == UnknownKey {
			continue
		}
		c.Channel = name
		out.Channels = append(out.Channels, c)
	}
	return out
}

// Overview tính Tổng quan cho người gọi u, trả cả kỳ đã đọc. Kỳ sai → lỗi của ParsePeriod. Như Filters, không lấy chỗ
// của báo cáo (màn đầu tiên mọi người mở, và không có bản chạy nền); câu vẫn bị hạn giờ của TxReport.
func (r *Interactive) Overview(ctx context.Context, u identity.AuthUser, pp PeriodParams, warehouseIDs []uuid.UUID) (Period, Overview, error) {
	period, err := pp.Period()
	if err != nil {
		return Period{}, Overview{}, err
	}
	var out Overview
	err = r.readScoped(ctx, u, func(tx pgx.Tx, s DataScope) error {
		o, err := SalesOverview(ctx, tx, s, OverviewParams{Period: period, WarehouseIDs: warehouseIDs})
		out = o
		return err
	})
	if err != nil {
		return Period{}, Overview{}, fmt.Errorf("tổng quan theo kênh: %w", err)
	}
	return period, out, nil
}
