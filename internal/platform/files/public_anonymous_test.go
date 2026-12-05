package files_test

import (
	"bytes"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/platform/files"
	"elimaz.com.vn/crm/internal/platform/files/filestest"
)

// Ảnh công khai đọc được không cần chữ ký (Task 669; spec 04 mục 16: ảnh sản phẩm đã xử lý ở bucket công khai, khách
// xem qua Cloudflare, đường dẫn = FILES_PUBLIC_BASE_URL + "/" + khóa). Trên SeaweedFS dev thật (docker/seaweedfs/s3.json,
// danh tính anonymous chỉ có Read:crm-public): GET ẩn danh một đối tượng của crm-public → 200 đúng nội dung; GET ẩn danh
// đối tượng của crm-private, liệt kê crm-public, ghi ẩn danh vào crm-public → bị từ chối.
func TestPublicBucket_AnonymousReadOnly(t *testing.T) {
	t.Parallel()
	store := filestest.S3FileStore(t)
	ep := strings.TrimSuffix(filestest.S3Config(t, filestest.S3App).Endpoint, "/")
	body := []byte("anh-cong-khai-" + uuid.NewString())
	key := "test-anonymous/" + uuid.NewString() + ".webp"
	for _, b := range []files.Bucket{files.BucketPublic, files.BucketPrivate} {
		if err := store.Put(t.Context(), b, key, bytes.NewReader(body), int64(len(body)), "image/webp"); err != nil {
			t.Fatalf("Put vào %s: %v", b, err)
		}
	}
	client := &http.Client{Timeout: 10 * time.Second}
	do := func(method, url string, in io.Reader) (int, []byte) {
		t.Helper()
		req, err := http.NewRequestWithContext(t.Context(), method, url, in)
		if err != nil {
			t.Fatal(err)
		}
		res, err := client.Do(req)
		if err != nil {
			t.Fatalf("%s %s: %v", method, url, err)
		}
		defer func() { _ = res.Body.Close() }()
		got, err := io.ReadAll(res.Body)
		if err != nil {
			t.Fatal(err)
		}
		return res.StatusCode, got
	}
	if code, got := do(http.MethodGet, ep+"/crm-public/"+key, nil); code != http.StatusOK || !bytes.Equal(got, body) {
		t.Fatalf("GET ẩn danh ảnh công khai: %d %q, muốn 200 đúng nội dung", code, got)
	}
	for _, c := range []struct {
		what, method, url string
		in                io.Reader
	}{
		{"GET ẩn danh bucket riêng tư", http.MethodGet, ep + "/crm-private/" + key, nil},
		{"liệt kê ẩn danh bucket công khai", http.MethodGet, ep + "/crm-public/", nil},
		{"ghi ẩn danh vào bucket công khai", http.MethodPut, ep + "/crm-public/test-anonymous/" + uuid.NewString(), strings.NewReader("x")},
	} {
		if code, _ := do(c.method, c.url, c.in); code != http.StatusForbidden {
			t.Errorf("%s: %d, muốn 403", c.what, code)
		}
	}
}
