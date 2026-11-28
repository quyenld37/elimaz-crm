//go:build perf

package reporting

// Cửa cho test đo hiệu năng (nhãn perf, kế hoạch M6 Task 243): dựng mọi câu SQL động của sáu báo cáo bán hàng như lúc
// chạy thật để chạy EXPLAIN trên dữ liệu gấp 10 lần.

// PerfQuery là một câu của báo cáo, kèm tên để báo lỗi.
type PerfQuery struct {
	Name string
	SQL  string
	Args []any
}

// PerfSalesQueries dựng các câu của tổng quan, báo cáo đơn (tám chiều × hai cơ sở), danh sách chi tiết, bán chạy (hai
// mức × hai cơ sở) và hãng cho phạm vi s, kỳ from–to (YYYY-MM-DD giờ VN).
func PerfSalesQueries(s DataScope, from, to string) ([]PerfQuery, error) {
	period, err := ParsePeriod(from, to, MaxDays)
	if err != nil {
		return nil, err
	}
	var out []PerfQuery
	add := func(name string, b *sqlBuilder, q string, err error) error {
		if err != nil {
			return err
		}
		out = append(out, PerfQuery{Name: name, SQL: q, Args: b.args})
		return nil
	}
	for name, build := range map[string]func(DataScope, Period, *sqlBuilder) (string, error){
		"tổng quan: ô số": dashboardSQL, "tổng quan: theo ngày": dashboardDaySQL,
	} {
		b := &sqlBuilder{}
		q, err := build(s, period, b)
		if err := add(name, b, q, err); err != nil {
			return nil, err
		}
	}
	for _, basis := range []Basis{BasisPlaced, BasisCompleted} {
		f := OrderFilter{Period: period, Basis: basis}
		for _, dim := range []Dimension{DimStatus, DimSource, DimCareBy, DimCreatedBy, DimChannel, DimPage, DimCarrier, DimDay} {
			b := &sqlBuilder{}
			q, err := orderGroupsSQL(s, f, dim, b)
			if err := add("đơn: "+string(basis)+"/"+string(dim), b, q, err); err != nil {
				return nil, err
			}
		}
		metric := MetricPlaced
		if basis == BasisCompleted {
			metric = MetricDelivered
		}
		b := &sqlBuilder{}
		q, err := drilldownSQL(s, f, metric, &Cell{Dimension: DimStatus, Key: "confirmed"}, nil, 50, b)
		if err := add("chi tiết: "+string(basis), b, q, err); err != nil {
			return nil, err
		}
	}
	for _, lv := range []string{LevelSKU, LevelProduct} {
		for _, basis := range []string{SalesBasisPlaced, SalesBasisDelivered} {
			p := BestSellersParams{PeriodParams: PeriodParams{From: from, To: to}, Level: lv, Basis: basis}
			q, args, err := bestSellersSQL(s, &p, DefaultBestSellersLimit)
			if err != nil {
				return nil, err
			}
			out = append(out, PerfQuery{Name: "bán chạy: " + lv + "/" + basis, SQL: q, Args: args})
		}
	}
	b := &sqlBuilder{}
	set, _, err := carrierSet(s, period, b)
	if err := add("hãng", b, "SELECT sh.carrier_key, sh.carrier_account_id, "+carrierCounts+" FROM "+set+" GROUP BY sh.carrier_key, sh.carrier_account_id", err); err != nil {
		return nil, err
	}
	return out, nil
}
