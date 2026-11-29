package xlsx

// SetMaxDataRowsForTest hạ trần số dòng của w để test ErrTooManyRows mà không ghi một triệu dòng.
func SetMaxDataRowsForTest(w *Writer, n int) { w.maxRows = n }

// XstringChainsForTest là xstringChains cho test bắt đột biến (Task 244).
func XstringChainsForTest(s string) []int { return xstringChains(s) }

// UnsanitizeForTest là unsanitize cho test bắt đột biến (Task 244).
func UnsanitizeForTest(s string) string { return unsanitize(s) }
