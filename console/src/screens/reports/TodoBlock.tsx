// Khối "Việc cần làm ngay" của Tổng quan (HV12, Task 574, API Task 576 getTodo; mockup ux-2911/man-chinh.html mục 2).
// Gom việc từ mọi nơi (gọi lại, chat chưa đọc, đơn kẹt ở hãng, vận đơn cần soát, chờ duyệt giảm giá, chờ gửi hãng, sắp hết
// hàng), mỗi dòng một nút Mở tới màn làm việc đó. Máy chủ chỉ trả mục người gọi có quyền (theo kho, Page được gán), nên
// màn không tự lọc theo quyền; mục số 0 không hiện. Số hiện tại, không theo kỳ; tải lại mỗi 60 giây.
import { useQuery } from "@tanstack/react-query";
import { getTodo, type Todo } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { Button, Count, EmptyState, ErrorState, LoadingState } from "../../ui";

export const TODO_REFRESH_MS = 60_000;

type Kind = Todo["items"][number]["kind"];

/** Tên việc và màn làm việc đó (route có thật trong src/screens). */
export const TODO_KINDS: Readonly<Record<Kind, { label: string; to: string }>> = {
  callbacks: { label: "Gọi lại khách", to: "/ops/callbacks" },
  unread_conversations: { label: "Tin nhắn chưa đọc", to: "/inbox" },
  stuck_shipments: { label: "Đơn kẹt ở hãng", to: "/ops/stuck" },
  review_shipments: { label: "Vận đơn cần soát", to: "/ops/review" },
  discount_approval: { label: "Đơn chờ duyệt giảm giá", to: "/don" },
  awaiting_shipment: { label: "Đơn chờ gửi hãng", to: "/don" },
  low_stock: { label: "Mẫu sắp hết hàng", to: "/kho/ton" },
};

export function TodoBlock() {
  const q = useQuery({
    queryKey: queryKey("report.todo"),
    queryFn: () => unwrap(getTodo()),
    refetchInterval: TODO_REFRESH_MS,
  });
  const items = (q.data?.items ?? []).filter((i) => i.count > 0);
  return (
    <section className="todo stack-sm" aria-label="Việc cần làm ngay">
      <div className="row-between">
        <h3>Việc cần làm ngay</h3>
        <span className="xs muted">Số hiện tại, không theo kỳ</span>
      </div>
      {q.isPending && <LoadingState active label="Đang tải việc cần làm" kind="lines" rows={3} />}
      {q.isError && (
        <ErrorState
          error={q.error}
          title="Không tải được việc cần làm"
          onRetry={() => {
            void q.refetch();
          }}
        />
      )}
      {q.isSuccess && items.length === 0 && (
        <EmptyState title="Không có việc nào cần làm ngay" text="Việc mới sẽ hiện ở đây khi có." />
      )}
      {items.length > 0 && (
        <ul className="todo-list">
          {items.map((i) => (
            <li key={i.kind}>
              <span className="grow">
                {TODO_KINDS[i.kind].label} <Count n={i.count} />
                {i.overdue !== undefined && i.overdue > 0 && (
                  <span className="err-text">{` · quá hạn ${String(i.overdue)}`}</span>
                )}
              </span>
              <Button size="sm" to={TODO_KINDS[i.kind].to}>
                <span aria-hidden="true">Mở</span>
                <span className="sr-only">{`Mở ${TODO_KINDS[i.kind].label}`}</span>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
