package fulfillment

// Danh mục luật tự gửi hãng (đề xuất 29/11/2026 mục 3, Task 580). Danh mục chỉ khai mã, nhóm, mức, tiêu đề và các
// ngưỡng chỉnh được (khoảng, mặc định); việc chấm luật là Task 581. D9 (đơn không ở trạng thái chờ gửi), D10 (nguồn
// đơn: cài ở Channels), A5 (hãng chưa có API: cài ở Carriers) là điều kiện LOẠI, A7 chưa có dữ liệu: không có ở đây.

// Mức của luật (RuleDef.Level).
const (
	RuleLevelBlock    = "block"    // CHẶN: đơn vào "Cần duyệt"
	RuleLevelWarn     = "warn"     // CẢNH BÁO: vẫn tự gửi, hiện nhãn
	RuleLevelPriority = "priority" // ƯU TIÊN: nới một luật chặn khác
)

// Nhóm luật (RuleDef.Group).
const (
	RuleGroupCustomer  = "Khách"
	RuleGroupOrder     = "Đơn"
	RuleGroupAddress   = "Địa chỉ và hãng"
	RuleGroupWarehouse = "Kho"
)

// Đơn vị của tham số luật (RuleParamDef.Unit); "bp" là phần vạn, màn hình hiện thành %.
const (
	unitBP     = "bp"
	unitDong   = "đ"
	unitOrders = "đơn"
	unitDays   = "ngày"
	unitHours  = "giờ"
	unitItems  = "món"
	unitTimes  = "lần"
	unitPct    = "%"
	unitCust   = "khách"
	unitSize   = "mẫu"
)

// RuleParamDef là một ngưỡng chỉnh được của luật: khóa trong RuleSetting.Params, nhãn, đơn vị, khoảng và mặc định.
type RuleParamDef struct {
	Key     string `json:"key"`
	Label   string `json:"label"`
	Unit    string `json:"unit"`
	Min     int    `json:"min"`
	Max     int    `json:"max"`
	Default int    `json:"default"`
}

// RuleDef là một luật của bộ luật tự gửi.
type RuleDef struct {
	Code   string         `json:"code"`
	Group  string         `json:"group"`
	Level  string         `json:"level"`
	Title  string         `json:"title"`
	Params []RuleParamDef `json:"params"`
}

// RuleCatalog trả danh mục luật theo thứ tự hiện (bản sao mới mỗi lần gọi).
func RuleCatalog() []RuleDef {
	const maxMoney = 100_000_000
	r := func(code, group, level, title string, params ...RuleParamDef) RuleDef {
		return RuleDef{Code: code, Group: group, Level: level, Title: title, Params: append([]RuleParamDef{}, params...)}
	}
	p := func(key, label, unit string, lo, hi, def int) RuleParamDef {
		return RuleParamDef{Key: key, Label: label, Unit: unit, Min: lo, Max: hi, Default: def}
	}
	return []RuleDef{
		r("K1", RuleGroupCustomer, RuleLevelBlock, "Khách hay hoàn hàng (tỷ lệ hoàn từ ngưỡng)",
			p("rateBp", "Tỷ lệ hoàn từ", unitBP, 1, 10000, 2500), p("minFinished", "Số đơn đã kết thúc tối thiểu", unitOrders, 1, 50, 2)),
		r("K2", RuleGroupCustomer, RuleLevelBlock, "Khách hoàn từ nửa số đơn: xin cọc trước",
			p("rateBp", "Tỷ lệ hoàn từ", unitBP, 1, 10000, 5000), p("minFinished", "Số đơn đã kết thúc tối thiểu", unitOrders, 1, 50, 2)),
		r("K3", RuleGroupCustomer, RuleLevelBlock, "Khách có thẻ chặn (vd Bom hàng)"),
		r("K4", RuleGroupCustomer, RuleLevelBlock, "Khách hoàn nhiều lần trong thời gian gần",
			p("minReturns", "Số lần hoàn từ", unitTimes, 1, 20, 3), p("days", "Trong", unitDays, 7, 730, 180)),
		r("K5", RuleGroupCustomer, RuleLevelBlock, "Khách mới, tiền thu hộ quá ngưỡng",
			p("codAmount", "Tiền thu hộ trên", unitDong, 0, maxMoney, 700000)),
		r("K6", RuleGroupCustomer, RuleLevelBlock, "Đơn dồn: cùng SĐT nhận nhiều đơn chưa gửi",
			p("orders", "Số đơn khác từ", unitOrders, 1, 20, 2), p("hours", "Trong", unitHours, 1, 168, 24)),
		r("K7", RuleGroupCustomer, RuleLevelBlock, "SĐT nhận không phải di động Việt Nam"),
		r("K8", RuleGroupCustomer, RuleLevelWarn, "Cùng địa chỉ nhận có khách khác từng hoàn",
			p("customers", "Số khách từ", unitCust, 2, 10, 2), p("days", "Trong", unitDays, 7, 365, 30)),
		r("K9", RuleGroupCustomer, RuleLevelPriority, "Khách quen (thẻ tin cậy): bỏ qua K5, D1"),
		r("D1", RuleGroupOrder, RuleLevelBlock, "Tiền thu hộ quá ngưỡng",
			p("codAmount", "Tiền thu hộ trên", unitDong, 0, maxMoney, 1500000)),
		r("D2", RuleGroupOrder, RuleLevelBlock, "Số lượng bất thường (nhiều món, nhiều size cùng mẫu)",
			p("maxItems", "Tổng số món trên", unitItems, 1, 100, 5), p("maxVariants", "Số size, màu cùng mẫu từ", unitSize, 2, 20, 3)),
		r("D3", RuleGroupOrder, RuleLevelBlock, "Có ghi chú của khách hay ghi chú cho hãng"),
		r("D4", RuleGroupOrder, RuleLevelBlock, "Đơn đã bị sửa tay sau khi tạo"),
		r("D5", RuleGroupOrder, RuleLevelBlock, "Giảm giá chờ duyệt hoặc giá cần xem"),
		r("D6", RuleGroupOrder, RuleLevelBlock, "Tổng giảm quá tỷ lệ tạm tính",
			p("percent", "Giảm từ", unitPct, 1, 100, 50)),
		r("D7", RuleGroupOrder, RuleLevelBlock, "Đơn đổi hàng, trả hàng"),
		r("D8", RuleGroupOrder, RuleLevelBlock, "Khách đang có yêu cầu mở trên đơn"),
		r("P1", RuleGroupOrder, RuleLevelPriority, "Đã thanh toán trước đủ: bỏ qua K1, K5, D1, D2"),
		r("P2", RuleGroupOrder, RuleLevelPriority, "Đã cọc một phần: bỏ qua K1",
			p("percent", "Cọc từ", unitPct, 1, 100, 30)),
		r("A1", RuleGroupAddress, RuleLevelBlock, "Địa chỉ chưa đủ, thiếu số nhà hay đường"),
		r("A2", RuleGroupAddress, RuleLevelBlock, "Tỉnh, xã không khớp danh mục của hãng"),
		r("A3", RuleGroupAddress, RuleLevelBlock, "Hãng không phục vụ tuyến hay báo phí lỗi"),
		r("A4", RuleGroupAddress, RuleLevelBlock, "Dịch vụ khách chọn trên web không còn khả dụng"),
		r("A6", RuleGroupAddress, RuleLevelWarn, "Phí ship thực tế lệch phí đã thu khách",
			p("diffAmount", "Lệch trên", unitDong, 0, 1_000_000, 15000)),
		r("H1", RuleGroupWarehouse, RuleLevelBlock, "Hàng giữ cho đơn không còn đủ ở kho gửi"),
		r("H2", RuleGroupWarehouse, RuleLevelBlock, "Kho gửi đang có phiên kiểm kho mở sổ"),
		r("H3", RuleGroupWarehouse, RuleLevelBlock, "Đơn lấy hàng từ nhiều kho"),
	}
}
