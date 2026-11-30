package spx_test

import (
	"testing"

	"elimaz.com.vn/crm/internal/adapters/carrier/carriertest"
)

// Bộ contract chung trên máy chủ giả spxtest: khả năng khai true (báo phí, tạo, tra theo mã, địa giới, tùy chọn giao)
// qua ca của nó; phần Task 130 (hủy, hành trình, webhook, nhãn) khai false trả ErrNotSupported.
func TestContractSPX(t *testing.T) {
	e := newEnv(t)
	carriertest.Run(t, carriertest.Factory{Adapter: e.ad, Server: e.srv, Account: e.acc})
}
