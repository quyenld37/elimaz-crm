package httpapi

import (
	"cmp"
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/reporting"
	"elimaz.com.vn/crm/internal/queries"
)

// Vùng báo cáo: bán chạy (Task M6-09 = 232). Đọc kỳ, mức, cơ sở, limit; chạy tại chỗ qua runReport; đổi kết quả sang
// gen.SalesBestSellersReport. limit ngoài 1–500 do ogen chặn theo hợp đồng (400 bad_params).

// GetSalesBestSellers (GET /api/v1/reports/sales/best-sellers).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetSalesBestSellers(ctx context.Context, params gen.GetSalesBestSellersParams) (gen.GetSalesBestSellersRes, error) {
	p := &reporting.BestSellersParams{
		PeriodParams: reporting.PeriodParams{From: reportDay(params.From), To: reportDay(params.To)},
		Level:        string(params.Level.Or(gen.GetSalesBestSellersLevelSku)),
		Basis:        string(params.Basis.Or(gen.GetSalesBestSellersBasisPlaced)),
		Limit:        int(params.Limit.Or(reporting.DefaultBestSellersLimit)),
	}
	wh, ok := params.WarehouseId.Get()
	if ok {
		u, authed := authUser(ctx)
		if !authed {
			return nil, errNoAuthUser
		}
		if err := canAt(u, wh, permInvRead); err != nil {
			return nil, err
		}
		p.WarehouseID = &wh
	}
	res, bg, err := h.runReport(ctx, reporting.KeyBestSellers, p)
	if err != nil {
		return nil, err
	}
	if bg != nil {
		r := gen.NewRunInBackgroundSalesBestSellersResponse(*bg)
		return &r, nil
	}
	out, err := bestSellersOut(p, res)
	if err != nil {
		return nil, err
	}
	if err := h.bestSellerExtras(ctx, wh, &out); err != nil {
		return nil, err
	}
	r := gen.NewSalesBestSellersReportSalesBestSellersResponse(out)
	return &r, nil
}

// ListTopSellers (GET /api/v1/reports/sales/top-sellers, PR BC-3).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListTopSellers(ctx context.Context, params gen.ListTopSellersParams) (gen.ListTopSellersRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	period, rep, err := h.d.Reports.TopSellers(ctx, u,
		reporting.PeriodParams{From: reportDay(params.From), To: reportDay(params.To)},
		reporting.SellersParams{
			Level: string(params.Level.Or("")), Sort: string(params.Sort.Or("")), Dir: string(params.Dir.Or("")),
			CategoryIDs: params.CategoryIds, WarehouseIDs: params.WarehouseIds, Q: params.Q.Or(""),
			Limit: params.Limit.Or(0), Offset: params.Offset.Or(0),
		})
	if err != nil {
		return nil, fmt.Errorf("bán chạy: %w", err)
	}
	keys := make([]queries.ItemKey, len(rep.Rows))
	for i, r := range rep.Rows {
		keys[i] = queries.ItemKey{ProductID: r.ProductID}
		if r.VariantID != nil {
			keys[i].VariantID = *r.VariantID
		}
	}
	extras, err := h.itemExtras(ctx, u, uuid.Nil, keys)
	if err != nil {
		return nil, err
	}
	seeCost := identity.Can(u, permCostRead, nil)
	out := &gen.TopSellersReport{
		Period: reportPeriod(period), Rows: make([]gen.TopSellerRow, len(rep.Rows)),
		Total: topSellerSums(rep.Total, seeCost), Count: gen.ReportCount(rep.Count),
	}
	for i, r := range rep.Rows {
		out.Rows[i] = gen.TopSellerRow{
			ProductId: r.ProductID, VariantId: optUUIDOut(r.VariantID), Sku: r.SKU, Name: r.Name,
			Color: gen.OptString{Value: r.Color, Set: r.Color != ""}, Size: gen.OptString{Value: r.Size, Set: r.Size != ""},
			Cover: extras[i].cover, Sums: topSellerSums(r.SellerSums, seeCost),
		}
	}
	return out, nil
}

// topSellerSums đổi các số của một dòng hay của Tổng; seeCost sai thì không có khóa profit, missingCost.
func topSellerSums(s reporting.SellerSums, seeCost bool) gen.TopSellerSums {
	out := gen.TopSellerSums{
		Sold: gen.ReportCount(s.Sold), Returned: gen.ReportCount(s.Returned),
		SoldAmount: gen.Money(s.SoldAmount), ReturnedAmount: gen.Money(s.ReturnedAmount),
		Discount: gen.SignedMoney(s.Discount), Revenue: gen.SignedMoney(s.Revenue),
	}
	if s.OnHand != nil {
		out.OnHand = gen.NewOptInt64(*s.OnHand)
	}
	if seeCost {
		out.Profit = gen.NewOptSignedMoney(gen.SignedMoney(s.Profit))
		out.MissingCost = gen.NewOptReportCount(gen.ReportCount(s.MissingCost))
	}
	return out
}

// bestSellerExtras thêm ảnh (cover) và, khi wh khác uuid.Nil (đã kiểm inventory.read ở kho đó), số có thể bán
// (available) vào các dòng của bản xem tại chỗ (Task 587). Kết quả chạy nền giữ như cũ (không có hai trường này).
func (h *handler) bestSellerExtras(ctx context.Context, wh uuid.UUID, out *gen.SalesBestSellersReport) error {
	u, ok := authUser(ctx)
	if !ok {
		return errNoAuthUser
	}
	keys := make([]queries.ItemKey, len(out.Rows))
	for i, r := range out.Rows {
		keys[i] = queries.ItemKey{ProductID: r.ProductId, VariantID: r.VariantId.Or(uuid.Nil)}
	}
	extras, err := h.itemExtras(ctx, u, wh, keys)
	if err != nil {
		return err
	}
	for i, x := range extras {
		out.Rows[i].Cover, out.Rows[i].Available = x.cover, x.available
	}
	return nil
}

// itemExtra là ảnh và số có thể bán của một dòng bán chạy, ở kiểu của hợp đồng.
type itemExtra struct {
	cover     gen.OptProductCover
	available gen.OptInt64
}

// itemExtras đọc ảnh và (wh khác uuid.Nil) số có thể bán của các dòng keys, cùng thứ tự: một câu queries.ItemExtras trong
// transaction đọc của người bán mặc định, đường dẫn ảnh bằng một lời gọi catalog.ResolveImages.
func (h *handler) itemExtras(ctx context.Context, u identity.AuthUser, wh uuid.UUID, keys []queries.ItemKey) ([]itemExtra, error) {
	out := make([]itemExtra, len(keys))
	if len(keys) == 0 {
		return out, nil
	}
	var (
		extras map[queries.ItemKey]queries.ItemExtra
		imgs   []catalog.Image
		owners []int
	)
	err := h.readAsDefaultSeller(ctx, u, func(tx pgx.Tx, seller uuid.UUID) (err error) {
		if extras, err = queries.ItemExtras(ctx, tx, seller, wh, keys); err != nil {
			return err //nolint:wrapcheck // queries đã bọc
		}
		imgs, owners = imgs[:0], owners[:0]
		for i, k := range keys {
			if c := extras[k].Cover; c != nil {
				imgs = append(imgs, catalog.Image{ID: c.ImageID, FileID: c.FileID})
				owners = append(owners, i)
			}
		}
		return catalog.ResolveImages(ctx, tx, imgs, h.imageView())
	})
	if err != nil {
		return nil, fmt.Errorf("ảnh, tồn của bán chạy: %w", err)
	}
	for i, k := range keys {
		if a := extras[k].Available; a != nil {
			out[i].available = gen.NewOptInt64(*a)
		}
	}
	for j, img := range imgs {
		out[owners[j]].cover = gen.NewOptProductCover(gen.ProductCover{
			ImageId: img.ID, Status: gen.ProductCoverStatus(img.Status), Variants: imageVariantsOut(img.Variants),
		})
	}
	return out, nil
}

// bestSellersOut đổi kết quả bán chạy (tham số p) sang kiểu của hợp đồng (GET và lần chạy nền dùng chung); mức, cơ
// sở bỏ trống là sku, placed như module.
func bestSellersOut(p *reporting.BestSellersParams, res any) (gen.SalesBestSellersReport, error) {
	rep, ok := res.(reporting.BestSellersReport)
	if !ok {
		return gen.SalesBestSellersReport{}, fmt.Errorf("kết quả bán chạy kiểu %T", res)
	}
	period, err := paramsPeriod(p.PeriodParams)
	if err != nil {
		return gen.SalesBestSellersReport{}, err
	}
	rows := make([]gen.SalesBestSellerRow, 0, len(rep.Rows))
	for _, r := range rep.Rows {
		row := gen.SalesBestSellerRow{
			ProductId: r.ProductID, VariantId: optUUIDOut(r.VariantID), Sku: optStringOut(r.SKU), Name: r.Name,
			Color: optStringOut(r.Color), Size: optStringOut(r.Size), Quantity: gen.ReportCount(r.Quantity),
			Orders: gen.ReportCount(r.Orders), GoodsAmount: gen.Money(r.GoodsAmount),
			ReturnedQuantity: gen.ReportCount(r.ReturnedQuantity),
		}
		for _, z := range r.Sizes {
			row.Sizes = append(row.Sizes, gen.SalesBestSellerRowSizesItem{Size: z.Size, Quantity: gen.ReportCount(z.Quantity)})
		}
		rows = append(rows, row)
	}
	var summary gen.OptSalesBestSellersSummary
	if sm := rep.Summary; sm != nil {
		v := gen.SalesBestSellersSummary{
			Quantity: gen.ReportCount(sm.Quantity), PreviousQuantity: gen.ReportCount(sm.PreviousQuantity),
		}
		if sm.LowCover != nil {
			v.LowCover = gen.NewOptReportCount(gen.ReportCount(*sm.LowCover))
		}
		if sm.UnsoldInStock != nil {
			v.UnsoldInStock = gen.NewOptReportCount(gen.ReportCount(*sm.UnsoldInStock))
		}
		summary = gen.NewOptSalesBestSellersSummary(v)
	}
	return gen.SalesBestSellersReport{
		Summary: summary,
		Status:  gen.SalesBestSellersReportStatusReady, Period: period,
		Level: gen.SalesBestSellersReportLevel(cmp.Or(p.Level, reporting.LevelSKU)),
		Basis: gen.SalesBestSellersReportBasis(cmp.Or(p.Basis, reporting.SalesBasisPlaced)),
		Rows:  rows, TotalRows: gen.ReportCount(rep.TotalRows),
	}, nil
}

// paramsPeriod là kỳ của hợp đồng đọc từ tham số from, to (đã kiểm) của module.
func paramsPeriod(p reporting.PeriodParams) (gen.ReportPeriod, error) {
	from, err := reportDate(p.From)
	if err != nil {
		return gen.ReportPeriod{}, err
	}
	to, err := reportDate(p.To)
	if err != nil {
		return gen.ReportPeriod{}, err
	}
	return gen.ReportPeriod{From: from, To: to}, nil
}

// optStringOut đổi chuỗi có thể vắng sang trường không bắt buộc của hợp đồng.
func optStringOut(s *string) gen.OptString {
	if s == nil {
		return gen.OptString{}
	}
	return gen.NewOptString(*s)
}
