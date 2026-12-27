package httpapi

import (
	"slices"
	"strings"
	"testing"

	"elimaz.com.vn/crm/internal/modules/identity"
)

// legacyRolePerms là quyền của bốn vai trò mẫu trước ADR-50, đóng băng cho test của các vùng khác: những bộ quyền có thật
// (thiếu quyền này, có quyền kia) mà các test đó dựa vào, không đổi theo bảng tích.
func legacyRolePerms() map[string][]string {
	return map[string][]string{
		"sale": {
			"catalog.read", "order.create", "order.read", "inventory.read", "fulfillment.read", "fulfillment.ship",
			"realtime.subscribe", "customer.read", "customer.write", "order.update", "order.confirm", "order.cancel",
			"order.return", "promotion.read", "fulfillment.quote", "fulfillment.cancel",
			"fulfillment.callbacks.work", "cash.payments.record", "order.requests.read", "order.requests.manage",
			"conversation.read", "conversation.reply", "live.operate", "files.upload", "report.sales.read",
			"conversation.t2.read", "order.copy", "order.note", "order.discount", "order.price",
			"order.deleted.read", "order.return.read", "customer.detail", "customer.create", "customer.delete",
			"report.revenue.read", "report.order_status.read", "report.source.read", "report.channel.read",
			"report.best_sellers.read", "catalog.detail", "inventory.balance.read", "inventory.documents.read",
			"inventory.documents.detail", "inventory.stocktake.read", "inventory.move_lines.read",
		},
		"warehouse": {
			"catalog.read", "inventory.read", "inventory.documents.create", "inventory.documents.post",
			"inventory.stocktake", "fulfillment.read", "fulfillment.ship", "inventory.suppliers.manage",
			"realtime.subscribe", "order.read", "order.return.receive", "customer.read",
			"fulfillment.carrier_accounts.read", "fulfillment.quote", "fulfillment.cancel", "fulfillment.print",
			"fulfillment.pack", "fulfillment.manual_status", "inventory.aged.read", "report.inventory.read",
			"inventory.stocktake.opening", "inventory.legacy_return.create", "catalog.cost.read",
			"order.deleted.read", "order.return.read", "customer.detail", "catalog.detail", "inventory.balance.read",
			"inventory.documents.read", "inventory.documents.detail", "inventory.stocktake.read",
			"inventory.move_lines.read", "inventory.receipt.create", "inventory.supplier_return.create",
			"inventory.documents.update", "inventory.supplier_documents.update", "inventory.documents.note",
			"inventory.documents.delete", "inventory.move_lines.update", "inventory.move_lines.delete",
		},
		"accountant": {
			"catalog.read", "inventory.read", "order.read", "fulfillment.read", "realtime.subscribe",
			"customer.read", "promotion.read", "cash.cod.read", "cash.statements.import", "cash.statements.confirm",
			"cash.adjust", "cash.payments.record", "cash.refunds.record", "files.upload", "report.sales.read",
			"report.export", "fulfillment.unmatched.read", "reporting.launch.read", "affiliate.read",
			"affiliate.payout.approve", "affiliate.payout_profile.read", "order.deleted.read", "order.return.read",
			"customer.detail", "report.revenue.read", "report.order_status.read", "report.source.read",
			"report.channel.read", "report.best_sellers.read", "catalog.detail", "inventory.balance.read",
			"inventory.documents.read", "inventory.documents.detail", "inventory.stocktake.read",
			"inventory.move_lines.read",
		},
		"affiliate_manager": {
			"realtime.subscribe", "order.read", "catalog.read", "affiliate.read", "affiliate.manage",
			"affiliate.attribution.manage", "affiliate.rules.manage", "affiliate.payout.prepare",
			"order.deleted.read", "order.return.read", "catalog.detail",
		},
	}
}

// notLegacyManager là các quyền vai trò Quản lý cũ không có, ngoài platform.*.
func notLegacyManager() []string {
	return []string{
		"identity.users.manage", "identity.roles.manage", "identity.service_keys.manage", "cash.statements.import",
		"cash.statements.confirm", "cash.adjust", "cash.refunds.record", "cash.refunds.waive", "order.delete",
		"reporting.launch.decide", "fulfillment.auto_dispatch.go_live", "affiliate.attribution.override",
		"affiliate.rules.approve", "affiliate.adjust", "affiliate.payout.approve", "affiliate.payout_profile.read",
		"affiliate.settings.manage", "affiliate.attribution.release",
	}
}

// rolePerms: quyền của chủ shop ("owner", "manager" tính theo mọi quyền hiện có) hay của một vai trò cũ, dạng chuỗi.
func rolePerms(t *testing.T, key string) []string {
	t.Helper()
	if ps, ok := legacyRolePerms()[key]; ok {
		return ps
	}
	var out []string
	for _, d := range identity.Permissions {
		p := string(d.Key)
		if key == "owner" || !slices.Contains(notLegacyManager(), p) && !strings.HasPrefix(p, "platform.") {
			out = append(out, p)
		}
	}
	if key != "owner" && key != "manager" {
		t.Fatalf("không có vai trò %s", key)
	}
	return out
}
