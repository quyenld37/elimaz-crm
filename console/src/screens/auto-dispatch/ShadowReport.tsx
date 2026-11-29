// Báo cáo chạy thử bóng của tự gửi hãng (Task 585; đề xuất mục 7, QĐ-TG-6): mỗi ngày bao nhiêu đơn bóng khớp với việc
// nhân viên làm, bao nhiêu lệch, đủ điều kiện bật gửi thật chưa. Chỉ đọc, tính từ sổ quyết định ở máy chủ.
import { useQuery } from "@tanstack/react-query";
import { getAutoDispatchShadowReport, type AutoDispatchShadowDay } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { DataTable, Notice, type DataColumn } from "../../ui";

export const SHADOW_KEY = "fulfillment.auto_dispatch.shadow_report";
const key = queryKey(SHADOW_KEY);

/** 9859 → "98,59%"; chưa có đơn rõ → "—". */
export function rateText(bp: number | undefined): string {
  if (bp === undefined) return "—";
  return `${String(Math.floor(bp / 100))},${String(bp % 100).padStart(2, "0")}%`;
}

const dayText = (d: string): string => d.split("-").reverse().join("/");

const COLUMNS: readonly DataColumn<AutoDispatchShadowDay>[] = [
  { key: "date", header: "Ngày", cell: (d) => dayText(d.date) },
  { key: "matchSend", header: "Khớp: gửi", align: "right", cell: (d) => d.matchSend },
  { key: "matchHold", header: "Khớp: giữ", align: "right", cell: (d) => d.matchHold },
  { key: "wrongSend", header: "Tự gửi nhầm", align: "right", cell: (d) => d.wrongSend },
  { key: "overHold", header: "Giữ nhầm", align: "right", cell: (d) => d.overHold },
  { key: "pending", header: "Chưa rõ", align: "right", cell: (d) => d.pending },
  { key: "rate", header: "Khớp", align: "right", cell: (d) => rateText(d.matchRateBp) },
];

export function ShadowReport() {
  const q = useQuery({ queryKey: key, queryFn: () => unwrap(getAutoDispatchShadowReport({ query: { days: 14 } })) });
  const r = q.data;
  return (
    <section className="card" aria-label="Báo cáo chạy thử bóng">
      <h2>Báo cáo chạy thử bóng (14 ngày gần nhất)</h2>
      <p className="muted">
        So kết luận của hệ thống (lẽ ra gửi / lẽ ra giữ lại) với việc nhân viên đã làm. “Tự gửi nhầm”: hệ thống định gửi
        mà nhân viên không gửi. “Giữ nhầm”: hệ thống định giữ lại mà nhân viên vẫn gửi. Đơn chưa rõ thì chưa tính.
      </p>
      {r !== undefined &&
        (r.ready ? (
          <Notice tone="ok" title={`Đủ điều kiện bật gửi thật: khớp ${rateText(r.total.matchRateBp)}`}>
            Cần chủ shop xác nhận trước khi bật.
          </Notice>
        ) : (
          <Notice tone="warn" title={`Chưa đủ điều kiện bật gửi thật (khớp ${rateText(r.total.matchRateBp)})`}>
            {r.notReadyReasons.join("; ")}.
          </Notice>
        ))}
      <DataTable
        caption="Khớp và lệch theo ngày"
        columns={COLUMNS}
        rows={r?.days}
        rowKey={(d) => d.date}
        loading={q.isPending}
        loadingLabel="Đang tải báo cáo"
        error={q.isError ? q.error : undefined}
        onRetry={() => void q.refetch()}
        empty={{ title: "Chưa có đơn nào được chấm ở chế độ chạy thử" }}
      />
      {r !== undefined && r.overHoldRules.length > 0 && (
        <p>Luật giữ nhầm nhiều nhất: {r.overHoldRules.map((x) => `${x.code} (${String(x.count)} đơn)`).join(", ")}.</p>
      )}
      {r !== undefined && r.sentHours.length > 0 && (
        <p>
          Giờ nhân viên gửi hàng (để chốt giờ chốt):{" "}
          {r.sentHours.map((x) => `${String(x.hour)}h: ${String(x.count)}`).join(", ")}.
        </p>
      )}
    </section>
  );
}
