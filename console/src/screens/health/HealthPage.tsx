// Màn Sức khỏe hệ thống (kế hoạch M1 Task 53; mockup đã duyệt docs/mockups/m1/suc-khoe.html, trạng thái A, B). Đọc
// getPlatformHealth (quyền platform.health.read), tự tải lại mỗi 20 s (ADR-42) và khi lớp realtime báo resync (nối
// sẵn ở queryClient). Trạng thái C (không có quyền) do định tuyến chung lo (app/router.tsx).
import { useQuery } from "@tanstack/react-query";
import { useId, type ReactNode } from "react";
import { Link } from "react-router";
import { getPlatformHealth, type BackupHealth, type PlatformHealth } from "../../api";
import { errorMessage, unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { Button, Notice, PageHeader, Stack, StatusChip, Card } from "../../ui";
import {
  ageText,
  allClear,
  beatText,
  clock,
  clockDay,
  count,
  downAlertAt,
  groupAlerts,
  hoursText,
  processRows,
  tileCols,
  type ProcessRow,
} from "./healthRules";
import "./health.css";

/** Chu kỳ tự tải lại (ADR-42). */
export const REFRESH_MS = 20_000;
/** Số loại lỗi hiện trên màn này; đủ 10 loại ở màn Sự kiện lỗi (Task 330). */
const TOP_ERRORS = 3;
/** Đường dẫn màn Sự kiện lỗi (Task 330, `src/screens/errors/route.tsx`). */
export const ERRORS_PATH = "/he-thong/su-kien-loi";
/** Đường dẫn màn Việc nền; ?trang-thai= mở đúng thẻ (H6). */
export const JOBS_PATH = "/he-thong/viec-nen";

/** Việc bị ảnh hưởng khi một vai trò ngừng (spec 04: ba vai trò ingest, api, worker). */
const ROLE_EFFECT: Record<string, string> = {
  worker: "Việc nền (xử lý ảnh, gửi lệnh ra hãng) đang chờ.",
  ingest: "Tin và webhook mới chưa được nhận vào hệ thống.",
  api: "Màn hình có thể không tải được dữ liệu.",
};

export function HealthPage() {
  const q = useQuery({
    queryKey: queryKey("platform.health"),
    queryFn: () => unwrap(getPlatformHealth()),
    refetchInterval: REFRESH_MS,
  });
  const h = q.data;

  return (
    <Stack gap="lg">
      <PageHeader
        title="Sức khỏe hệ thống"
        crumbs={[{ label: "Cài đặt", to: "/settings" }, { label: "Sức khỏe hệ thống" }]}
        meta={`Tự cập nhật mỗi 20 giây${q.dataUpdatedAt > 0 ? ` · lần cuối ${clock(new Date(q.dataUpdatedAt), true)}` : ""}`}
        actions={
          <Button
            disabled={q.isFetching}
            onClick={() => {
              void q.refetch();
            }}
          >
            Tải lại ngay
          </Button>
        }
      />
      {q.isPending && <p className="muted">Đang tải…</p>}
      {q.isError && (
        <Notice tone="err">
          {h === undefined
            ? errorMessage(q.error)
            : `Không tải lại được: ${errorMessage(q.error)} Số dưới là lần cuối.`}
        </Notice>
      )}
      {h !== undefined && (allClear(h) ? <AllClear h={h} /> : <Detail h={h} />)}
    </Stack>
  );
}

/** Lưới ô đều cột: số cột chia hết số ô (không để một ô nằm lẻ trên hàng), cao bằng nhau. */
function Tiles({
  n,
  label,
  phoneOne,
  children,
}: {
  n: number;
  label?: string;
  /** Điện thoại: một cột (số ô lẻ thì 2 cột sẽ có ô nằm lẻ). */
  phoneOne?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={phoneOne === true ? "hk-tiles hk-tiles-one" : "hk-tiles"}
      data-cols={String(tileCols(n))}
      role={label === undefined ? undefined : "group"}
      aria-label={label}
    >
      {children}
    </div>
  );
}

/** Trạng thái B: mọi thứ bình thường. */
function AllClear({ h }: { h: PlatformHealth }) {
  const rows = processRows(h.processes);
  return (
    <Stack gap="lg">
      <Notice tone="ok" title="Mọi tiến trình đang chạy.">
        Không có việc hỏng, không có cảnh báo trong 24 giờ.
      </Notice>
      <Section title="Tiến trình và hàng đợi">
        <Tiles phoneOne n={rows.length + 2}>
          {rows.map((p) => (
            <ProcessKpi key={p.role} p={p} withAge={false} />
          ))}
          <Kpi label="Hỏng" to={`${JOBS_PATH}?trang-thai=dead`}>
            <span className="hk-v">{count(h.queue.dead)}</span>
          </Kpi>
          <Kpi label="Không chắc đã gửi" to={`${JOBS_PATH}?trang-thai=in_doubt`}>
            <span className="hk-v">{count(h.queue.inDoubt)}</span>
          </Kpi>
        </Tiles>
      </Section>
      <Section title="Sao lưu">
        <Tiles n={2}>
          <BackupKpis b={h.backup} />
        </Tiles>
      </Section>
    </Stack>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <Stack gap="ms">
        <h2 id={id}>{title}</h2>
        {children}
      </Stack>
    </section>
  );
}

/** Trạng thái A: có gì đó cần xem. */
function Detail({ h }: { h: PlatformHealth }) {
  const rows = processRows(h.processes);
  const down = rows.filter((p) => p.down);
  return (
    <Stack gap="lg">
      {down.length > 0 && (
        <Notice tone="err" title={`${count(down.length)} tiến trình ngừng: ${down.map((p) => p.role).join(", ")}.`}>
          {down
            .map((p) => {
              const at = downAlertAt(h.alerts, p.role);
              return [ROLE_EFFECT[p.role], at && `Đã gửi cảnh báo gấp lúc ${clock(at)}.`].filter(Boolean).join(" ");
            })
            .filter((s) => s !== "")
            .join(" ")}
        </Notice>
      )}

      <Section title="Tiến trình">
        <Tiles phoneOne n={rows.length}>
          {rows.map((p) => (
            <ProcessKpi key={p.role} p={p} withAge />
          ))}
        </Tiles>
      </Section>

      <Section title="Hàng đợi việc nền">
        <Tiles n={4}>
          <Kpi label="Việc chờ lâu nhất">
            <span className="hk-v">{h.queue.pending === 0 ? "—" : ageText(h.queue.oldestPendingAgeS)}</span>
          </Kpi>
          <Kpi label="Đang chờ">
            <span className="hk-v">{count(h.queue.pending)}</span>
          </Kpi>
          <Kpi label="Hỏng (đã thử hết lần)" bad={h.queue.dead > 0} to={`${JOBS_PATH}?trang-thai=dead`}>
            <span className="hk-v">{count(h.queue.dead)}</span>
            {h.queue.dead > 0 && <span className="small">Cần người xem</span>}
          </Kpi>
          <Kpi label="Không chắc đã gửi" warn={h.queue.inDoubt > 0} to={`${JOBS_PATH}?trang-thai=in_doubt`}>
            <span className="hk-v">{count(h.queue.inDoubt)}</span>
            {h.queue.inDoubt > 0 && <span className="small">Cần tra ở bên nhận</span>}
          </Kpi>
        </Tiles>
      </Section>

      <Section title="Tin vào và sao lưu">
        <Tiles n={3}>
          <Kpi label="Tin chờ ghi (ingest)">
            <span className="hk-v">{count(h.ingest.spoolFiles)}</span>
            <span className="small muted">tệp đệm trên đĩa</span>
          </Kpi>
          <BackupKpis b={h.backup} />
        </Tiles>
      </Section>

      <div className="hk-cards">
        <ErrorsCard h={h} />
        <AlertsCard h={h} />
      </div>
    </Stack>
  );
}

function Kpi({
  label,
  bad = false,
  warn = false,
  to,
  children,
}: {
  label: string;
  bad?: boolean;
  /** Nên xem (vàng, DESIGN.md: "cần chú ý"), không phải việc gấp. */
  warn?: boolean;
  /** Có thì cả ô là liên kết (H6: Hỏng, Không chắc đã gửi mở Việc nền đúng thẻ). */
  to?: string;
  children: ReactNode;
}) {
  const id = useId();
  const cls = `${bad ? "hk-tile is-bad" : warn ? "hk-tile is-warn" : "hk-tile"}${to === undefined ? "" : " hk-link"}`;
  const body = (
    <>
      <span className="hk-l" id={id}>
        {label}
      </span>
      {children}
    </>
  );
  if (to !== undefined)
    return (
      <Link to={to} className={cls} aria-label={`${label}: mở Việc nền`}>
        {body}
      </Link>
    );
  return (
    <div className={cls} role="group" aria-labelledby={id}>
      {body}
    </div>
  );
}

function ProcessKpi({ p, withAge }: { p: ProcessRow; withAge: boolean }) {
  let state: string;
  if (!p.down) state = "Đang chạy";
  else if (p.ageS === null) state = "Chưa có nhịp sống";
  else state = `Ngừng ${ageText(p.ageS)}`;
  return (
    // Tiến trình ngừng: chip tông trung tính, không đỏ (khung báo đỏ đầu trang đã nêu tên tiến trình; Một Màu Một Nghĩa).
    <div className="hk-tile" role="group" aria-label={p.role}>
      <span className="hk-l">{p.role}</span>
      <span className="hk-st">
        <StatusChip tone={p.down ? "off" : "current"}>{state}</StatusChip>
      </span>
      {withAge && p.ageS !== null && (
        <span className="small muted">
          {p.down ? `Nhịp sống cuối ${beatText(p.ageS)} trước` : `Nhịp sống ${beatText(p.ageS)} trước`}
        </span>
      )}
    </div>
  );
}

function BackupKpis({ b }: { b: BackupHealth }) {
  const drillFailed = b.lastDrillOk === false;
  return (
    <>
      <Kpi label="Sao lưu đầy đủ gần nhất">
        <span className="hk-v">{b.lastBaseAgeH === undefined ? "—" : hoursText(b.lastBaseAgeH)}</span>
        <span className="small muted">{b.lastBaseAgeH === undefined ? "Chưa có bản nào" : "trước"}</span>
      </Kpi>
      <Kpi label="Diễn tập khôi phục gần nhất" bad={drillFailed}>
        <span className="hk-v">{b.lastDrillAgeH === undefined ? "—" : hoursText(b.lastDrillAgeH)}</span>
        {b.lastDrillAgeH === undefined && <span className="small muted">Chưa diễn tập</span>}
        {b.lastDrillOk !== undefined && (
          <span className="hk-st">
            <StatusChip tone={drillFailed ? "danger" : "success"}>{drillFailed ? "Không đạt" : "Đạt"}</StatusChip>
          </span>
        )}
      </Kpi>
    </>
  );
}

/** Khối của màn sức khỏe: thẻ có tên vùng theo tiêu đề, nút phụ cạnh tiêu đề. */
function HkCard({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <Card as="section" className="hk-card" aria-labelledby={id}>
      <div className="hk-card-h">
        <h2 id={id}>{title}</h2>
        {action}
      </div>
      {children}
    </Card>
  );
}

function ErrorsCard({ h }: { h: PlatformHealth }) {
  return (
    <HkCard
      title="Lỗi nhiều nhất 24 giờ"
      action={
        h.errors.length > 0 && (
          <Button variant="text" to={ERRORS_PATH}>
            {`Xem đủ ${String(h.errors.length)} loại`}
          </Button>
        )
      }
    >
      {h.errors.length === 0 ? (
        <p className="muted">Không có lỗi trong 24 giờ.</p>
      ) : (
        <ul className="alerts">
          {h.errors.slice(0, TOP_ERRORS).map((e) => (
            <li key={e.fingerprint} className="row-between">
              <span className="grow">
                <b className="wrap">{e.name}</b>
                <br />
                <span className="small muted">
                  {e.role} · lần cuối {clock(new Date(e.lastSeenAt))}
                </span>
              </span>
              <span className="num bold">{count(e.count)} lần</span>
            </li>
          ))}
        </ul>
      )}
    </HkCard>
  );
}

function AlertsCard({ h }: { h: PlatformHealth }) {
  return (
    <HkCard title="Cảnh báo đã gửi 24 giờ">
      {h.alerts.length === 0 ? (
        <p className="muted">Không có cảnh báo trong 24 giờ.</p>
      ) : (
        <ul className="alerts">
          {groupAlerts(h.alerts).map((a) => (
            <li key={a.key} className="row-between">
              <span className="grow">
                <b className="wrap">{a.key}</b>
                {a.times > 1 && <span className="num bold">{` · ${count(a.times)} lần`}</span>}
                <br />
                <span className="small muted">{`lần cuối ${clockDay(new Date(a.lastAt))}`}</span>
              </span>
              <StatusChip tone={a.severity === "urgent" ? "danger" : "off"}>
                {a.severity === "urgent" ? "Gấp" : "Thường"}
              </StatusChip>
            </li>
          ))}
        </ul>
      )}
      <p className="hint">Gấp: cần xử lý ngay. Thường: xem trong ngày.</p>
    </HkCard>
  );
}
