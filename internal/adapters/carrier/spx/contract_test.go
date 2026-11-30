package spx_test

import (
	"testing"

	"elimaz.com.vn/crm/internal/adapters/carrier/carriertest"
)

// Bộ contract chung trên máy chủ giả spxtest: khả năng khai true (báo phí, tạo, tra theo mã, địa giới, tùy chọn giao —
// Task 129; hủy, hành trình, webhook, nhãn nhiều mã — Task 130; sửa địa chỉ, giao lại — Task 618) qua ca của nó; bảng
// kê khai false trả ErrNotSupported.
func TestContractSPX(t *testing.T) {
	e := newEnv(t)
	carriertest.Run(t, carriertest.Factory{Adapter: e.ad, Server: e.srv, Account: e.acc})
}
