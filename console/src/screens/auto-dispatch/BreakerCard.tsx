// Trạng thái từng hãng của tự gửi (Task 602; đề xuất 29/11/2026 mục 6 "Khi có sự cố", cầu dao Task 584): hãng đang chạy,
// đang dừng (cầu dao mở sau 3 lỗi liên tiếp), đang thử lại (nửa mở) hay do người tắt tay. Trạng thái do máy chủ tính
// (GET breakers); nút "Mở lại" chỉ cho người có fulfillment.auto_dispatch.go_live (chỉ Chủ) và hỏi xác nhận trước.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getAutoDispatchBreakers,
  resetAutoDispatchBreaker,
  type AutoDispatchBreaker,
  type AutoDispatchSettings,
} from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Button, DataTable, Notice, StatusChip, confirm, type DataColumn, type Tone, Card } from "../../ui";
import { BREAKERS_KEY, CARRIER_LABELS } from "./autoDispatchData";

const key = queryKey(BREAKERS_KEY);

/** Mã lỗi hãng việc nền ghi (fulfillment.auto_dispatch_watch) → câu tiếng Việt; mã lạ giữ nguyên mã. */
const FAILURE_TEXT: Readonly<Record<string, string>> = {
  timeout: "hãng trả lời quá chậm",
  rate_limited: "hãng báo quá nhiều yêu cầu",
  auth: "khóa kết nối hãng bị từ chối",
  in_doubt: "chưa rõ hãng đã tạo vận đơn chưa",
  carrier_not_sent: "hãng chưa nhận vận đơn",
};

const timeText = (iso: string): string =>
  new Date(iso).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });

type Shown = "running" | "stopped" | "retrying" | "manual";
const SHOWN: Readonly<Record<Shown, { tone: Tone; text: string }>> = {
  running: { tone: "current", text: "Đang chạy" },
  stopped: { tone: "danger", text: "Đang dừng" },
  retrying: { tone: "current", text: "Đang thử lại" },
  manual: { tone: "off", text: "Tắt tay" },
};

interface Row {
  carrier: string;
  shown: Shown;
  breaker: AutoDispatchBreaker | undefined;
}

function shownOf(b: AutoDispatchBreaker | undefined, enabled: boolean): Shown {
  if (b?.status === "open") return "stopped";
  if (b?.status === "half_open") return "retrying";
  return enabled ? "running" : "manual";
}

function detail(r: Row, threshold: number, openFor: number): string {
  const b = r.breaker;
  if (r.shown === "manual") return "Đã tắt trong cài đặt: đơn của hãng này đứng chờ, bật lại thì đi tiếp.";
  if (b === undefined || b.status === "closed") {
    return b !== undefined && b.failures > 0
      ? `${String(b.failures)}/${String(threshold)} lỗi liên tiếp gần đây.`
      : "Không có lỗi.";
  }
  const why = b.lastFailure === undefined ? "" : `, lỗi cuối: ${FAILURE_TEXT[b.lastFailure] ?? b.lastFailure}`;
  const since = b.openedAt === undefined ? "" : ` Dừng từ ${timeText(b.openedAt)}.`;
  const next =
    b.status === "open" && b.openUntil !== undefined
      ? ` Tự thử lại một đơn sau ${timeText(b.openUntil)} (dừng ${String(openFor)} phút mỗi lần).`
      : " Lượt chạy tới sẽ thử một đơn.";
  return `${String(b.failures)} lỗi liên tiếp${why}.${since}${next} Đơn đứng chờ, không mất.`;
}

export function BreakerCard({ settings, canReset }: { settings: AutoDispatchSettings; canReset: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: key, queryFn: () => unwrap(getAutoDispatchBreakers()) });
  const reset = useWriteAction((idem, carrierKey: string) =>
    unwrap(resetAutoDispatchBreaker({ path: { carrierKey }, headers: { "Idempotency-Key": idem } })),
  );
  const list = q.data;
  const byKey = new Map((list?.items ?? []).map((b) => [b.carrierKey, b]));
  const carriers = [...new Set([...Object.keys(settings.carriers), ...byKey.keys()])];
  const rows: Row[] = carriers.map((c) => ({
    carrier: c,
    breaker: byKey.get(c),
    shown: shownOf(byKey.get(c), settings.carriers[c] !== false),
  }));
  const name = (c: string) => CARRIER_LABELS[c] ?? c;

  const onReset = async (r: Row) => {
    reset.reset();
    const ok = await confirm({
      title: `Mở lại ${name(r.carrier)}?`,
      body: "Việc tự gửi sẽ gọi hãng này ngay ở lượt chạy tới. Chỉ mở khi sự cố của hãng đã qua; nếu hãng vẫn lỗi, hệ thống tự dừng lại sau 3 lỗi liên tiếp.",
      confirmLabel: "Mở lại hãng",
      cancelLabel: "Quay lại",
      tone: "warn",
    });
    if (!ok) return;
    const res = await reset.run(r.carrier);
    if (res.ok) await qc.invalidateQueries({ queryKey: key });
  };

  const columns: DataColumn<Row>[] = [
    { key: "carrier", header: "Hãng", phone: "title", cell: (r) => <b>{name(r.carrier)}</b> },
    {
      key: "state",
      header: "Trạng thái",
      phone: "badge",
      // Cột vừa chip (một dòng, không cắt), để cột Chi tiết rộng ra đọc đủ câu lỗi.
      kind: "date",
      cell: (r) => <StatusChip tone={SHOWN[r.shown].tone}>{SHOWN[r.shown].text}</StatusChip>,
    },
    {
      key: "detail",
      header: "Chi tiết",
      phone: "meta",
      // Hai phần con (chữ + <wbr />) để DataTable coi là ô nhiều phần: không kẹp 2 dòng "…", câu lỗi xuống dòng đọc đủ.
      cell: (r) => (
        <span>
          {detail(r, list?.threshold ?? 3, list?.openForMinutes ?? 10)}
          <wbr />
        </span>
      ),
    },
    {
      key: "action",
      header: "",
      align: "right",
      kind: "date",
      cell: (r) =>
        canReset && (r.shown === "stopped" || r.shown === "retrying") ? (
          <Button
            variant="secondary"
            disabled={reset.pending}
            aria-label={`Mở lại ${name(r.carrier)}`}
            onClick={() => {
              void onReset(r);
            }}
          >
            Mở lại
          </Button>
        ) : null,
    },
  ];
  const stopped = rows.some((r) => r.shown === "stopped" || r.shown === "retrying");
  return (
    <Card as="section" className="ad-flat-table" aria-label="Trạng thái từng hãng">
      <h2>Trạng thái từng hãng</h2>
      <p className="small muted">
        Hãng lỗi 3 lần liên tiếp thì hệ thống tự dừng hãng đó; đơn đứng chờ và đi tiếp khi hãng trả lời lại.
      </p>
      {stopped && !canReset && <p className="small muted">Chỉ Chủ được mở lại hãng bằng tay.</p>}
      <DataTable
        caption="Cầu dao theo hãng"
        columns={columns}
        rows={q.isSuccess ? rows : undefined}
        rowKey={(r) => r.carrier}
        loading={q.isPending}
        loadingLabel="Đang tải trạng thái hãng"
        error={q.isError ? q.error : undefined}
        onRetry={() => void q.refetch()}
        empty={{ title: "Chưa có hãng nào bật tự gửi" }}
      />
      {reset.error !== null && (
        <Notice tone="err" title={reset.message ?? "Không mở lại được hãng."}>
          Tải lại trạng thái rồi thử lại.
        </Notice>
      )}
    </Card>
  );
}
