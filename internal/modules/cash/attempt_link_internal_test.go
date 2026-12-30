package cash

import (
	"bytes"
	"errors"
	"regexp"
	"testing"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/platform/fieldcrypt"
	"elimaz.com.vn/crm/internal/platform/logging"
)

func linkRing(t *testing.T, spec string) *fieldcrypt.Keyring {
	t.Helper()
	k, err := fieldcrypt.ParseKeyring(logging.Secret(spec))
	if err != nil {
		t.Fatal(err)
	}
	return k
}

const (
	linkKey1 = "k1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="
	linkKey2 = "k2:AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE="
)

// Token dài 32 ký tự an toàn trong URL, dựng lại được từ khóa và mã lượt (kể cả sau khi đổi khóa), khác nhau theo lượt và shop;
// không có khóa thì báo lỗi.
func TestLinkToken_Rebuild(t *testing.T) {
	t.Parallel()
	s := &Service{d: Deps{Keys: linkRing(t, linkKey1)}}
	tenant, id := uuid.New(), uuid.New()
	tokens := func(s *Service, tenant, id uuid.UUID) []logging.Secret {
		t.Helper()
		out, err := s.linkTokens(tenant, id)
		if err != nil {
			t.Fatal(err)
		}
		return out
	}
	first := tokens(s, tenant, id)
	if len(first) != 1 || !regexp.MustCompile(`^[A-Za-z0-9_-]{32}$`).MatchString(string(first[0])) {
		t.Fatalf("token sai dạng: %d cái, dài %d", len(first), len(first[0]))
	}
	if tokens(s, tenant, id)[0] != first[0] || tokens(s, tenant, uuid.New())[0] == first[0] || tokens(s, uuid.New(), id)[0] == first[0] {
		t.Error("token không ổn định, hay trùng giữa hai lượt, hai shop")
	}
	hash := linkTokenHash(first[0])
	if len(hash) != 32 || bytes.Contains(hash, []byte(first[0])) {
		t.Errorf("băm dài %d", len(hash))
	}
	rotated := &Service{d: Deps{Keys: linkRing(t, linkKey2+","+linkKey1)}}
	if got, ok := matchLinkToken(tokens(rotated, tenant, id), hash); !ok || got != first[0] {
		t.Error("đổi khóa rồi không dựng lại được link cũ")
	}
	dropped := &Service{d: Deps{Keys: linkRing(t, linkKey2)}}
	if _, ok := matchLinkToken(tokens(dropped, tenant, id), hash); ok {
		t.Error("khóa cũ đã bỏ mà vẫn khớp")
	}
	if _, err := (&Service{}).linkTokens(tenant, id); !errors.Is(err, ErrKeysMissing) {
		t.Errorf("không có khóa: %v", err)
	}
}
