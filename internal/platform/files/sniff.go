package files

import "bytes"

// SniffImageType nhận loại ảnh theo đầu tệp (không tin header HTTP hay đuôi tên): "image/webp", "image/jpeg",
// "image/png", hoặc rỗng khi không phải ba loại đó. Dùng cho tệp ảnh đọc từ đĩa hay tải về trước khi đưa vào kho tệp
// (kho tự kiểm lại khi xử lý, mục đích Purpose.AllowedTypes).
func SniffImageType(b []byte) string {
	switch {
	case len(b) >= 12 && bytes.Equal(b[:4], []byte("RIFF")) && bytes.Equal(b[8:12], []byte("WEBP")):
		return "image/webp"
	case len(b) >= 3 && bytes.Equal(b[:3], []byte{0xFF, 0xD8, 0xFF}):
		return "image/jpeg"
	case len(b) >= 8 && bytes.Equal(b[:8], []byte("\x89PNG\r\n\x1a\n")):
		return "image/png"
	}
	return ""
}
