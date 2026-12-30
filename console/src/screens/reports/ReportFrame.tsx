// Khung chung của mọi báo cáo: tên, bộ lọc ngày và kho, nút Cột, Xuất dữ liệu và In báo cáo (khóa), và ba trạng thái
// tải / lỗi / rỗng cộng "đang tính nền". Màn báo cáo chỉ khai cột (ReportTable) và nguồn số (usePendingReport).
import { useEffect, useRef, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { CalendarDays, ChevronLeft, CircleAlert, Clock } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  ColumnMenu,
  EmptyBlock,
  LoadingLines,
  LockedItems,
  PageHeader,
  PeriodPicker,
  usePerms,
  type Columns,
  type LaterColumn,
} from "../../shared/khung";
import { useReportWarehouses } from "./inventoryData";
import { carriedSearch, useReportFilter } from "./useReportFilter";
import type { ReportState } from "./useReport";

function DateFilter() {
  const f = useReportFilter();
  return <PeriodPicker period={f.period} today={f.today} onPick={f.setPeriod} onClear={f.clearPeriod} />;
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

/** Đầu màn của một báo cáo: link về trang danh sách (giữ bộ lọc), tên và nút. */
export function ReportHead({ title, sub, actions }: { title: string; sub?: string; actions: ReactNode }) {
  const [sp] = useSearchParams();
  return (
    <div className="flex flex-col gap-1">
      <Link
        to={`/bao-cao${carriedSearch(sp)}`}
        className="inline-flex items-center gap-1 self-start text-sm font-medium text-primary-strong max-md:min-h-9"
      >
        <ChevronLeft className="size-4" aria-hidden /> Báo cáo
      </Link>
      <PageHeader title={title} {...(sub === undefined ? {} : { sub })} actions={actions} />
    </div>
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
  return (
    <div className="flex min-w-0 flex-col gap-4 p-4 md:px-6 md:pt-5">
      <ReportHead title={title} actions={<LockedItems items={["Xuất dữ liệu", "In báo cáo"]} />} />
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
