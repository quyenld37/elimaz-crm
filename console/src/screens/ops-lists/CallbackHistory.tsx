// Phần "Lịch sử" của khung gọi ở Cần gọi lại (Task 604, HV20; API listCallbackTaskCalls): mọi cuộc gọi đã ghi của đơn có
// việc này (cả các lần giao thất bại trước), mới nhất trước: lúc nào, ai gọi, kết quả, ghi chú, hẹn gọi lại. Tải thêm
// theo con trỏ (còn nextCursor thì chưa coi là hết). Đang tải, lỗi, chưa có cuộc gọi là ba trạng thái riêng; lỗi chỉ
// báo trong phần này, không khóa phần gọi. Tự đọc lại khi có báo hiệu callback_task.changed (khóa theo chủ đề đó).
import { listCallbackTaskCalls, type CallbackCall } from "../../api";
import { errorMessage, unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { shortTime } from "../../app/time";
import { Button, LoadingState, Notice } from "../../ui";
import { useOpsPaged } from "./opsData";
import { CALLBACK_TOPIC, OUTCOMES, clock, dayMonth } from "./opsRules";

/** Nhãn kết quả cuộc gọi như ở danh sách chọn; hai giá trị còn lại của hợp đồng không do nhân viên ghi nên có nhãn riêng. */
const OUTCOME_LABEL: Readonly<Record<string, string>> = {
  ...Object.fromEntries(OUTCOMES.map((o) => [o.key, o.label])),
  carrier_returning: "Hãng đang hoàn",
  delivered: "Đã giao",
};

export const callsKey = (taskId: string) => queryKey(CALLBACK_TOPIC, "calls", taskId);

function Line({ c, showAttempt }: { c: CallbackCall; showAttempt: boolean }) {
  const next = c.nextCallAt === undefined ? "" : `gọi lại ${clock(c.nextCallAt)} · ${dayMonth(c.nextCallAt)}`;
  return (
    <li className="cb-call">
      <span className="small">
        <span className="num muted">{shortTime(c.createdAt)}</span>
        {` · ${c.actor?.name ?? "Nhân viên"} · ${OUTCOME_LABEL[c.outcome] ?? c.outcome}`}
      </span>
      {(next !== "" || showAttempt) && (
        <span className="xs muted">
          {[showAttempt ? `Lần ${String(c.attemptNo)}` : "", next].filter((x) => x !== "").join(" · ")}
        </span>
      )}
      {c.note !== undefined && c.note !== "" && <span className="xs cb-note">{c.note}</span>}
    </li>
  );
}

export function CallbackHistory({ taskId, attemptNo }: { taskId: string; attemptNo: number }) {
  const { list } = useOpsPaged(callsKey(taskId), (query) =>
    unwrap(listCallbackTaskCalls({ path: { id: taskId }, query })),
  );
  const rows = list.data?.pages.flatMap((p) => p.items);
  return (
    <section className="cb-hist" aria-label="Lịch sử">
      <b className="small">Lịch sử</b>
      <LoadingState active={list.isPending} label="Đang tải lịch sử cuộc gọi" kind="lines" rows={2} />
      {list.isError && rows === undefined && (
        <Notice
          tone="err"
          action={{
            label: "Thử lại",
            onClick: () => {
              void list.refetch();
            },
          }}
        >
          {`Không tải được lịch sử cuộc gọi. ${errorMessage(list.error)}`}
        </Notice>
      )}
      {rows?.length === 0 && <p className="xs muted">Chưa có cuộc gọi nào</p>}
      {rows !== undefined && rows.length > 0 && (
        <ul className="cb-calls" aria-label="Lịch sử cuộc gọi">
          {rows.map((c) => (
            <Line key={c.id} c={c} showAttempt={c.attemptNo !== attemptNo} />
          ))}
        </ul>
      )}
      {list.hasNextPage && (
        <Button
          size="sm"
          variant="text"
          loading={list.isFetchingNextPage}
          onClick={() => {
            void list.fetchNextPage();
          }}
        >
          Tải thêm lịch sử
        </Button>
      )}
    </section>
  );
}
