package identity

import (
	"context"
	"io"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/identity/internal/store"
)

// AuditPayload mở auditPayload cho test quy luật của gói identity_test.
func AuditPayload(before, after map[string]any) (changed []string, beforeJSON, afterJSON []byte, err error) {
	return auditPayload(before, after)
}

// CreateServiceKeyWith mở createServiceKey với nguồn ngẫu nhiên của test (tiền tố trùng có chủ đích).
func CreateServiceKeyWith(ctx context.Context, tx pgx.Tx, in CreateServiceKeyInput, r io.Reader) (ServiceKey, string, error) {
	return createServiceKey(ctx, tx, in, r)
}

// OwnerOnly mở ownerOnly cho test bảng tích.
func OwnerOnly() map[Permission]string { return ownerOnly() }

// OldGrant là một gán vai trò của mô hình cũ cho test chuyển người.
type OldGrant struct {
	RoleKey     string
	Scope       Scope
	Permissions []Permission
}

// Converted mở convertAccess: người có các gán grants còn quyền gì sau khi chuyển (chủ: mọi quyền), và có phải xếp lại tay
// không.
func Converted(grants []OldGrant) (u AuthUser, review bool) {
	rows := make([]store.ListOldGrantsRow, 0, len(grants))
	for _, g := range grants {
		row := store.ListOldGrantsRow{RoleKey: g.RoleKey, ScopeType: g.Scope.Type, ScopeID: g.Scope.ID}
		for _, p := range g.Permissions {
			row.Permissions = append(row.Permissions, string(p))
		}
		rows = append(rows, row)
	}
	a := convertAccess(rows)
	if a.owner {
		for _, d := range Permissions {
			a.own = append(a.own, string(d.Key))
		}
	}
	u.WarehouseIDs = a.warehouses
	for _, p := range a.own {
		u.Grants = append(u.Grants, grantsOf(Permission(p), a.warehouses, a.pages)...)
	}
	return u, a.review
}

// CheckLock mở checkLock.
func CheckLock(target StaffRow, locked bool) error { return checkLock(target, locked) }

// CheckRows mở checkRows.
func CheckRows(ids []string) error { return checkRows(ids) }

// CoversAdded mở coversAdded.
func CoversAdded(actor, before, after AuthUser) bool { return coversAdded(actor, before, after) }

// AddsWithin mở addsWithin.
func AddsWithin(actor AuthUser, before, after []Permission) bool {
	return addsWithin(actor, before, after)
}

// OwnView mở ownView.
func OwnView(own []string) (ticked, extra, missing []string) { return ownView(own) }
