// Khung chung của mọi báo cáo: tên, bộ lọc ngày và kho, nút Cột, Xuất dữ liệu và In báo cáo (khóa), và ba trạng thái
// tải / lỗi / rỗng cộng "đang tính nền". Màn báo cáo chỉ khai cột (ReportTable) và nguồn số (usePendingReport).
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { CalendarDays, ChevronDown, ChevronLeft, CircleAlert, Clock } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  ColumnMenu,
  DateField,
  EmptyBlock,
  LoadingLines,
  LockedItems,
  PageHeader,
  usePerms,
  type Columns,
  type LaterColumn,
} from "../../shared/khung";
import { periodText } from "./format";
import { useReportWarehouses } from "./inventoryData";
import { periodError, presetPeriod, type PeriodPreset } from "./period";
import { carriedSearch, useReportFilter } from "./useReportFilter";
import type { ReportState } from "./useReport";

const QUICK: readonly { preset: PeriodPreset; label: string }[] = [
  { preset: "today", label: "Hôm nay" },
  { preset: "yesterday", label: "Hôm qua" },
  { preset: "7d", label: "7 ngày" },
  { preset: "14d", label: "14 ngày" },
  { preset: "30d", label: "30 ngày" },
  { preset: "month", label: "Tháng này" },
];

const DAY_TEXT = { from: "Từ ngày", to: "Đến ngày" } as const;

function DateFilter() {
  const f = useReportFilter();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({ from: f.period.from, to: f.period.to });
  const problem = periodError(draft, f.today);
  const name = QUICK.find((q) => q.preset === f.period.preset)?.label;
  const range = periodText(f.period.from, f.period.to);
  return (
    <Popover
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (v) setDraft({ from: f.period.from, to: f.period.to });
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="outline" size="lg" className="max-w-full tabular-nums" aria-label="Khoảng ngày">
          <CalendarDays /> <span className="truncate">{name === undefined ? range : `${name}: ${range}`}</span>
          <ChevronDown />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-80 flex-col gap-3 p-3">
        <div className="grid grid-cols-3 gap-2">
          {QUICK.map((q) => (
            <Button
              key={q.preset}
              variant={f.period.preset === q.preset ? "default" : "outline"}
              onClick={() => {
                f.setPeriod(presetPeriod(q.preset, f.today));
                setOpen(false);
              }}
            >
              {q.label}
            </Button>
          ))}
        </div>
        <form
          className="flex flex-col gap-2 border-t pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (problem !== null) return;
            f.setPeriod({ preset: "custom", ...draft });
            setOpen(false);
          }}
        >
          <div className="grid grid-cols-2 gap-2">
            {(["from", "to"] as const).map((k) => (
              <div key={k} className="flex flex-col gap-1">
                <Label htmlFor={`ky-${k}`}>{DAY_TEXT[k]}</Label>
                <DateField
                  id={`ky-${k}`}
                  label={DAY_TEXT[k]}
                  max={f.today}
                  value={draft[k]}
                  onChange={(v) => {
                    setDraft({ ...draft, [k]: v });
                  }}
                />
              </div>
            ))}
          </div>
          {problem !== null && <p className="text-xs text-destructive">{problem}</p>}
          <div className="flex justify-between gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                f.clearPeriod();
                setOpen(false);
              }}
            >
              Bỏ chọn
            </Button>
            <Button type="submit" variant="outline" disabled={problem !== null}>
              Xem khoảng này
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}

const ALL = "all";

/** Kho được liệt kê trong số kho máy chủ trả. */
type WarehousePick = <T extends { id: string }>(list: readonly T[]) => readonly T[];

function WarehouseFilter({ pick }: { pick: WarehousePick }) {
  const f = useReportFilter();
  // Danh sách kho cần inventory.read. Thiếu quyền thì ẩn ô lọc; link có sẵn kho thì giữ ô để bỏ lọc được.
  const can = usePerms().can("inventory.read");
  const q = useReportWarehouses(can);
  if (!can && f.warehouseId === "") return null;
  return (
    <Select
      value={f.warehouseId === "" ? ALL : f.warehouseId}
      onValueChange={(v) => {
        f.setParam("kho", v === ALL ? "" : v);
      }}
    >
      <SelectTrigger className="h-9 w-48 max-w-full" aria-label="Kho hàng">
        <SelectValue placeholder="Chọn kho" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>Tất cả kho</SelectItem>
        {pick(q.data ?? []).map((w) => (
          <SelectItem key={w.id} value={w.id}>
            {w.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function ReportFrame<Id extends string>({
  title,
  noDate = false,
  warehouses = (list) => list,
  columns,
  laterColumns,
  filters,
  top,
  children,
}: {
  title: string;
  /** Báo cáo chỉ có số hiện tại (Tồn kho): không có ô chọn ngày. */
  noDate?: boolean;
  /** Thu hẹp ô lọc kho theo quyền của báo cáo. */
  warehouses?: WarehousePick;
  /** Có thì hiện nút Cột. */
  columns?: Columns<Id>;
  /** Cột chưa làm, liệt kê có khóa trong nút Cột. */
  laterColumns?: readonly LaterColumn<Id>[];
  /** Ô lọc riêng của báo cáo, đứng sau ngày và kho. */
  filters?: ReactNode;
  /** Trên bộ lọc: tab, khối Lưu ý. */
  top?: ReactNode;
  children: ReactNode;
}) {
  const [sp] = useSearchParams();
  return (
    <div className="flex min-w-0 flex-col gap-4 p-4 md:px-6 md:pt-5">
      <div className="flex flex-col gap-1">
        <Link
          to={`/bao-cao${carriedSearch(sp)}`}
          className="inline-flex items-center gap-1 self-start text-sm font-medium text-primary-strong max-md:min-h-9"
        >
          <ChevronLeft className="size-4" aria-hidden /> Báo cáo
        </Link>
        <PageHeader title={title} actions={<LockedItems items={["Xuất dữ liệu", "In báo cáo"]} />} />
      </div>
      {top}
      <div className="flex flex-wrap items-center gap-2">
        {!noDate && <DateFilter />}
        <WarehouseFilter pick={warehouses} />
        {filters}
        {columns !== undefined && (
          <div className="ml-auto">
            <ColumnMenu c={columns} later={laterColumns} />
          </div>
        )}
      </div>
      {children}
    </div>
  );
}

/** Thân báo cáo theo trạng thái của số liệu. `children` chỉ chạy khi đã có số và không rỗng. */
export function ReportBody<T>({
  report,
  isEmpty,
  noDate = false,
  emptyTitle,
  children,
}: {
  emptyTitle?: string;
  report: ReportState<T>;
  isEmpty: (data: T) => boolean;
  noDate?: boolean;
  children: (data: T) => ReactNode;
}) {
  const f = useReportFilter();
  // "Sẽ báo khi xong": chỉ báo khi người xem đã thấy câu đang tính.
  const waited = useRef(false);
  useEffect(() => {
    if (report.phase === "background") waited.current = true;
    else if (waited.current && report.phase !== "loading") {
      waited.current = false;
      if (report.phase === "ready") toast.success("Báo cáo đã tính xong");
    }
  }, [report.phase]);

  const retry = (
    <Button variant="outline" onClick={report.reload}>
      Thử lại
    </Button>
  );
  const box = (content: ReactNode) => <Card className="p-4">{content}</Card>;

  if (!noDate && f.bad !== null) return box(<EmptyBlock icon={CalendarDays} title={f.bad} />);
  if (report.phase === "loading") return box(<LoadingLines n={9} />);
  if (report.phase === "background") {
    return box(
      <EmptyBlock
        icon={Clock}
        title="Đang tính, sẽ báo khi xong"
        text={report.message ?? "Kỳ dài nên máy tính ở nền. Bạn vẫn làm việc khác được."}
        {...(report.message === null
          ? {}
          : {
              action: (
                <Button variant="outline" onClick={report.retryRun}>
                  Thử lại
                </Button>
              ),
            })}
      />,
    );
  }
  if (report.phase !== "ready" || report.data === null) {
    return box(
      <EmptyBlock
        icon={CircleAlert}
        title="Chưa tải được báo cáo"
        {...(report.message === null ? {} : { text: report.message })}
        action={retry}
      />,
    );
  }
  if (isEmpty(report.data)) {
    return box(
      <EmptyBlock
        title={emptyTitle ?? (noDate ? "Chưa có số liệu" : "Không có số liệu trong khoảng ngày này")}
        {...(noDate || !f.sp.has("ky")
          ? {}
          : {
              action: (
                <Button variant="outline" onClick={f.clearPeriod}>
                  Xem 7 ngày gần nhất
                </Button>
              ),
            })}
      />,
    );
  }
  return <>{children(report.data)}</>;
}
