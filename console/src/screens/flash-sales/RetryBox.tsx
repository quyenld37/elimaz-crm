// Hộp lỗi tải của màn Đợt flash sale: tiêu đề, câu giải thích, nút Thử lại (không vẽ dữ liệu cũ hay số 0 thay chỗ lỗi).
import { Notice } from "../../ui";

export function RetryBox(o: { title: string; text: string; onRetry: () => void }) {
  return (
    <Notice tone="err" title={o.title} action={{ label: "Thử lại", onClick: o.onRetry }}>
      {o.text}
    </Notice>
  );
}
