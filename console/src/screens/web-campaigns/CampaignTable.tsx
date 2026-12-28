// Dòng của danh sách chiến dịch: bảng trên máy tính, thẻ trên điện thoại. Bấm cả dòng là mở.
import type { MouseEvent, ReactNode } from "react";
import { Link } from "react-router";
import { ChevronDown } from "lucide-react";
import type { WebCampaign } from "../../api";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { TableBody, TableCell, TableRow } from "@/components/ui/table";
import { cn } from "cn";
import {
  CAMPAIGN_HUE,
  ColumnHead,
  ColumnTable,
  Money,
  StatusBadge,
  formatDateTime,
  type Columns,
} from "../../shared/khung";
import type { CampaignColumnId } from "./campaignColumns";
import { PLACE_TEXT, STATUS_TEXT, rowActions, scopeText, type RowAction } from "./campaignRules";

export interface RowProps {
  linkTo: (c: WebCampaign) => string;
  open: (c: WebCampaign) => void;
  canManage: boolean;
  /** Đang ghi: khóa mọi menu dòng. */
  busy: boolean;
  busyId: string | null;
  /** Tên danh mục theo mã. */
  names: ReadonlyMap<string, string>;
  onAct: (a: RowAction, c: WebCampaign) => void;
}

const stop = (e: MouseEvent) => {
  e.stopPropagation();
};
const ACTION_TEXT: Readonly<Record<RowAction, string>> = {
  edit: "Sửa",
  preview: "Xem trước và bật",
  pause: "Tạm dừng",
  copy: "Sao chép link ưu đãi",
  delete: "Xóa",
};

export function CampaignBadge({ c }: { c: WebCampaign }) {
  return <StatusBadge hue={CAMPAIGN_HUE[c.status]}>{STATUS_TEXT[c.status]}</StatusBadge>;
}

function StatusMenu({ c, row }: { c: WebCampaign; row: RowProps }) {
  const actions = rowActions(c.status).filter((a) => row.canManage || a === "copy");
  if (actions.length === 0) return <CampaignBadge c={c} />;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          className="-ml-1 h-8 max-w-full gap-1 px-1 max-md:h-11"
          aria-label={`Thao tác ${c.name}`}
          disabled={row.busy}
        >
          <CampaignBadge c={c} />
          {row.busyId === c.id ? <Spinner /> : <ChevronDown className="text-muted-foreground" />}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56" onClick={stop}>
        {actions.map((a) => (
          <DropdownMenuItem
            key={a}
            className="py-1.5 max-md:py-3"
            variant={a === "delete" ? "destructive" : "default"}
            onSelect={() => {
              row.onAct(a, c);
            }}
          >
            {ACTION_TEXT[a]}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function cell(id: CampaignColumnId, c: WebCampaign, row: RowProps): ReactNode {
  switch (id) {
    case "name":
      return (
        <Link
          to={row.linkTo(c)}
          className="line-clamp-2 font-semibold text-primary-strong hover:underline"
          onClick={stop}
        >
          {c.name}
        </Link>
      );
    case "percent":
      return `${String(c.percent)}%`;
    case "scope":
      return <span className="line-clamp-2">{scopeText(c, row.names)}</span>;
    case "place":
      return PLACE_TEXT[c.appliesTo];
    case "period":
      return (
        <>
          <div>{formatDateTime(c.startsAt)}</div>
          <div>{formatDateTime(c.endsAt)}</div>
        </>
      );
    case "revenue":
      return c.revenue === undefined ? "-" : <Money value={c.revenue} />;
    case "status":
      return (
        <div className="max-w-full" onClick={stop}>
          <StatusMenu c={c} row={row} />
        </div>
      );
  }
}

const align = (id: CampaignColumnId) =>
  id === "percent" || id === "revenue" ? "text-right" : id === "scope" || id === "status" ? "pl-4" : "";

export function DesktopTable({
  rows,
  columns: cols,
  measure,
  ...row
}: RowProps & {
  rows: readonly WebCampaign[];
  columns: Columns<CampaignColumnId>;
  measure: Columns<CampaignColumnId>["measure"];
}) {
  return (
    <ColumnTable
      measure={measure}
      width={cols.total}
      head={cols.shown.map((s, i) => (
        <ColumnHead
          key={s.id}
          col={s}
          align={cn("h-auto py-2 leading-4 whitespace-normal", i === 0 && "pl-4", align(s.id))}
        >
          {s.label}
        </ColumnHead>
      ))}
    >
      <TableBody>
        {rows.map((c) => (
          <TableRow
            key={c.id}
            className="cursor-pointer border-0 bg-card transition-none hover:bg-muted has-aria-expanded:bg-muted"
            onClick={(e) => {
              // Bấm trong menu cũng bong bóng tới đây qua cây React: chỉ nhận cú bấm nằm trong dòng.
              if (e.target instanceof Element && e.currentTarget.contains(e.target)) row.open(c);
            }}
          >
            {cols.shown.map((s, i) => (
              <TableCell
                key={s.id}
                style={s.style}
                className={cn(
                  "border-b border-input py-2.5 whitespace-normal tabular-nums",
                  i === 0 && "pl-4",
                  align(s.id),
                  s.className,
                )}
              >
                {cell(s.id, c, row)}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </ColumnTable>
  );
}

export function PhoneRow({ c, ...row }: RowProps & { c: WebCampaign }) {
  return (
    <li
      className="flex flex-col gap-2 p-3"
      onClick={(e) => {
        if (e.target instanceof Element && e.currentTarget.contains(e.target)) row.open(c);
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <Link
          to={row.linkTo(c)}
          className="line-clamp-2 min-w-0 font-semibold break-words text-primary-strong"
          onClick={stop}
        >
          {c.name}
        </Link>
        <div className="-mt-1.5 shrink-0" onClick={stop}>
          <StatusMenu c={c} row={row} />
        </div>
      </div>
      <div className="line-clamp-2">
        Giảm {c.percent}% · {scopeText(c, row.names)}
      </div>
      <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs text-foreground-mid tabular-nums">
        <span>
          {formatDateTime(c.startsAt)} - {formatDateTime(c.endsAt)}
        </span>
        <span>{PLACE_TEXT[c.appliesTo]}</span>
        {c.revenue !== undefined && (
          <span>
            Đã giao <Money value={c.revenue} />
          </span>
        )}
      </div>
    </li>
  );
}
