package main

import (
	"reflect"
	"runtime"
	"slices"
	"testing"
)

// Ba hàm dọn của xóa mềm 30 ngày được nối vào lịch platform.cleanup_tenant (Task 570).
func TestSoftDeleteCleanups_AllThreeModules(t *testing.T) {
	t.Parallel()
	var got []string
	for _, fn := range softDeleteCleanups() {
		got = append(got, runtime.FuncForPC(reflect.ValueOf(fn).Pointer()).Name())
	}
	for _, want := range []string{
		"elimaz.com.vn/crm/internal/modules/catalog.PurgeDeleted",
		"elimaz.com.vn/crm/internal/modules/customer.PurgeDeleted",
		"elimaz.com.vn/crm/internal/modules/inventory.PurgeDeletedSuppliers",
	} {
		if !slices.Contains(got, want) {
			t.Errorf("thiếu hàm dọn %s (có %v)", want, got)
		}
	}
}
