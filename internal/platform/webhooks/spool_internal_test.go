package webhooks

import (
	"os"
	"path/filepath"
	"testing"
)

// Tệp có trong danh sách nhưng ingest kia đã nạp và xóa trước khi đọc tới: bỏ qua, không lỗi, không tạo tệp .corrupt.
// Database là nil: đi tới Save thì test panic.
func TestSpoolDrainFile_TakenByOtherDrainer(t *testing.T) {
	s := &Spool{Dir: t.TempDir()}
	loaded, err := s.drainFile(t.Context(), nil, "1700000000000-018f2b6e-0000-7000-8000-000000000000.json")
	if loaded || err != nil {
		t.Fatalf("drainFile = %v, %v; muốn false và không lỗi", loaded, err)
	}
	left, err := filepath.Glob(filepath.Join(s.Dir, "*"))
	if err != nil || len(left) != 0 {
		t.Fatalf("thư mục còn %v, %v", left, err)
	}
}

// Tệp còn đó mà không đọc được thì vẫn là tệp hỏng: giữ lại dưới đuôi .corrupt.
func TestSpoolDrainFile_CorruptStillKept(t *testing.T) {
	s := &Spool{Dir: t.TempDir()}
	name := "1700000000000-018f2b6e-0000-7000-8000-000000000000.json"
	if err := os.WriteFile(filepath.Join(s.Dir, name), []byte("không phải json"), spoolFileMode); err != nil {
		t.Fatal(err)
	}
	if _, err := s.drainFile(t.Context(), nil, name); err == nil {
		t.Fatal("tệp hỏng mà không báo lỗi")
	}
	if _, err := os.Stat(filepath.Join(s.Dir, name+corruptSuffix)); err != nil {
		t.Fatalf("không giữ lại tệp hỏng: %v", err)
	}
}
