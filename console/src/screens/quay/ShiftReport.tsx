// Báo cáo kết ca (docs/plan/kenh-ban.md, việc A6; Báo cáo → Bán lẻ → Báo cáo kết ca): bốn ô tổng như Nhanh và bảng các ca
// đã kết trong kỳ. Dòng Quẹt thẻ, Tiêu điểm, tab Chi phí, xuất dữ liệu: khóa.
import type { ReactNode } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { ChevronLeft, Lock } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { listPosShifts, type PosShiftReportSummary } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import {
  EmptyBlock,
  ListBody,
  ListPager,
  LockedItems,
  LockedTabs,
  Money,
  PageHeader,
  PeriodPicker,
  formatCount,
  parsePeriod,
  periodError,
  presetPeriod,
  useCursors,
  vnToday,
  writePeriod,
} from "../../shared/khung";
import { POS_KEYS } from "./billParts";
import { ShiftTable, Variance } from "./ShiftTable";

const TAB = "flex-none px-3 after:bg-primary data-active:text-primary-strong";

function Tile({ title, value, children }: { title: string; value: ReactNode; children?: ReactNode }) {
  return (
    <Card className="gap-2 p-4">
      <div className="text-small font-semibold text-foreground-mid">{title}</div>
      <div className="text-big font-bold tracking-tight tabular-nums">{value}</div>
      {children !== undefined && <dl className="flex flex-col gap-1 text-sm">{children}</dl>}
    </Card>
  );
}

/** Một dòng con của ô tổng; `value` undefined: mục của Nhanh chưa làm, có khóa. */
function Part({ label, value }: { label: string; value?: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className={value === undefined ? "text-muted-foreground" : "text-foreground-mid"}>{label}</dt>
      <dd className="tabular-nums">
        {value ?? <Lock aria-label="Đang khóa" className="size-3.5 text-muted-foreground" />}
      </dd>
    </div>
  );
}

function Tiles({ s }: { s: PosShiftReportSummary }) {
  const refunds = s.cashRefunds + s.bankRefunds;
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Tile title="Tổng hóa đơn" value={formatCount(s.saleCount)}>
        <Part label="Hóa đơn bán" value={formatCount(s.saleCount)} />
        <Part label="Tổng doanh thu" value={<Money value={s.revenue} />} />
        <Part label="Trả hàng" value={<Money value={refunds} />} />
      </Tile>
      <Tile title="Tổng thu" value={<Money value={s.cashSales + s.bankSales} />}>
        <Part label="Quẹt thẻ" />
        <Part label="Chuyển khoản" value={<Money value={s.bankSales} />} />
        <Part label="Tiền mặt" value={<Money value={s.cashSales} />} />
        <Part label="Tiêu điểm" />
      </Tile>
      <Tile title="Tổng chi phí" value={<Money value={refunds + s.expenses} />}>
        <Part label="Chuyển khoản trả hàng" value={<Money value={s.bankRefunds} />} />
        <Part label="Tiền mặt trả hàng" value={<Money value={s.cashRefunds} />} />
        <Part label="Chi phí khác" value={<Money value={s.expenses} />} />
      </Tile>
      <Tile title="Chênh lệch trong ca" value={<Variance value={s.variance} />}>
        <Part label="Số ca đã kết" value={formatCount(s.shiftCount)} />
      </Tile>
    </div>
  );
}

export function ShiftReport() {
  const [sp, setSp] = useSearchParams();
  const today = vnToday(new Date());
  const period = sp.has("ky") ? parsePeriod(sp, today) : presetPeriod("30d", today);
  const bad = periodError(period, today);
  const filter = { from: period.from, to: period.to, limit: 50 };
  const pages = useCursors(filter);
  const list = useQuery({
    queryKey: queryKey(POS_KEYS.shifts, "closed", filter, pages.cursor ?? ""),
    enabled: bad === null,
    placeholderData: keepPreviousData,
    queryFn: () => unwrap(listPosShifts({ query: { ...filter, ...pages.page } })),
  });
  const rows = list.data?.items ?? [];
  return (
    <div className="flex min-w-0 flex-col gap-4 p-4 md:px-6 md:pt-5">
      <div className="flex flex-col gap-1">
        <Link
          to="/bao-cao"
          className="inline-flex items-center gap-1 self-start text-sm font-medium text-primary-strong max-md:min-h-9"
        >
          <ChevronLeft className="size-4" aria-hidden /> Báo cáo
        </Link>
        <PageHeader title="Báo cáo kết ca" actions={<LockedItems items={["Xuất dữ liệu"]} />} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <PeriodPicker
          period={period}
          today={today}
          onPick={(p) => {
            const next = new URLSearchParams(sp);
            writePeriod(next, p);
            setSp(next, { replace: true });
          }}
          onClear={() => {
            setSp({}, { replace: true });
          }}
        />
      </div>
      {bad !== null ? (
        <Card>
          <EmptyBlock title="Chưa xem được kỳ này" text={bad} />
        </Card>
      ) : (
        <>
          {list.data !== undefined && <Tiles s={list.data.summary} />}
          <Card className="gap-0 py-0">
            <Tabs value="ca">
              <div className="no-scrollbar overflow-x-auto border-b">
                <TabsList variant="line" aria-label="Phần của báo cáo" className="h-11 min-w-max justify-start px-2">
                  <TabsTrigger value="ca" className={TAB}>
                    Ca làm việc
                  </TabsTrigger>
                  <LockedTabs items={["Chi phí"]} className={TAB} />
                </TabsList>
              </div>
            </Tabs>
            <ListBody
              list={list}
              what="báo cáo kết ca"
              at={pages.key + String(pages.cursors.length)}
              empty={
                rows.length === 0 ? (
                  <EmptyBlock title="Chưa có ca nào kết trong kỳ này" text="Chọn khoảng ngày dài hơn." />
                ) : null
              }
            >
              <ShiftTable rows={rows} />
            </ListBody>
            <ListPager list={list} pages={pages} size="50" onSize={() => undefined} />
          </Card>
          <p className="text-xs text-foreground-mid">
            Tiền mặt trong ca = Tiền mặt − (chi phí + trả hàng bằng tiền mặt). Tiền mặt cuối ca = Tiền đầu ca + Tiền mặt
            trong ca. Chênh lệch ca = Tiền bàn giao thực tế − Tiền mặt cuối ca.
          </p>
        </>
      )}
    </div>
  );
}
