package identity_test

import (
	"bytes"
	"crypto/sha256"
	"errors"
	"fmt"
	"net/netip"
	"strings"
	"testing"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/modules/identity"
)

// Test bắt đột biến còn sống của servicekeys.go (đợt mutation M5): biên của bảng chữ khóa, độ dài tên, số CIDR, khóa
// không CIDR, người làm audit là khóa dịch vụ.

// Bảng chữ của khóa đúng a–z và 2–7, gồm cả bốn ký tự biên; ký tự sát ngoài biên (và chữ hoa, chữ số 0, 1, 8, 9) bị từ
// chối ở cả tiền tố lẫn bí mật.
func TestMutM5Key_SplitAlphabetBoundaries(t *testing.T) {
	t.Parallel()
	prefix := "az27az27az27"
	secret := strings.Repeat("az27", 13)
	if got, ok := identity.SplitServiceKey("ek_" + prefix + "_" + secret); !ok || got != prefix {
		t.Fatalf("khóa chỉ gồm ký tự biên a, z, 2, 7 phải đúng dạng: %q %v", got, ok)
	}
	for _, c := range []byte{'a' - 1, 'z' + 1, '2' - 1, '7' + 1, 'A', 'Z', '0', '9', '_'} {
		badPrefix := string(c) + prefix[1:]
		badSecret := secret[:51] + string(c)
		for _, k := range []string{"ek_" + badPrefix + "_" + secret, "ek_" + prefix + "_" + badSecret} {
			if _, ok := identity.SplitServiceKey(k); ok {
				t.Errorf("ký tự %q phải làm khóa sai dạng: %q", c, k)
			}
		}
	}
}

// Tên đúng 80 ký tự (chữ có dấu, nhiều byte) và đúng 32 CIDR được nhận; 81 ký tự, 33 CIDR → ErrInvalidInput.
func TestMutM5Key_NameAndCIDRLimits(t *testing.T) {
	t.Parallel()
	e := newKeyEnv(t)
	a := e.actor(emailA)
	cidrs := func(n int) []netip.Prefix {
		out := make([]netip.Prefix, 0, n)
		for i := range n {
			out = append(out, netip.MustParsePrefix(fmt.Sprintf("10.%d.0.0/16", i)))
		}
		return out
	}
	for i, c := range []struct {
		name  string
		cidrs int
		want  error
	}{
		{strings.Repeat("ệ", 80), 0, nil},
		{strings.Repeat("ệ", 81), 0, identity.ErrInvalidInput},
		{"Web", 32, nil},
		{"Web", 33, identity.ErrInvalidInput},
	} {
		in := identity.CreateServiceKeyInput{Name: c.name, Permissions: perms("web.catalog.read"), AllowedCIDRs: cidrs(c.cidrs), Actor: a}
		k, _, err := e.create(e.tenant, in, bytes.NewReader(seq(byte(10+40*i), 40))) //nolint:gosec // G115: i < 4
		if !errors.Is(err, c.want) {
			t.Fatalf("ca %d (%d ký tự, %d CIDR): mong %v, có %v", i, len([]rune(c.name)), c.cidrs, c.want, err)
		}
		if c.want == nil && len(k.AllowedCIDRs) != c.cidrs {
			t.Fatalf("ca %d: khóa có %d CIDR, mong %d", i, len(k.AllowedCIDRs), c.cidrs)
		}
	}
}

// Khóa không có CIDR nhận mọi máy gọi, kể cả khi không có IP (không chạm database).
func TestMutM5Key_NoCIDRAllowsAnyIP(t *testing.T) {
	t.Parallel()
	full := "ek_" + strings.Repeat("a", 12) + "_" + strings.Repeat("b", 52)
	rec := identity.ServiceKeyRecord{
		ID: uuid.New(), TenantID: uuid.New(), Hash: sha256.Sum256([]byte(full)), Permissions: perms("web.catalog.read"),
	}
	for _, ip := range []netip.Addr{{}, netip.MustParseAddr("203.0.113.9"), netip.MustParseAddr("2001:db8::1")} {
		if u, err := identity.CheckServiceKey(rec, full, ip); err != nil || u.Kind != identity.KindService {
			t.Errorf("IP %v với khóa không CIDR: %+v %v", ip, u, err)
		}
	}
}

// Thu hồi bởi người gọi là khóa dịch vụ: audit actor service, actor_id là mã khóa (không phải mã nhân viên dù có),
// revoked_by NULL.
func TestMutM5Key_RevokeAuditServiceActor(t *testing.T) {
	t.Parallel()
	e := newKeyEnv(t)
	a := e.actor(emailA)
	caller, _, err := e.create(e.tenant, webInput(a, "web.catalog.read"), bytes.NewReader(seq(1, 40)))
	if err != nil {
		t.Fatal(err)
	}
	k, _, err := e.create(e.tenant, webInput(a, "web.catalog.read"), bytes.NewReader(seq(60, 40)))
	if err != nil {
		t.Fatal(err)
	}
	actor := identity.AuthUser{TenantID: e.tenant, Kind: identity.KindService, ServiceKeyID: caller.ID, UserID: a.UserID}
	if _, err := e.revoke(e.tenant, k.ID, k.Version, actor); err != nil {
		t.Fatal(err)
	}
	if n := e.s.CountIn(t, e.tenant, `SELECT count(*) FROM identity.audit_logs WHERE action = 'identity.service_key.revoke'
		AND actor_type = 'service' AND actor_id = $1 AND entity_id = $2`, caller.ID.String(), k.ID.String()); n != 1 {
		t.Fatalf("audit thu hồi của khóa dịch vụ: %d dòng", n)
	}
	if n := e.s.CountIn(t, e.tenant, `SELECT count(*) FROM identity.service_keys WHERE id = $1 AND revoked_by IS NULL
		AND revoked_at IS NOT NULL`, k.ID); n != 1 {
		t.Fatalf("khóa dịch vụ thu hồi: revoked_by phải NULL, có %d dòng khớp", n)
	}
}
