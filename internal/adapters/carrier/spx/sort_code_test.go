package spx

import (
	"encoding/json"
	"testing"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
)

// Mã chia ở 1.2: để thẳng trong đơn hay trong sort_code_info, là chuỗi, số, null hay dạng lạ đều không làm hỏng việc đọc
// mã vận đơn và phí.
func TestSortCodes_AnyShape(t *testing.T) {
	t.Parallel()
	for body, want := range map[string]fulfillment.SortCodes{
		`{"r_first_sort_code":"674","r_third_sort_code":"n-33"}`:                                     {Sort: "674", Zone: "n-33"},
		`{"sort_code_info":{"r_first_sort_code":104125,"return_first_sort_code":"RR"}}`:              {Sort: "104125", Return: "RR"},
		`{"r_first_sort_code":null,"r_third_sort_code":{"a":1},"sort_code_info":null,"other":[1,2]}`: {},
	} {
		var o feeOrder
		if err := json.Unmarshal([]byte(body), &o); err != nil {
			t.Fatalf("%s: %v", body, err)
		}
		if got := o.sortCodes.or(o.SortInfo); got != want {
			t.Errorf("%s: %+v, muốn %+v", body, got, want)
		}
	}
}
