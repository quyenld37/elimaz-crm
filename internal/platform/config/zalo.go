package config

import "regexp"

// ZaloConfig là cấu hình kênh Zalo OA (Task 670–672). SiteVerification (ingest; ZALO_SITE_VERIFICATION, tùy chọn):
// mã xác thực tên miền Zalo cấp cho tiền tố URL của ingest; có thì ingest phục vụ GET /zalo_verifier<mã>.html, rỗng
// thì không.
type ZaloConfig struct {
	SiteVerification string
}

// zaloSiteCodeRe: mã xác thực nằm trong đường dẫn tệp, chỉ nhận chữ, số, "_", "-" (8–128 ký tự).
var zaloSiteCodeRe = regexp.MustCompile(`^[A-Za-z0-9_-]{8,128}$`)

// zalo đọc biến Zalo của cfg.Role.
func (r *reader) zalo(cfg *Config) {
	if cfg.Role != RoleIngest {
		return
	}
	const key = "ZALO_SITE_VERIFICATION"
	v := r.optional(key)
	if v != "" && !zaloSiteCodeRe.MatchString(v) {
		r.problems = append(r.problems, key+` chỉ gồm chữ, số, "_", "-", dài 8–128 ký tự`)
		return
	}
	cfg.Zalo.SiteVerification = v
}
