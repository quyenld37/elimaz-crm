// Chưa có dữ liệu phiếu: đang tải hoặc lỗi có nút thử lại.
import { ErrorBlock, LoadingLines } from "../../shared/khung";

export function MovePending({ move }: { move: { isError: boolean; error: unknown; refetch: () => unknown } }) {
  if (!move.isError) return <LoadingLines n={8} />;
  return <ErrorBlock error={move.error} what="phiếu này" onRetry={() => void move.refetch()} />;
}
