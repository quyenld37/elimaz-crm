// Báo cáo chăm sóc (việc 9): số việc, đúng hạn, gặp được; mẫu nào, size nào khách không ưng; ai mua lại sau khi chăm sóc.
// Bấm một số thì danh sách bên dưới đổi theo. Ít dữ liệu thì chỉ hiện số lượng, không hiện %.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { ClipboardList } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "cn";
import {
  EmptyBlock,
  ErrorBlock,
  ListPending,
  LoadingLines,
  LockedItems,
  formatCount,
  formatDate,
  usePerms,
} from "../../../shared/khung";
import type { CareShare, ListCareReportRowsData } from "../../../api";
import { careKey, getCareReport, listCareReportRows } from "./careApi";
import { CustomerCell, KindBadge } from "./careParts";
import { KIND_TEXT } from "./careRules";
import { percent, rowText } from "./groupRules";

const PERIODS = [7, 30, 90] as const;
const shareText = (s: CareShare) => `${formatCount(s.count)}/${formatCount(s.of)}`;

interface Pick {
  metric: ListCareReportRowsData["query"]["metric"];
  /** Tên mẫu của unhappy, kịch bản của rebuy. */
  key?: string;
  title: string;
}
const ALL: Pick = { metric: "total", title: "Mọi việc trong kỳ" };

export function ReportTab() {
  const [days, setDays] = useState<number>(30);
  const [pick, setPick] = useState<Pick>(ALL);
  const q = useQuery({
    queryKey: careKey("report", days),
    placeholderData: keepPreviousData,
    queryFn: () => getCareReport(days),
  });
  const r = q.data;
  if (r === undefined) return <ListPending list={q} what="báo cáo chăm sóc" />;
  const tile = (label: string, big: string, small: ReactNode, to: Pick) => (
    <Tile
      label={label}
      big={big}
      small={small}
      on={pick.metric === to.metric}
      onPick={() => {
        setPick(to);
      }}
    />
  );
  const share = (s: CareShare) => percent(s) ?? formatCount(s.count);
  return (
    <div className={cn("min-h-0 flex-1 md:overflow-y-auto", q.isPlaceholderData && "pointer-events-none opacity-50")}>
      <div className="flex flex-wrap items-center gap-2 border-b p-3">
        <Select
          value={String(days)}
          onValueChange={(v) => {
            setDays(Number(v));
            setPick(ALL);
          }}
        >
          <SelectTrigger
            aria-label="Kỳ báo cáo"
            className="w-40 data-[size=default]:h-9 max-md:data-[size=default]:h-11"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PERIODS.map((n) => (
              <SelectItem key={n} value={String(n)}>
                {n} ngày qua
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="ml-auto">
          <LockedItems items={["Xếp hạng nhân viên", "Xuất Excel"]} />
        </div>
      </div>
      {r.total === 0 ? (
        <EmptyBlock icon={ClipboardList} title="Kỳ này chưa có việc chăm sóc nào" text="Chọn kỳ dài hơn để xem." />
      ) : (
        <>
          <div className="grid gap-3 p-4 sm:grid-cols-3">
            {tile("Số việc", formatCount(r.total), "Đã làm hoặc đã quá hạn trong kỳ", ALL)}
            {tile("Làm đúng hạn", share(r.onTime), `${shareText(r.onTime)} việc · Bấm xem việc trễ`, {
              metric: "late",
              title: "Việc làm trễ hạn",
            })}
            {tile("Gặp được khách", share(r.reached), `${shareText(r.reached)} việc · Bấm xem việc chưa gặp`, {
              metric: "missed",
              title: "Việc chưa gặp được khách",
            })}
          </div>
          <div className="grid border-y lg:grid-cols-2 lg:divide-x max-lg:divide-y">
            <section aria-label="Khách không hài lòng theo mẫu" className="p-4">
              <h2 className="mb-1 font-semibold">Khách không hài lòng, theo mẫu và size</h2>
              {r.unhappy.length === 0 ? (
                <p className="py-2 text-foreground-mid">Chưa có đơn nào bị khách chê</p>
              ) : (
                <ul className="divide-y">
                  {r.unhappy.map((u) => (
                    <li key={u.product} className="flex items-start justify-between gap-4 py-2.5">
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <span className="font-semibold">{u.product}</span>
                        <span className="text-small tabular-nums">
                          {u.sizes.map((s) => `Size ${s.name}: ${formatCount(s.count)}`).join(" · ")}
                        </span>
                        <span className="text-small text-foreground-mid tabular-nums">
                          {u.reasons.map((x) => `${x.name} ${formatCount(x.count)}`).join(" · ")}
                        </span>
                      </div>
                      <Num
                        label={`${formatCount(u.count)} khách không ưng ${u.product}`}
                        on={pick.metric === "unhappy" && pick.key === u.product}
                        onPick={() => {
                          setPick({ metric: "unhappy", key: u.product, title: `Không ưng ${u.product}` });
                        }}
                      >
                        {formatCount(u.count)} khách
                      </Num>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section aria-label="Khách mua lại" className="p-4">
              <h2 className="mb-1 font-semibold">Mua lại trong 30 ngày sau khi chăm sóc</h2>
              {r.rebuy.length === 0 && (
                <p className="py-2 text-foreground-mid">Chưa gặp được khách nào qua việc của kịch bản</p>
              )}
              <ul className="divide-y">
                {r.rebuy.map((b) => (
                  <li key={b.kind} className="flex items-center justify-between gap-4 py-2.5">
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span>{KIND_TEXT[b.kind]}</span>
                      <span className="text-small text-foreground-mid tabular-nums">
                        {percent(b) ?? "Chưa đủ dữ liệu để tính %"}
                      </span>
                    </div>
                    <Num
                      label={`${shareText(b)} khách mua lại sau ${KIND_TEXT[b.kind]}`}
                      on={pick.metric === "rebuy" && pick.key === b.kind}
                      onPick={() => {
                        setPick({ metric: "rebuy", key: b.kind, title: `Mua lại sau ${KIND_TEXT[b.kind]}` });
                      }}
                    >
                      {shareText(b)} khách
                    </Num>
                  </li>
                ))}
              </ul>
              <p className="pt-2 text-small text-foreground-mid">
                Mua sau khi được chăm sóc, không chắc là nhờ chăm sóc. Đơn hoàn không tính.
              </p>
            </section>
          </div>
          <Rows days={days} pick={pick} />
        </>
      )}
    </div>
  );
}

function Tile({
  label,
  big,
  small,
  on,
  onPick,
}: {
  label: string;
  big: string;
  small: ReactNode;
  on: boolean;
  onPick: () => void;
}) {
  return (
    <Button
      variant="outline"
      aria-pressed={on}
      onClick={onPick}
      className={cn(
        "h-auto flex-col items-start gap-1 rounded-xl p-4 text-left font-normal whitespace-normal",
        on && "border-primary",
      )}
    >
      <span className="text-small font-semibold text-foreground-mid">{label}</span>
      <span className="text-big font-bold tracking-tight tabular-nums">{big}</span>
      <span className="text-xs text-foreground-mid tabular-nums">{small}</span>
    </Button>
  );
}

function Num({ label, on, onPick, children }: { label: string; on: boolean; onPick: () => void; children: ReactNode }) {
  return (
    <Button
      variant="link"
      aria-label={label}
      aria-pressed={on}
      className={cn("h-auto shrink-0 px-0 py-1 font-semibold tabular-nums max-md:min-h-11", on && "underline")}
      onClick={onPick}
    >
      {children}
    </Button>
  );
}

function Rows({ days, pick }: { days: number; pick: Pick }) {
  const { can } = usePerms();
  const q = useQuery({
    queryKey: careKey("report-rows", days, pick.metric, pick.key),
    queryFn: () =>
      listCareReportRows({ days, metric: pick.metric, ...(pick.key === undefined ? {} : { key: pick.key }) }),
  });
  const rows = q.data?.items;
  return (
    <section aria-label={pick.title} className="p-4">
      <h2 aria-live="polite" className="mb-1 font-semibold">
        {pick.title}
      </h2>
      {rows === undefined ? (
        q.isError ? (
          <ErrorBlock error={q.error} what="danh sách" onRetry={() => void q.refetch()} />
        ) : (
          <LoadingLines n={5} />
        )
      ) : rows.length === 0 ? (
        <p className="py-2 text-foreground-mid">Không có việc nào</p>
      ) : (
        <>
          <ul className="divide-y">
            {rows.map((x) => (
              <li
                key={x.id}
                className="grid items-center gap-x-4 gap-y-1 py-2.5 md:grid-cols-[minmax(0,1.4fr)_12rem_minmax(0,1fr)_6rem]"
              >
                <CustomerCell c={x.customer} link={can("customer.detail")} />
                <span>
                  <KindBadge kind={x.kind} />
                </span>
                <span>{rowText(x)}</span>
                <span className="text-foreground-mid tabular-nums md:text-right">{formatDate(x.at)}</span>
              </li>
            ))}
          </ul>
          {rows.length >= 50 && <p className="pt-2 text-small text-foreground-mid">Chỉ hiện 50 việc gần nhất.</p>}
        </>
      )}
    </section>
  );
}
