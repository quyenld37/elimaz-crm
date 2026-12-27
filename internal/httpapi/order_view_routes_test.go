package httpapi

import (
	"maps"
	"os"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/go-faster/yaml"
)

var orderDataName = regexp.MustCompile(`(?i)^(.*order(id|ids|code|codes)|copiedFromOrderId|.*shipment(id|ids|code)|returnId|trackingCode|lastError)$`) // lastError: chữ của việc nền, có thể kèm mã đơn

var orderDataPath = regexp.MustCompile(`^/api/v1/(orders|order-requests|shipments|returns|callback-tasks|shipment-anomalies|address-changes|label-batches)(/|$)`)

// orderContract đọc hợp đồng: operationId → vì sao route đó có dữ liệu đơn (đường dẫn của đơn, hay tên tham số, trường
// mang mã đơn, mã vận đơn trong thân gửi, thân trả).
type orderContract struct {
	doc map[string]any
}

func readOrderContract(t *testing.T) orderContract {
	t.Helper()
	b, err := os.ReadFile("../../openapi/openapi.yaml")
	if err != nil {
		t.Fatal(err)
	}
	var c orderContract
	if err := yaml.Unmarshal(b, &c.doc); err != nil {
		t.Fatal(err)
	}
	return c
}

// deref trả nút mà $ref của n trỏ tới (n khi không có $ref) và đường của nó.
func (c orderContract) deref(n map[string]any) (map[string]any, string) {
	ref, ok := n["$ref"].(string)
	if !ok {
		return n, ""
	}
	at := c.doc
	for _, k := range strings.Split(strings.TrimPrefix(ref, "#/"), "/") {
		at, _ = at[k].(map[string]any)
	}
	return at, ref
}

// find trả tên trường, tham số đầu tiên mang mã đơn trong n (theo $ref); "" khi không có.
func (c orderContract) find(n any, seen map[string]bool) string {
	var children []any
	switch v := n.(type) {
	case []any:
		children = v
	case map[string]any:
		m, ref := c.deref(v)
		if seen[ref] {
			return ""
		}
		if ref != "" {
			seen[ref] = true
		}
		if name, _ := m["name"].(string); m["in"] != nil && orderDataName.MatchString(name) {
			return name
		}
		if name := orderProperty(m); name != "" {
			return name
		}
		for _, k := range slices.Sorted(maps.Keys(m)) {
			children = append(children, m[k])
		}
	}
	for _, x := range children {
		if hit := c.find(x, seen); hit != "" {
			return hit
		}
	}
	return ""
}

// orderProperty trả trường đầu tiên mang mã đơn trong properties của m; "" khi không có.
func orderProperty(m map[string]any) string {
	props, _ := m["properties"].(map[string]any)
	names := slices.Sorted(maps.Keys(props))
	if i := slices.IndexFunc(names, orderDataName.MatchString); i >= 0 {
		return names[i]
	}
	return ""
}

// reason trả vì sao route rt có dữ liệu đơn; "" khi không có.
func (c orderContract) reason(t *testing.T, rt Route) string {
	t.Helper()
	path := strings.TrimPrefix(rt.Pattern, rt.Method+" ")
	paths, _ := c.doc["paths"].(map[string]any)
	item, _ := paths[path].(map[string]any)
	op, ok := item[strings.ToLower(rt.Method)].(map[string]any)
	if !ok {
		t.Fatalf("hợp đồng không có %s", rt.Pattern)
	}
	if orderDataPath.MatchString(path) {
		return path
	}
	responses := maps.Clone(op["responses"].(map[string]any)) //nolint:forcetypeassert // hợp đồng: operation nào cũng có responses
	delete(responses, "default")                              // thân lỗi chung
	delete(responses, "503")                                  // RetryLater: cũng thân lỗi chung
	if ok, _ := responses["200"].(map[string]any); ok != nil {
		content, _ := ok["content"].(map[string]any)
		for kind := range content {
			if kind != "application/json" {
				return "trả " + kind // tên trường không nói được trong tệp có gì
			}
		}
	}
	return c.find([]any{item["parameters"], op["parameters"], op["requestBody"], responses}, map[string]bool{})
}

// optionalQuery: rule lấy mã đơn ở một tham số query mà hợp đồng không bắt buộc, nên gọi thiếu nó thì cổng không kiểm gì.
func (c orderContract) optionalQuery(t *testing.T, rt Route, rule orderRule) bool {
	t.Helper()
	paths, _ := c.doc["paths"].(map[string]any)
	item, _ := paths[strings.TrimPrefix(rt.Pattern, rt.Method+" ")].(map[string]any)
	op, _ := item[strings.ToLower(rt.Method)].(map[string]any)
	params, _ := op["parameters"].([]any)
	for _, ref := range rule.refs {
		if ref.query == "" {
			continue
		}
		found := false
		for _, p := range params {
			m, _ := p.(map[string]any)
			m, _ = c.deref(m)
			if m["name"] == ref.query && m["in"] == "query" {
				found = true
				if required, _ := m["required"].(bool); !required {
					return true
				}
			}
		}
		if !found {
			t.Errorf("%s: hợp đồng không có tham số query %s", rt.OperationID, ref.query)
		}
	}
	return false
}

// Route của nhân viên có dữ liệu đơn phải ở orderRoutes (bị giới hạn xem đơn) hoặc orderExempt (kèm lý do); hai bảng
// không trùng nhau, không có dòng thừa. Route mới nhận hay trả mã đơn mà quên khai thì đỏ ở đây.
func TestOrderRoutes_Declared(t *testing.T) {
	t.Parallel()
	c := readOrderContract(t)
	rules, exempt := orderRoutes(), orderExempt()
	seen := map[string]bool{}
	for _, rt := range Routes {
		if rt.Auth != authAccess {
			if _, ok := rules[rt.OperationID]; ok {
				t.Errorf("%s không phải route của nhân viên: bỏ khỏi orderRoutes", rt.OperationID)
			}
			continue
		}
		op := rt.OperationID
		seen[op] = true
		_, ruled := rules[op]
		why := exempt[op]
		reason := c.reason(t, rt)
		switch {
		case ruled && why != "":
			t.Errorf("%s ở cả orderRoutes và orderExempt", op)
		case !ruled && why == "" && reason != "":
			t.Errorf("%s (%s) có dữ liệu đơn (%s): khai ở orderRoutes, hoặc orderExempt kèm lý do (order_view.go)", op, rt.Pattern, reason)
		case why != "" && reason == "":
			t.Errorf("%s không có dữ liệu đơn: bỏ khỏi orderExempt", op)
		}
	}
	for _, op := range slices.Concat(slices.Collect(maps.Keys(rules)), slices.Collect(maps.Keys(exempt))) {
		if !seen[op] {
			t.Errorf("hợp đồng không có route nhân viên %s", op)
		}
	}
}
