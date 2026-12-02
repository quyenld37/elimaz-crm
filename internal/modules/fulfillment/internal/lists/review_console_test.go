package lists_test

import (
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"testing"

	"elimaz.com.vn/crm/internal/modules/fulfillment/internal/lists"
)

// Task 632: mọi loại việc "Cần xem" của máy chủ có nhãn ngắn trong console (REVIEW_KIND của opsRules.ts) và console
// không giữ loại máy chủ không còn phát (partial_delivery lệch partial_reported làm dòng thật hiện mã thô).
func TestReviewKindsCoveredByConsole(t *testing.T) {
	_, file, _, _ := runtime.Caller(0)
	root := filepath.Join(filepath.Dir(file), "..", "..", "..", "..", "..")
	src, err := os.ReadFile(filepath.Join(root, "console", "src", "screens", "ops-lists", "opsRules.ts"))
	if err != nil {
		t.Fatalf("đọc opsRules.ts: %v", err)
	}
	block := regexp.MustCompile(`(?s)const REVIEW_KIND[^{]*\{(.*?)\n\};`).FindSubmatch(src)
	if block == nil {
		t.Fatal("không thấy REVIEW_KIND trong opsRules.ts")
	}
	have := map[string]bool{}
	for _, m := range regexp.MustCompile(`(?m)^\s*([a-z_]+):\s*"[^"]+",`).FindAllSubmatch(block[1], -1) {
		have[string(m[1])] = true
	}
	want := map[string]bool{}
	for _, k := range lists.Kinds() {
		want[k] = true
		if !have[k] {
			t.Errorf("console thiếu nhãn cho loại %q của máy chủ (sẽ hiện mã thô)", k)
		}
	}
	for k := range have {
		if !want[k] {
			t.Errorf("console có loại %q mà máy chủ không phát", k)
		}
	}
}
