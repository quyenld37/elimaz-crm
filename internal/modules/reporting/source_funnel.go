package reporting

import (
	"cmp"
	"context"
	"fmt"
	"slices"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/queries/orderview"
)

// Báo cáo Kênh bán và nguồn (PR BC-4): cùng tập đơn, cùng cột với ma trận trạng thái, gộp thành bốn nhóm.

// FunnelParams là tham số của báo cáo kênh bán; mỗi danh sách rỗng là không lọc.
type FunnelParams struct {
	Period                           Period
	Basis                            DateBasis
	WarehouseIDs, PageIDs, SourceIDs []uuid.UUID
	Channels                         []string
}

// FunnelRow là một dòng: cả kênh (SourceID nil, NoSource false), một nguồn của kênh, hay phần không rõ nguồn của kênh
// (NoSource true). Created: mọi đơn; Lost: cả cột Hủy (gồm Hết hàng) và Chuyển hoàn; Net = Created − Lost; Delivered:
// cột Thành công.
type FunnelRow struct {
	Channel                       string
	SourceID                      *uuid.UUID
	NoSource                      bool
	Label                         string
	Created, Lost, Net, Delivered StatusCell
}

// addColumn cộng một ô của cột col vào các nhóm.
func (r *FunnelRow) addColumn(col orderview.ReportColumn, c StatusCell) {
	r.Created = r.Created.add(c)
	if orderview.ReportLost(col) {
		r.Lost = r.Lost.add(c)
	} else {
		r.Net = r.Net.add(c)
	}
	if col == orderview.ReportDelivered {
		r.Delivered = r.Delivered.add(c)
	}
}

// SourceFunnel tính báo cáo kênh bán cho phạm vi s bằng một câu: mỗi kênh có đơn một dòng, ngay sau là các nguồn của
// kênh. Lọc Page ngoài phạm vi → ErrPageForbidden; thiếu người bán, thiếu kỳ, cơ sở ngày hay kênh lạ → ErrBadParams.
func SourceFunnel(ctx context.Context, tx pgx.Tx, s DataScope, p FunnelParams) (rows []FunnelRow, total FunnelRow, err error) {
	if err := checkPageFilter(s, OrderFilter{PageIDs: p.PageIDs}); err != nil {
		return nil, FunnelRow{}, err
	}
	for _, c := range p.Channels {
		if !channelSet[c] {
			return nil, FunnelRow{}, fmt.Errorf("kênh %q: %w", c, ErrBadParams)
		}
	}
	cells, err := funnelCells(ctx, tx, s, p)
	if err != nil {
		return nil, FunnelRow{}, err
	}
	return foldFunnel(cells)
}

// funnelCell là một ô đọc từ database; SourceID nil là không rõ nguồn.
type funnelCell struct {
	Channel  string
	SourceID *uuid.UUID
	Name     string
	Column   string
	Cell     StatusCell
}

// foldFunnel gom các ô thành dòng kênh, dòng nguồn và Tổng.
func foldFunnel(cells []funnelCell) (rows []FunnelRow, total FunnelRow, err error) {
	rows, total = []FunnelRow{}, FunnelRow{Label: totalLabel}
	at := map[string]int{}
	row := func(key string, r FunnelRow) *FunnelRow {
		i, ok := at[key]
		if !ok {
			i = len(rows)
			at[key], rows = i, append(rows, r)
		}
		return &rows[i]
	}
	for _, c := range cells {
		col := orderview.ReportColumn(c.Column)
		if !slices.Contains(orderview.ReportColumns(), col) {
			return nil, FunnelRow{}, fmt.Errorf("cột %q: %w", c.Column, errUnknownColumn)
		}
		source := FunnelRow{Channel: c.Channel, SourceID: c.SourceID, NoSource: c.SourceID == nil, Label: noSourceLabel}
		if c.SourceID != nil {
			source.Label = orDefault(c.Name, unknownLabel)
		}
		row(c.Channel, FunnelRow{Channel: c.Channel, Label: rowLabel(DimChannel, c.Channel, "")}).addColumn(col, c.Cell)
		row(c.Channel+"/"+source.sourceKey(), source).addColumn(col, c.Cell)
		total.addColumn(col, c.Cell)
	}
	slices.SortFunc(rows, compareFunnel)
	return rows, total, nil
}

// sourceKey là khóa nguồn của dòng: rỗng với dòng cả kênh, NoneKey khi không rõ nguồn.
func (r FunnelRow) sourceKey() string {
	switch {
	case r.SourceID != nil:
		return r.SourceID.String()
	case r.NoSource:
		return NoneKey
	}
	return ""
}

// compareFunnel: kênh theo channelOrder; trong kênh, dòng cả kênh trước, rồi nguồn theo tên, không rõ nguồn cuối.
func compareFunnel(a, b FunnelRow) int {
	aKey, bKey := a.sourceKey(), b.sourceKey()
	if c := cmp.Compare(slices.Index(channelOrder, a.Channel), slices.Index(channelOrder, b.Channel)); c != 0 {
		return c
	}
	if (aKey == "") != (bKey == "") {
		if aKey == "" {
			return -1
		}
		return 1
	}
	return compareNamed(aKey, a.Label, bKey, b.Label)
}

// SourceFunnel tính báo cáo kênh bán cho người gọi u, như Interactive.StatusMatrix.
func (r *Interactive) SourceFunnel(ctx context.Context, u identity.AuthUser, pp PeriodParams, p FunnelParams,
) (period Period, rows []FunnelRow, total FunnelRow, err error) {
	if p.Period, err = pp.Period(); err != nil {
		return Period{}, nil, FunnelRow{}, err
	}
	if err = r.readScoped(ctx, u, func(tx pgx.Tx, s DataScope) (err error) {
		rows, total, err = SourceFunnel(ctx, tx, s, p)
		return err
	}); err != nil {
		return Period{}, nil, FunnelRow{}, fmt.Errorf("kênh bán và nguồn: %w", err)
	}
	return p.Period, rows, total, nil
}
