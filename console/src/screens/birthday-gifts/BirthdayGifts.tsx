// Màn Quà sinh nhật /khuyen-mai/qua-sinh-nhat (kế hoạch M5 Task 209 / M5-26; API Task 468; bố cục theo mockup
// docs/mockups/ux-1612 chủ shop chốt 16/12). Màn chính: dòng cài đặt (Đổi cài đặt, Chạy ngay… có hộp xác nhận số khách
// đến hạn), bốn số tổng (số của máy chủ, Task 487), khối "Cần nhắn tay" và lịch "7 ngày tới". Tất cả khách (?tab=khach),
// Cài đặt quà (?tab=cai-dat) và Đợt mã (?tab=dot-ma, đợt đang mở ?dot=) là màn con mở từ nút. Chỉ vẽ hành vi API có;
// quyền ghi promotion.birthday.manage.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { runBirthdayGifts, type BirthdayRun, type BirthdaySettings } from "../../api";
import { shortMoney } from "../reports/HourChart";
import { Button, Notice, PageHeader, Stack, StatTile, StatTiles, StatusChip, Tabs, confirm } from "../../ui";
import { ApiError, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { shortTime } from "../../app/time";
import { formatMoney } from "../products/productRules";
import { BatchList } from "./BatchList";
import { ErrorBox, Toast } from "./BirthdayParts";
import { CustomersTab } from "./CustomersTab";
import {
  MANAGE,
  TODO_LIMIT,
  headers,
  reloadBirthday,
  useGiftSettings,
  useTodo,
  useTotals,
  usePerms,
} from "./birthdayData";
import { STATES } from "./birthdayRules";
import { SettingsTab } from "./SettingsTab";
import { TodoTab } from "./TodoTab";
import { WeekCard } from "./WeekCard";
import "../don/don.css";
import "./birthday-gifts.css";
import { BIRTHDAY_GUIDE } from "./guide";

const VIEWS = ["can", "khach", "cai-dat", "dot-ma"] as const;
type View = (typeof VIEWS)[number];
const asView = (v: string | null): View => VIEWS.find((t) => t === v) ?? "can";
const SETTING_TABS = [
  { key: "cai-dat", label: "Cài đặt quà" },
  { key: "dot-ma", label: "Đợt mã" },
];
const PATH = "/khuyen-mai/qua-sinh-nhat";

const TEXT_READ_ONLY =
  'Bạn chỉ xem được: cần quyền "Quản lý quà sinh nhật" để tạo mã, đánh dấu đã nhắn, xuất CSV và đổi cài đặt.';
const NUM = new Intl.NumberFormat("vi-VN");

const triggerText = (r: BirthdayRun) => (r.trigger === "manual" ? "bấm tay" : "theo lịch");

function runText(r: BirthdayRun | undefined): string {
  if (r === undefined) return "Chưa có lượt tạo mã nào.";
  if (r.finishedAt === undefined) return `Lượt ${triggerText(r)} bắt đầu ${shortTime(r.startedAt)} đang chạy.`;
  return `Lần chạy gần nhất ${shortTime(r.startedAt)} (${triggerText(r)}): ${String(r.given)} mã mới, ${String(r.failed)} lỗi.`;
}

function RunBox({
  s,
  onSettings,
  run,
}: {
  s: BirthdaySettings;
  onSettings: () => void;
  run: { show: boolean; pending: boolean; onRun: () => void };
}) {
  return (
    <div className="box box-info bg-run" data-testid="bg-run">
      <StatusChip tone={s.enabled ? "current" : "off"}>{s.enabled ? "Đang bật" : "Đang tắt"}</StatusChip>
      <div className="bg-run-text">
        <p>
          <b>{`Giảm ${formatMoney(s.amount)}`}</b>
          {`${s.minOrder > 0 ? ` cho đơn từ ${formatMoney(s.minOrder)}` : ""} · gửi trước ${String(s.daysBefore)} ngày · dùng trong ${String(s.validDays)} ngày`}
        </p>
        {!s.enabled && (
          <p className="small">
            <b>Quà đang tắt:</b> CRM không tạo mã mới, kể cả cho khách đã đến hạn; mã đã tạo vẫn dùng được tới hạn.
          </p>
        )}
        <p className="small muted">{`${runText(s.lastRun)} Tự chạy mỗi giờ 9:00–21:00.`}</p>
      </div>
      <span className="row bg-run-acts">
        <Button size="sm" onClick={onSettings}>
          Đổi cài đặt
        </Button>
        {run.show && (
          <Button size="sm" loading={run.pending} loadingLabel="Đang tạo mã…" onClick={run.onRun}>
            Chạy ngay…
          </Button>
        )}
      </span>
    </div>
  );
}

/** Ô số (ui/StatTile) bọc một khung mang data-testid; "Cần nhắn tay" tô đỏ khi còn mã phải nhắn (việc phải làm ngay). */
function Kpi(o: { id: string; label: string; value: string; note: string; bad?: boolean }) {
  return (
    <div className="bg-kpi" data-testid={o.id}>
      <StatTile label={o.label} value={o.value} sub={o.note} alert={o.bad === true} />
    </div>
  );
}

function Kpis({ enabled }: { enabled: boolean }) {
  const todo = useTodo();
  const totals = useTotals();
  const c = totals.data?.stateCounts;
  const year = totals.data?.yearGifts;
  const n = (v: number | undefined) => (v === undefined ? (totals.isError ? "—" : "…") : NUM.format(v));
  const todoCount = todo.data?.items.length;
  const saved = c === undefined ? undefined : STATES.reduce((sum, s) => sum + c[s], 0);
  // Mockup ux-1612: "43% · mang về 18,2tr doanh số"; thiếu doanh số thì "43% mã đã tặng", chưa tặng mã thì "mã đã tặng".
  const pct =
    year === undefined || year.issued === 0 ? undefined : `${String(Math.round((year.used * 100) / year.issued))}%`;
  const revenue = year?.revenue === undefined ? undefined : `mang về ${shortMoney(year.revenue)} doanh số`;
  const usedNote =
    pct !== undefined && revenue !== undefined
      ? `${pct} · ${revenue}`
      : pct !== undefined
        ? `${pct} mã đã tặng`
        : (revenue ?? "mã đã tặng");
  return (
    <div className="bg-kpis" data-testid="bg-kpis">
      <StatTiles label="Số tổng quà sinh nhật">
        <Kpi
          id="kpi-todo"
          label="Cần nhắn tay"
          value={
            todoCount === undefined
              ? todo.isError
                ? "—"
                : "…"
              : `${NUM.format(todoCount)}${todoCount >= TODO_LIMIT ? "+" : ""}`
          }
          note="mã chưa gửi tự động được"
          bad={todoCount !== undefined && todoCount > 0}
        />
        <Kpi
          id="kpi-week"
          label="Sắp gửi mã · 7 ngày tới"
          value={n(totals.data?.upcomingWeek)}
          note={enabled ? "sẽ nhận mã tự động" : "quà đang tắt, chưa tạo mã"}
        />
        <Kpi
          id="kpi-used"
          label={year === undefined ? "Mã đã dùng · năm nay" : `Mã đã dùng · năm ${String(year.year)}`}
          value={year === undefined ? n(undefined) : `${NUM.format(year.used)} / ${NUM.format(year.issued)}`}
          note={usedNote}
        />
        <Kpi
          id="kpi-saved"
          label="Khách đã lưu sinh nhật"
          value={n(saved)}
          note={c === undefined ? "" : `${NUM.format(c.stopped)} khách đã hủy nhận`}
        />
      </StatTiles>
    </div>
  );
}

export function BirthdayGifts() {
  const [params, setParams] = useSearchParams();
  const view = asView(params.get("tab"));
  const perms = usePerms();
  const canManage = perms.can(MANAGE);
  const qc = useQueryClient();
  const settings = useGiftSettings();
  const todo = useTodo();
  const totals = useTotals();
  const [toast, setToast] = useState<string | null>(null);
  const [busyRun, setBusyRun] = useState(false);
  const runNow = useWriteAction((key: string) => unwrap(runBirthdayGifts({ headers: headers(key) })));

  const go = (t: View, extra: Record<string, string> = {}) => {
    setToast(null);
    setParams(t === "can" ? {} : { tab: t, ...extra });
  };
  const onRun = async () => {
    const due = totals.data?.stateCounts.due;
    const ok = await confirm({
      title: "Chạy tạo mã ngay?",
      body:
        due === undefined
          ? "CRM tạo mã cho khách đến hạn; website gửi qua Zalo, email với khách đồng ý kênh đó."
          : `${NUM.format(due)} khách đến hạn sẽ được tạo mã; website gửi qua Zalo, email với khách đồng ý kênh đó. Mã không gửi được hiện ở "Cần nhắn tay".`,
      confirmLabel: "Chạy ngay",
    });
    if (!ok) return;
    setBusyRun(false);
    setToast(null);
    const r = await runNow.run(undefined);
    if (r.ok) {
      setToast(`Đã chạy xong: ${String(r.data.given)} mã mới, ${String(r.data.failed)} lỗi.`);
      reloadBirthday(qc);
    } else if (r.error instanceof ApiError && r.error.code === "another_run_in_progress") {
      runNow.reset();
      setBusyRun(true);
    }
  };
  const enabled = settings.data?.enabled ?? true;
  const sub = view === "khach" ? "Tất cả khách" : view === "can" ? undefined : "Cài đặt quà";

  return (
    <div className="bg">
      <Stack gap="lg">
        <PageHeader
          guide={BIRTHDAY_GUIDE}
          title={sub ?? "Quà sinh nhật"}
          crumbs={
            sub === undefined
              ? [{ label: "Khuyến mãi" }, { label: "Quà sinh nhật" }]
              : [{ label: "Khuyến mãi" }, { label: "Quà sinh nhật", to: PATH }, { label: sub }]
          }
          meta={
            sub === undefined ? "Khách lưu ngày sinh trên website · CRM tự tạo mã và gửi trước sinh nhật" : undefined
          }
          actions={
            sub === undefined ? undefined : (
              <Button
                onClick={() => {
                  go("can");
                }}
              >
                ← Quà sinh nhật
              </Button>
            )
          }
        />
        {perms.loaded && !canManage && <Notice tone="info">{TEXT_READ_ONLY}</Notice>}
        {busyRun && (
          <Notice tone="warn" title="Đang có một lần tạo mã khác chạy.">
            Thử lại sau vài phút; không cần bấm lại nhiều lần. Kết quả hiện ở dòng "Lần chạy gần nhất".
          </Notice>
        )}
        {runNow.message !== null && <Notice tone="err">{runNow.message}</Notice>}
        <Toast text={toast} />
        {view === "can" && (
          <>
            {settings.isError ? (
              <ErrorBox error={settings.error} />
            ) : settings.data !== undefined ? (
              <RunBox
                s={settings.data}
                onSettings={() => {
                  go("cai-dat");
                }}
                run={{
                  show: canManage,
                  pending: runNow.pending,
                  onRun: () => {
                    void onRun();
                  },
                }}
              />
            ) : null}
            <Kpis enabled={enabled} />
            <div className="bg-main">
              <TodoTab todo={todo} canManage={canManage} onToast={setToast} />
              <WeekCard
                enabled={enabled}
                onAll={() => {
                  go("khach");
                }}
              />
            </div>
          </>
        )}
        {view === "khach" && <CustomersTab enabled={enabled} canManage={canManage} onToast={setToast} />}
        {(view === "cai-dat" || view === "dot-ma") && (
          <Stack gap="md">
            <Tabs
              label="Cài đặt quà sinh nhật"
              tabs={SETTING_TABS}
              value={view}
              onChange={(k) => {
                go(asView(k));
              }}
            />
            {view === "cai-dat" ? (
              <SettingsTab settings={settings} canManage={canManage} onToast={setToast} />
            ) : (
              <BatchList
                open={params.get("dot") ?? ""}
                onOpen={(id) => {
                  go("dot-ma", { dot: id });
                }}
                onClose={() => {
                  go("dot-ma");
                }}
              />
            )}
          </Stack>
        )}
      </Stack>
    </div>
  );
}
