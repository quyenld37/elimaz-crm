package fulfillment

import (
	"fmt"
	"maps"
	"slices"
	"strconv"
	"strings"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/textnorm"
)

// Bộ chấm luật tự gửi hãng (đề xuất 29/11/2026 bản 2 mục 2–4, Task 581 = Task B). Thuần Go: nhận cài đặt (Task 580)
// và dữ kiện của một đơn (DispatchFacts, LoadDispatchFacts đọc phần có trong CRM; báo phí và kiểm hàng giữ do bên gọi
// đưa vào), trả quyết định kèm kết quả MỌI luật theo thứ tự danh mục. Không ghi gì, không gọi ra ngoài.
//
// Thứ tự (mục 4): lọc LOẠI (D9 trạng thái, D10 kênh, A5 hãng) → tính ƯU TIÊN (P1, P2, K9) → chấm mọi luật CHẶN và CẢNH
// BÁO còn lại → có CHẶN là "Cần duyệt" với mọi lý do, không thì vào lô kèm cảnh báo. Thiếu dữ kiện cho một luật đang
// bật → coi như CHẶN, lý do "Không đủ dữ liệu để tự gửi" (QĐ-TG-5); không bao giờ "không biết thì cho qua".
// Lý do và giá trị đo không chứa SĐT, địa chỉ, nội dung ghi chú (chỉ số đếm, số tiền, mã luật).

// Kết quả của một lần chấm (DispatchDecision.Outcome).
const (
	OutcomeExcluded = "excluded" // LOẠI: không thuộc tự gửi, đơn đi luồng tay như cũ
	OutcomeReview   = "review"   // có luật CHẶN: "Cần duyệt trước khi gửi"
	OutcomeDispatch = "dispatch" // không luật CHẶN: vào lô gửi kế tiếp
	OutcomeStale    = "stale"    // chỉ RecheckDispatch: đơn đã đổi kể từ lúc chấm → chấm lại lượt sau
)

// Lý do LOẠI (DispatchDecision.Exclude).
const (
	ExcludeStatus  = "status"  // D9: đơn không ở trạng thái chờ gửi (đã có vận đơn, hủy, chờ khách, hết hàng…)
	ExcludeChannel = "channel" // D10: kênh của đơn không bật tự gửi
	ExcludeCarrier = "carrier" // A5: hãng của đơn không bật tự gửi hay chưa rõ hãng
)

// Trạng thái một luật trong quyết định (RuleResult.Status).
const (
	RuleStatusPass     = "pass"     // luật không khớp (hay ưu tiên không áp dụng)
	RuleStatusBlock    = "block"    // CHẶN
	RuleStatusWarn     = "warn"     // CẢNH BÁO
	RuleStatusApplied  = "applied"  // ƯU TIÊN áp dụng
	RuleStatusSkipped  = "skipped"  // bỏ qua nhờ một luật ƯU TIÊN
	RuleStatusDisabled = "disabled" // luật tắt trong cài đặt
	RuleStatusMissing  = "missing"  // không đủ dữ liệu: tính như CHẶN
)

// MissingDataReason là lý do của luật thiếu dữ kiện.
const MissingDataReason = "Không đủ dữ liệu để tự gửi"

// dispatchEditFields là các trường sửa tay làm D4 chặn (đổi món, giá, địa chỉ, COD); ghi chú hãng, người chăm, nguồn
// không tính. Nhãn hiện trong lý do.
func dispatchEditFields() map[string]string {
	return map[string]string{
		order.EditFieldLines: "món", order.EditFieldOrderDiscount: "giảm giá", order.EditFieldCouponCode: "mã giảm",
		order.EditFieldShippingFee: "phí ship", order.EditFieldShipAddress: "địa chỉ",
	}
}

// openRequestLabels là nhãn loại yêu cầu của khách cho lý do D8.
func openRequestLabels() map[string]string {
	return map[string]string{"cancel": "hủy", "exchange": "đổi", "return": "trả", "question": "hỏi"}
}

// DispatchCustomer là chỉ số của khách gốc (gộp theo root_id) và thẻ của cả nhóm.
type DispatchCustomer struct {
	Delivered, Returned int      // số đơn đã giao xong, đã hoàn (customers_v của dòng gốc)
	RecentReturns       int      // số đơn hoàn trong cửa sổ K4 (đếm theo lúc chuyển sang returned)
	Tags                []string // tên thẻ của mọi hồ sơ trong nhóm
}

// DispatchItem là một dòng đơn: mẫu, biến thể, số lượng (D2).
type DispatchItem struct {
	ProductID, VariantID uuid.UUID
	Quantity             int
}

// DispatchAddressPeer là một khách KHÁC có đơn cùng khóa địa chỉ trong cửa sổ K8. Returned: có đơn cùng địa chỉ đã
// hoàn; Customer nil: không đọc được chỉ số của khách đó.
type DispatchAddressPeer struct {
	CustomerID uuid.UUID
	Returned   bool
	Customer   *DispatchCustomer
}

// DispatchQuote là kết quả báo phí của hãng cho đơn (A2, A3, A6): ErrorCode rỗng là báo được, Fee là phí thực.
type DispatchQuote struct {
	ErrorCode string
	Fee       int64
}

// DispatchQuoteFrom đổi kết quả báo phí của một tài khoản hãng thành dữ kiện: dịch vụ service (rỗng: dịch vụ đầu tiên
// không phải hỏa tốc — tự gửi không chọn hỏa tốc, Task 631); không có dịch vụ đó → rejected.
func DispatchQuoteFrom(fq FeeQuote, service string) DispatchQuote {
	if fq.ErrorCode != "" {
		return DispatchQuote{ErrorCode: fq.ErrorCode}
	}
	for _, r := range fq.Results {
		if (service == "" && !r.Express) || (service != "" && r.Service == service) {
			return DispatchQuote{Fee: r.Total}
		}
	}
	return DispatchQuote{ErrorCode: QuoteErrRejected}
}

// DispatchFacts là dữ kiện để chấm một đơn. Con trỏ nil là chưa có (không đọc được, bên gọi chưa đưa vào): luật cần
// dữ kiện đó thành "missing" (CHẶN). Items nil là chưa đọc được dòng đơn.
type DispatchFacts struct {
	OrderID       uuid.UUID
	Version       int64
	Status        string
	PendingReason string
	HasShipment   bool
	Channel       string
	CarrierKey    string // hãng sẽ gửi (lựa chọn web hay tài khoản mặc định của kho); rỗng: chưa rõ
	OrderType     string
	Replacement   bool // đơn thay cho một phiếu trả (replaced_return_id)

	GrandTotal, CODAmount, PrepaidTotal int64
	Subtotal, DiscountTotal             int64
	ShippingFeeCharged                  int64

	Phone           logging.Phone // SĐT nhận như khách nhập (K7); tự che khi log
	AddressComplete bool
	Street          logging.Address // dòng địa chỉ (A1); tự che khi log

	CarrierNote      string
	CustomerNotes    int      // số ghi chú của người tạo đơn (ghi chú khách gửi kèm đơn web)
	EditedFields     []string // order.EditField* đã từng sửa tay
	PriceReview      bool
	DuplicateSuspect bool
	OpenRequests     []string // loại yêu cầu của khách đang mở

	Items            []DispatchItem
	Customer         *DispatchCustomer
	PendingSamePhone *int                  // số đơn KHÁC chưa gửi hãng cùng SĐT trong cửa sổ K6
	AddressPeers     []DispatchAddressPeer // K8
	AddressPeersRead bool                  // false: chưa đọc được đơn cùng địa chỉ

	// AccountAvailable: tài khoản hãng đơn sẽ gửi còn dùng được (A4): lựa chọn của khách trên web thì tài khoản active,
	// hiện trên web, lựa chọn không có vấn đề; không có lựa chọn thì tài khoản mặc định của kho active. nil: không có
	// tài khoản nào (CarrierKey rỗng → LOẠI; còn hãng mà nil → thiếu dữ liệu).
	AccountAvailable *bool
	// AccountID, Service: tài khoản hãng và dịch vụ sẽ gửi (lựa chọn web, hay tài khoản mặc định của kho với dịch vụ
	// rỗng = dịch vụ mặc định của tài khoản); uuid.Nil khi chưa rõ tài khoản (Task 582 gửi bằng Service.Ship).
	AccountID     uuid.UUID
	Service       string
	WarehouseID   uuid.UUID // uuid.Nil: chưa có kho gửi (H3 missing)
	StocktakeOpen *bool     // H2
	StockHeld     *bool     // H1: hàng giữ cho đơn còn đủ ở kho gửi (bên gọi kiểm)
	Quote         *DispatchQuote
}

// RuleResult là kết quả một luật: Value là giá trị đo (vd "2/5"), Reason là câu cho nhân viên khi CHẶN, CẢNH BÁO hay
// thiếu dữ liệu.
type RuleResult struct {
	Code   string `json:"code"`
	Level  string `json:"level"`
	Status string `json:"status"`
	Value  string `json:"value,omitempty"`
	Reason string `json:"reason,omitempty"`
}

// DispatchDecision là quyết định cho một đơn (đề xuất mục 2.5): phiên bản cài đặt, version đơn đã chấm, kết quả từng
// luật, kết luận. HoldMinutes là thời gian giữ của đơn (P1 → giữ ngắn).
type DispatchDecision struct {
	OrderID         uuid.UUID    `json:"orderId"`
	OrderVersion    int64        `json:"orderVersion"`
	SettingsVersion int64        `json:"settingsVersion"`
	Outcome         string       `json:"outcome"`
	Exclude         string       `json:"exclude,omitempty"`
	HoldMinutes     int          `json:"holdMinutes"`
	Results         []RuleResult `json:"results"`
}

// Reasons trả lý do của mọi luật CHẶN và thiếu dữ liệu theo thứ tự danh mục.
func (d DispatchDecision) Reasons() []string {
	return d.reasonsOf(RuleStatusBlock, RuleStatusMissing)
}

// Warnings trả lý do của mọi luật CẢNH BÁO.
func (d DispatchDecision) Warnings() []string { return d.reasonsOf(RuleStatusWarn) }

func (d DispatchDecision) reasonsOf(statuses ...string) []string {
	out := []string{}
	for _, r := range d.Results {
		if slices.Contains(statuses, r.Status) {
			out = append(out, r.Code+": "+r.Reason)
		}
	}
	return out
}

// Result trả kết quả của luật code (false khi không có).
func (d DispatchDecision) Result(code string) (RuleResult, bool) {
	for _, r := range d.Results {
		if r.Code == code {
			return r, true
		}
	}
	return RuleResult{}, false
}

// prepaidFull: đã trả trước đủ, không thu hộ (P1).
func (f DispatchFacts) prepaidFull() bool { return f.CODAmount == 0 && f.PrepaidTotal >= f.GrandTotal }

// HoldMinutesFor là thời gian giữ đơn trước khi chấm (mục 1.1): đã trả trước đủ (P1 đang bật) → PrepaidHoldMinutes.
func HoldMinutesFor(s AutoDispatchSettings, f DispatchFacts) int {
	s = effectiveSettings(s)
	if s.Rules["P1"].Enabled && f.prepaidFull() {
		return s.PrepaidHoldMinutes
	}
	return s.HoldMinutes
}

// effectiveSettings trả bản sao sâu của s có đủ luật, tham số (thiếu → mặc định), không đụng map của bên gọi.
func effectiveSettings(s AutoDispatchSettings) AutoDispatchSettings {
	rules := make(map[string]RuleSetting, len(s.Rules))
	for k, r := range s.Rules {
		rules[k] = RuleSetting{Enabled: r.Enabled, Params: maps.Clone(r.Params)}
	}
	s.Rules = rules
	s.fillMissing()
	return s
}

// excludeReason trả lý do LOẠI (rỗng: không loại). D9: chỉ đơn new/confirmed chưa có vận đơn, không chờ khách, không
// hết hàng (chờ duyệt giảm giá không loại: D5 chặn để nhân viên thấy).
func excludeReason(s AutoDispatchSettings, f DispatchFacts) string {
	waiting := (f.Status == order.StatusNew || f.Status == order.StatusConfirmed) && !f.HasShipment &&
		(f.PendingReason == "" || f.PendingReason == order.PendingDiscountApproval)
	switch {
	case !waiting:
		return ExcludeStatus
	case !s.Channels[f.Channel]:
		return ExcludeChannel
	case f.CarrierKey == "" || !s.Carriers[f.CarrierKey]:
		return ExcludeCarrier
	}
	return ""
}

// newDecision là quyết định rỗng của đơn f theo cài đặt s (đã qua effectiveSettings).
func newDecision(s AutoDispatchSettings, settingsVersion int64, f DispatchFacts) DispatchDecision {
	return DispatchDecision{
		OrderID: f.OrderID, OrderVersion: f.Version, SettingsVersion: settingsVersion, HoldMinutes: HoldMinutesFor(s, f),
		Results: []RuleResult{},
	}
}

// EvaluateDispatch chấm đơn f theo cài đặt s (version settingsVersion). Kết quả mọi luật của RuleCatalog theo thứ tự
// danh mục; đơn bị LOẠI không có kết quả luật.
func EvaluateDispatch(s AutoDispatchSettings, settingsVersion int64, f DispatchFacts) DispatchDecision {
	s = effectiveSettings(s)
	d := newDecision(s, settingsVersion, f)
	if d.Exclude = excludeReason(s, f); d.Exclude != "" {
		d.Outcome = OutcomeExcluded
		return d
	}
	ev := evaluator{s: s, f: f}
	skipped := ev.priorities()
	for _, def := range RuleCatalog() {
		d.Results = append(d.Results, ev.rule(def, skipped))
	}
	d.Outcome = OutcomeDispatch
	if len(d.Reasons()) > 0 {
		d.Outcome = OutcomeReview
	}
	return d
}

// recheckCodes là các luật chạy lại ngay trước khi gửi (đề xuất mục 3 "Kiểm lại").
func recheckCodes() []string { return []string{"D8", "H1", "A4"} }

// RecheckDispatch kiểm lại đơn ngay trước khi gửi (trong lô): version phải bằng decidedVersion (khác → OutcomeStale),
// rồi LOẠI (D9, D10, A5) và D8, H1, A4. Results chỉ có ba luật đó.
func RecheckDispatch(s AutoDispatchSettings, settingsVersion, decidedVersion int64, f DispatchFacts) DispatchDecision {
	s = effectiveSettings(s)
	d := newDecision(s, settingsVersion, f)
	if f.Version != decidedVersion {
		d.Outcome = OutcomeStale
		return d
	}
	if d.Exclude = excludeReason(s, f); d.Exclude != "" {
		d.Outcome = OutcomeExcluded
		return d
	}
	ev := evaluator{s: s, f: f}
	for _, def := range RuleCatalog() {
		if slices.Contains(recheckCodes(), def.Code) {
			d.Results = append(d.Results, ev.rule(def, nil))
		}
	}
	d.Outcome = OutcomeDispatch
	if len(d.Reasons()) > 0 {
		d.Outcome = OutcomeReview
	}
	return d
}

type evaluator struct {
	s AutoDispatchSettings
	f DispatchFacts
}

func (e evaluator) enabled(code string) bool { return e.s.Rules[code].Enabled }

func (e evaluator) param(code, key string) int { return e.s.Rules[code].Params[key] }

// trusted: khách có thẻ khách quen (K9). Không đọc được khách → không.
func (e evaluator) trusted() bool {
	return e.f.Customer != nil && hasAnyTag(e.f.Customer.Tags, e.s.TrustTags) != ""
}

// paidShareReached: phần đã trả trước ≥ pct% tổng đơn (P2), nhân chéo số nguyên.
func (e evaluator) paidShareReached() bool {
	pct := int64(e.param("P2", "percent"))
	return e.f.PrepaidTotal > 0 && e.f.PrepaidTotal*100 >= pct*e.f.GrandTotal
}

// priorities trả mã luật được bỏ qua nhờ các luật ƯU TIÊN đang bật và áp dụng.
func (e evaluator) priorities() map[string]string {
	skip := map[string]string{}
	add := func(by string, codes ...string) {
		for _, c := range codes {
			if _, ok := skip[c]; !ok {
				skip[c] = by
			}
		}
	}
	if e.enabled("P1") && e.f.prepaidFull() {
		add("P1", "K1", "K5", "D1", "D2")
	}
	if e.enabled("P2") && e.paidShareReached() {
		add("P2", "K1")
	}
	if e.enabled("K9") && e.trusted() {
		add("K9", "K5", "D1")
	}
	return skip
}

// rule chấm một luật của danh mục.
func (e evaluator) rule(def RuleDef, skipped map[string]string) RuleResult {
	r := RuleResult{Code: def.Code, Level: def.Level}
	if !e.enabled(def.Code) {
		r.Status = RuleStatusDisabled
		return r
	}
	if by, ok := skipped[def.Code]; ok {
		r.Status, r.Value = RuleStatusSkipped, by
		return r
	}
	if def.Level == RuleLevelPriority {
		return e.priority(r)
	}
	c := e.check(def.Code)
	switch {
	case c.missing != "":
		r.Status, r.Value, r.Reason = RuleStatusMissing, c.missing, MissingDataReason+" ("+c.missing+")"
	case c.hit && c.escalate:
		r.Status, r.Value, r.Reason = RuleStatusBlock, c.value, c.reason
	case c.hit && def.Level == RuleLevelWarn:
		r.Status, r.Value, r.Reason = RuleStatusWarn, c.value, c.reason
	case c.hit:
		r.Status, r.Value, r.Reason = RuleStatusBlock, c.value, c.reason
	default:
		r.Status, r.Value = RuleStatusPass, c.value
	}
	return r
}

func (e evaluator) priority(r RuleResult) RuleResult {
	applied := false
	switch r.Code {
	case "P1":
		applied = e.f.prepaidFull()
	case "P2":
		applied = e.paidShareReached()
	case "K9":
		applied = e.trusted()
	}
	r.Status = RuleStatusPass
	if applied {
		r.Status = RuleStatusApplied
	}
	return r
}

// check là kết quả đo của một luật CHẶN/CẢNH BÁO: missing khác rỗng là thiếu dữ kiện (tên dữ kiện); escalate: luật
// CẢNH BÁO nâng thành CHẶN (K8).
type check struct {
	hit, escalate bool
	value, reason string
	missing       string
}

func (e evaluator) check(code string) check {
	switch code[0] {
	case 'K':
		return e.customerRule(code)
	case 'D':
		return e.orderRule(code)
	case 'A':
		return e.addressRule(code)
	case 'H':
		return e.warehouseRule(code)
	}
	return check{missing: "luật " + code}
}

// returnRate đo K1/K2: số đơn kết thúc (giao + hoàn) ≥ minFinished và hoàn × 10000 ≥ rateBp × kết thúc.
func returnRate(c *DispatchCustomer, rateBp, minFinished int) (hit bool, value string) {
	finished := c.Delivered + c.Returned
	value = fmt.Sprintf("%d/%d", c.Returned, finished)
	if finished < minFinished || finished == 0 {
		return false, value
	}
	return int64(c.Returned)*10000 >= int64(rateBp)*int64(finished), value
}

func ratePct(c *DispatchCustomer) string {
	finished := c.Delivered + c.Returned
	if finished == 0 {
		return "0%"
	}
	return strconv.Itoa(c.Returned*100/finished) + "%"
}

func (e evaluator) customerRule(code string) check {
	f, c := e.f, e.f.Customer
	switch code {
	case "K6":
		if f.DuplicateSuspect {
			return check{hit: true, value: "nghi trùng", reason: "Đơn bị đánh dấu nghi trùng — có thể trùng/gộp"}
		}
		if f.PendingSamePhone == nil {
			return check{missing: "đơn cùng SĐT"}
		}
		n := *f.PendingSamePhone
		v := strconv.Itoa(n)
		if n >= e.param(code, "orders") {
			return check{hit: true, value: v, reason: fmt.Sprintf("SĐT có %d đơn trong %d giờ — có thể trùng/gộp", n+1,
				e.param(code, "hours"))}
		}
		return check{value: v}
	case "K7":
		if !IsVNMobile(string(f.Phone)) {
			return check{hit: true, value: "sai dạng", reason: "SĐT nhận không hợp lệ"}
		}
		return check{}
	case "K8":
		return e.sameAddress()
	}
	if c == nil {
		return check{missing: "chỉ số khách"}
	}
	switch code {
	case "K1", "K2":
		hit, v := returnRate(c, e.param(code, "rateBp"), e.param(code, "minFinished"))
		reason := fmt.Sprintf("Khách hoàn %s đơn (%s)", v, ratePct(c))
		if code == "K2" {
			reason += ": xin cọc trước"
		}
		return check{hit: hit, value: v, reason: reason}
	case "K3":
		if t := hasAnyTag(c.Tags, e.s.BlockTags); t != "" {
			return check{hit: true, value: t, reason: "Khách có thẻ " + t}
		}
		return check{}
	case "K4":
		v := strconv.Itoa(c.RecentReturns)
		if c.RecentReturns >= e.param(code, "minReturns") {
			return check{hit: true, value: v, reason: fmt.Sprintf("Khách hoàn %d lần trong %d ngày", c.RecentReturns,
				e.param(code, "days"))}
		}
		return check{value: v}
	case "K5":
		// "Khách mới" = chưa có đơn giao xong (QĐ-581-2): khách chỉ có đơn hoàn vẫn là mới, để không thoát cả K5 lẫn K1
		// (1 đơn hoàn < N = 2 đơn kết thúc).
		if c.Delivered == 0 && f.CODAmount > int64(e.param(code, "codAmount")) {
			return check{hit: true, value: formatDong(f.CODAmount), reason: "Khách mới, COD " + formatDong(f.CODAmount)}
		}
		return check{value: formatDong(f.CODAmount)}
	}
	return check{missing: "luật " + code}
}

// sameAddress đo K8: số khách (cả khách của đơn) có đơn cùng khóa địa chỉ trong cửa sổ ≥ ngưỡng và ít nhất một khách
// khác có đơn hoàn ở đó → CẢNH BÁO; một trong các khách khác bị K1 hay K3 → CHẶN.
func (e evaluator) sameAddress() check {
	if !e.f.AddressPeersRead {
		return check{missing: "đơn cùng địa chỉ"}
	}
	peers := e.f.AddressPeers
	v := strconv.Itoa(len(peers) + 1)
	returned := slices.ContainsFunc(peers, func(p DispatchAddressPeer) bool { return p.Returned })
	if len(peers)+1 < e.param("K8", "customers") || !returned {
		return check{value: v}
	}
	for _, p := range peers {
		if p.Customer == nil {
			return check{missing: "chỉ số khách cùng địa chỉ"}
		}
	}
	risky := slices.ContainsFunc(peers, func(p DispatchAddressPeer) bool {
		k1, _ := returnRate(p.Customer, e.param("K1", "rateBp"), e.param("K1", "minFinished"))
		return k1 || hasAnyTag(p.Customer.Tags, e.s.BlockTags) != ""
	})
	if risky {
		return check{hit: true, escalate: true, value: v, reason: "Địa chỉ này có khách khác từng hoàn, khách đó thuộc diện chặn"}
	}
	return check{hit: true, value: v, reason: "Địa chỉ này có khách khác từng hoàn"}
}

func (e evaluator) orderRule(code string) check {
	f := e.f
	switch code {
	case "D1":
		lim := int64(e.param(code, "codAmount"))
		if f.CODAmount > lim {
			return check{
				hit: true, value: formatDong(f.CODAmount),
				reason: "COD " + formatDong(f.CODAmount) + " vượt " + formatDong(lim),
			}
		}
		return check{value: formatDong(f.CODAmount)}
	case "D2":
		return e.quantities()
	case "D3":
		switch {
		case f.CustomerNotes > 0:
			return check{
				hit: true, value: strconv.Itoa(f.CustomerNotes),
				reason: fmt.Sprintf("Có %d ghi chú của khách — đọc trước khi gửi", f.CustomerNotes),
			}
		case strings.TrimSpace(f.CarrierNote) != "":
			return check{hit: true, value: "ghi chú hãng", reason: "Có ghi chú cho hãng — đọc trước khi gửi"}
		}
		return check{}
	case "D4":
		return editedCheck(f.EditedFields)
	case "D5":
		switch {
		case f.PendingReason == order.PendingDiscountApproval:
			return check{hit: true, value: "chờ duyệt", reason: "Giảm giá chờ duyệt"}
		case f.PriceReview:
			return check{hit: true, value: "giá cần xem", reason: "Giá web khác giá CRM — cần xem"}
		}
		return check{}
	case "D6":
		pct := int64(e.param(code, "percent"))
		if f.Subtotal <= 0 {
			return check{value: "0%"}
		}
		v := strconv.FormatInt(f.DiscountTotal*100/f.Subtotal, 10) + "%"
		if f.DiscountTotal*100 >= pct*f.Subtotal {
			return check{hit: true, value: v, reason: "Giảm " + v + " — kiểm lại"}
		}
		return check{value: v}
	case "D7":
		if f.OrderType != "ship" || f.Replacement {
			return check{hit: true, value: f.OrderType, reason: "Đơn đổi hàng, trả hàng — làm theo luồng đổi"}
		}
		return check{}
	case "D8":
		if len(f.OpenRequests) > 0 {
			labels := openRequestLabels()
			names := make([]string, 0, len(f.OpenRequests))
			for _, k := range f.OpenRequests {
				names = append(names, labels[k])
			}
			v := strings.Join(names, ", ")
			return check{hit: true, value: v, reason: "Khách đang yêu cầu " + v}
		}
		return check{}
	}
	return check{missing: "luật " + code}
}

// quantities đo D2: tổng số món > maxItems, hay một mẫu có ≥ maxVariants biến thể khác nhau.
func (e evaluator) quantities() check {
	if e.f.Items == nil {
		return check{missing: "dòng đơn"}
	}
	total := 0
	perProduct := map[uuid.UUID]map[uuid.UUID]bool{}
	for _, it := range e.f.Items {
		total += it.Quantity
		if perProduct[it.ProductID] == nil {
			perProduct[it.ProductID] = map[uuid.UUID]bool{}
		}
		perProduct[it.ProductID][it.VariantID] = true
	}
	most := 0
	for _, vs := range perProduct {
		most = max(most, len(vs))
	}
	v := fmt.Sprintf("%d món, %d biến thể/mẫu", total, most)
	switch {
	case total > e.param("D2", "maxItems"):
		return check{hit: true, value: v, reason: fmt.Sprintf("Đặt %d món (trên %d)", total, e.param("D2", "maxItems"))}
	case most >= e.param("D2", "maxVariants"):
		return check{hit: true, value: v, reason: fmt.Sprintf("Đặt %d size/màu cùng mẫu — có thể thử rồi trả", most)}
	}
	return check{value: v}
}

func editedCheck(fields []string) check {
	labels := dispatchEditFields()
	names := []string{}
	for _, f := range slices.Sorted(slices.Values(fields)) {
		if l, ok := labels[f]; ok && !slices.Contains(names, l) {
			names = append(names, l)
		}
	}
	if len(names) == 0 {
		return check{}
	}
	v := strings.Join(names, ", ")
	return check{hit: true, value: v, reason: "Đơn đã sửa: " + v}
}

func (e evaluator) addressRule(code string) check {
	f := e.f
	switch code {
	case "A1":
		switch {
		case !f.AddressComplete:
			return check{hit: true, value: "chưa đủ", reason: "Địa chỉ chưa đủ tỉnh, xã"}
		case !HasHouseNumber(string(f.Street)):
			return check{hit: true, value: "thiếu số nhà", reason: "Thiếu số nhà"}
		}
		return check{}
	case "A4":
		if f.AccountAvailable == nil {
			return check{missing: "tài khoản hãng"}
		}
		if !*f.AccountAvailable {
			return check{hit: true, value: "đã tắt", reason: "Dịch vụ khách chọn hay tài khoản hãng đã tắt"}
		}
		return check{}
	}
	q := f.Quote
	if q == nil || q.ErrorCode == QuoteErrTimeout || q.ErrorCode == QuoteErrRateLimited || q.ErrorCode == QuoteErrAuth {
		return check{missing: "báo phí của hãng"}
	}
	switch code {
	case "A2":
		if q.ErrorCode == QuoteErrAddressUnmapped {
			return check{hit: true, value: q.ErrorCode, reason: "Tỉnh, xã chưa khớp danh mục của hãng"}
		}
		return check{}
	case "A3":
		switch q.ErrorCode {
		case QuoteErrRejected:
			return check{hit: true, value: q.ErrorCode, reason: "Hãng không nhận tuyến này hay báo phí lỗi"}
		case QuoteErrAddressUnmapped:
			return check{missing: "báo phí của hãng"}
		}
		return check{value: formatDong(q.Fee)}
	case "A6":
		if q.ErrorCode != "" {
			return check{missing: "báo phí của hãng"}
		}
		if q.Fee > f.ShippingFeeCharged+int64(e.param(code, "diffAmount")) {
			return check{
				hit: true, value: formatDong(q.Fee - f.ShippingFeeCharged),
				reason: "Phí thực " + formatDong(q.Fee) + ", thu khách " + formatDong(f.ShippingFeeCharged),
			}
		}
		return check{value: formatDong(q.Fee - f.ShippingFeeCharged)}
	}
	return check{missing: "luật " + code}
}

func (e evaluator) warehouseRule(code string) check {
	f := e.f
	switch code {
	case "H1":
		if f.StockHeld == nil {
			return check{missing: "hàng giữ của đơn"}
		}
		if !*f.StockHeld {
			return check{hit: true, value: "thiếu", reason: "Hàng giữ cho đơn không còn đủ ở kho gửi"}
		}
		return check{}
	case "H2":
		if f.StocktakeOpen == nil {
			return check{missing: "phiên kiểm kho"}
		}
		if *f.StocktakeOpen {
			return check{hit: true, value: "đang kiểm", reason: "Kho gửi đang kiểm kê mở sổ"}
		}
		return check{}
	case "H3":
		if f.WarehouseID == uuid.Nil {
			return check{missing: "kho gửi"}
		}
		return check{}
	}
	return check{missing: "luật " + code}
}

// hasAnyTag trả thẻ đầu tiên (theo thứ tự của tags) trùng một tên trong names, không phân biệt hoa thường, bỏ khoảng
// trắng đầu cuối; không có → "". Thẻ không tồn tại ở shop thì không khách nào có (QĐ-580-5).
func hasAnyTag(tags, names []string) string {
	for _, t := range tags {
		for _, n := range names {
			if strings.EqualFold(strings.TrimSpace(t), strings.TrimSpace(n)) {
				return strings.TrimSpace(t)
			}
		}
	}
	return ""
}

// IsVNMobile báo s là số di động Việt Nam (K7): bỏ khoảng trắng, dấu chấm, gạch, ngoặc; +84 hay 84 đầu (11 số) đổi
// thành 0; phải đúng 10 chữ số, đầu 03, 05, 07, 08, 09.
func IsVNMobile(s string) bool {
	var b strings.Builder
	for i, r := range strings.TrimSpace(s) {
		switch {
		case r >= '0' && r <= '9':
			b.WriteRune(r)
		case r == '+' && i == 0:
		case r == ' ' || r == '.' || r == '-' || r == '(' || r == ')':
		default:
			return false
		}
	}
	d := b.String()
	if strings.HasPrefix(strings.TrimSpace(s), "+") && !strings.HasPrefix(d, "84") {
		return false
	}
	if len(d) == 11 && strings.HasPrefix(d, "84") {
		d = "0" + d[2:]
	}
	if len(d) != 10 || d[0] != '0' {
		return false
	}
	return strings.ContainsRune("35789", rune(d[1]))
}

// areaMarkers là từ (đã bỏ dấu) đứng trước một con số mà con số đó KHÔNG phải số nhà: ngõ, ngách, hẻm, kiệt, tổ, thôn,
// xóm, ấp, khu, khóm, đội, cụm, phường, quận.
func areaMarkers() []string {
	return []string{"ngo", "ngach", "hem", "kiet", "to", "thon", "xom", "ap", "khu", "khom", "doi", "cum", "phuong", "quan"}
}

// addressTokens tách dòng địa chỉ đã bỏ dấu thành từ (cách bởi khoảng trắng, dấu phẩy, chấm phẩy, chấm); "ngõ12"
// tách thành "ngo", "12".
func addressTokens(street string) []string {
	raw := strings.FieldsFunc(textnorm.Fold(street), func(r rune) bool {
		return r == ' ' || r == ',' || r == ';' || r == '.'
	})
	out := make([]string, 0, len(raw))
	for _, t := range raw {
		split := false
		for _, m := range areaMarkers() {
			if rest, ok := strings.CutPrefix(t, m); ok && rest != "" && rest[0] >= '0' && rest[0] <= '9' {
				out = append(out, m, rest)
				split = true
				break
			}
		}
		if !split {
			out = append(out, t)
		}
	}
	return out
}

// HasHouseNumber báo dòng địa chỉ có số nhà (A1): một từ chứa chữ số mà từ đứng trước không phải ngõ, ngách, hẻm, tổ,
// thôn… ("12 Nguyễn Trãi", "Số 5 ngõ 12", "Lô A5" có; "ngõ 12", "Thôn 3" không).
func HasHouseNumber(street string) bool {
	toks := addressTokens(street)
	for i, t := range toks {
		if !strings.ContainsAny(t, "0123456789") {
			continue
		}
		if i == 0 || !slices.Contains(areaMarkers(), toks[i-1]) {
			return true
		}
	}
	return false
}

// AddressKey là khóa so địa chỉ nhận (K8): mã tỉnh, mã xã và dòng địa chỉ đã bỏ dấu, bỏ dấu câu, gộp khoảng trắng.
// Thiếu xã hay dòng địa chỉ → "" (không so).
func AddressKey(provinceCode, wardCode, street string) string {
	toks := addressTokens(strings.Map(func(r rune) rune {
		if r == '/' || r == '-' {
			return r
		}
		if r == ',' || r == '.' || r == ';' || r == ':' || r == '(' || r == ')' || r == '"' || r == '\'' {
			return ' '
		}
		return r
	}, street))
	if wardCode == "" || len(toks) == 0 {
		return ""
	}
	return provinceCode + "|" + wardCode + "|" + strings.Join(toks, " ")
}

// formatDong viết số tiền kiểu "1.250.000đ".
func formatDong(v int64) string {
	neg := v < 0
	if neg {
		v = -v
	}
	s := strconv.FormatInt(v, 10)
	var b strings.Builder
	for i, r := range s {
		if i > 0 && (len(s)-i)%3 == 0 {
			b.WriteByte('.')
		}
		b.WriteRune(r)
	}
	if neg {
		return "-" + b.String() + "đ"
	}
	return b.String() + "đ"
}
