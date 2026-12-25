// Dòng của danh sách coupon: bảng trên máy tính, thẻ trên điện thoại.
import type { MouseEvent, ReactNode } from "react";
import { Link } from "react-router";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "cn";
import {
  LockedItem,
  Money,
  PROGRAM_HUE,
  StatusBadge,
  TEXT_LATER,
  formatCount,
  formatDate,
  type Columns,
} from "../../shared/khung";
import type { Program } from "./pendingApi";
import type { ProgramColumnId } from "./programColumns";
import { STATE_TEXT, codeText, describeTerms, lastDay, rowActions, valueText, type RowAction } from "./programRules";

export interface RowProps {
  linkTo: (p: Program) => string;
  open: (p: Program) => void;
  /** Được sửa, tắt, xóa. */
  canManage: boolean;
  busy: string | null;
  onAct: (a: RowAction, p: Program) => void;
}

const stop = (e: MouseEvent) => {
  e.stopPropagation();
};
const ACTION_TEXT: Readonly<Record<RowAction, string>> = {
  edit: "Sửa",
  disable: "Tắt chương trình",
  enable: "Bật lại",
  delete: "Xóa",
};

function Badges({ p }: { p: Program }) {
  return <StatusBadge hue={PROGRAM_HUE[p.state]}>{STATE_TEXT[p.state]}</StatusBadge>;
}

/** Nhãn trạng thái, bấm ra menu dòng. Thiếu quyền sửa thì chỉ còn nhãn. */
export function StatusMenu({ p, row, className }: { p: Program; row: RowProps; className?: string }) {
  if (!row.canManage) return <Badges p={p} />;
  const actions = rowActions(p);
  const item = (a: RowAction): ReactNode => (
    <DropdownMenuItem
      key={a}
      className="py-1.5"
      variant={a === "delete" ? "destructive" : "default"}
      onSelect={() => {
        row.onAct(a, p);
      }}
    >
      {ACTION_TEXT[a]}
    </DropdownMenuItem>
  );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          className={cn("-ml-1 h-8 max-w-full gap-1 px-1 max-md:h-11", className)}
          aria-label={`Thao tác ${p.name}`}
          disabled={row.busy === p.id}
        >
          <Badges p={p} />
          {row.busy === p.id ? <Spinner /> : <ChevronDown className="text-muted-foreground" />}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60" onClick={stop}>
        {actions.length === 0 && (
          <DropdownMenuLabel className="font-normal">Website tạo và quản lý, không sửa ở đây</DropdownMenuLabel>
        )}
        <LockedItem text="Xuất dữ liệu Coupon" />
        {actions.filter((a) => a === "edit").map(item)}
        <LockedItem text="Thêm sản phẩm" />
        {actions.filter((a) => a !== "edit").map(item)}
        <DropdownMenuLabel className="font-normal">{TEXT_LATER}</DropdownMenuLabel>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function NearlyUsedUp({ p }: { p: Program }) {
  return p.nearlyUsedUp ? <StatusBadge hue="amber">Sắp hết lượt</StatusBadge> : null;
}

function Period({ p }: { p: Program }) {
  return (
    <div className="tabular-nums">
      <div>{formatDate(p.validFrom)}</div>
      <div>{lastDay(p.validTo)}</div>
    </div>
  );
}

const RIGHT: readonly ProgramColumnId[] = ["quantity", "used", "given", "value", "max", "length"];
const align = (id: ProgramColumnId) => (RIGHT.includes(id) ? "text-right" : id === "status" ? "pl-4" : "");
const none = <span className="text-foreground-mid">-</span>;

function cell(id: ProgramColumnId, p: Program, row: RowProps): ReactNode {
  switch (id) {
    case "program":
      return (
        <>
          <Link
            to={row.linkTo(p)}
            className="line-clamp-2 font-semibold text-primary-strong hover:underline"
            onClick={stop}
          >
            {p.name}
          </Link>
          <div className="truncate text-xs text-foreground-mid tabular-nums">{codeText(p)}</div>
        </>
      );
    case "terms":
      return <span className="text-pretty">{describeTerms(p)}</span>;
    case "period":
      return <Period p={p} />;
    case "quantity":
      return formatCount(p.quantity);
    case "used":
      return (
        <>
          {formatCount(p.usedCount)}
          {p.maxUses !== null && (
            <div className="text-xs text-foreground-mid">/ {formatCount(p.maxUses * p.quantity)}</div>
          )}
        </>
      );
    case "given":
      return formatCount(p.givenCount);
    case "value":
      return p.discountKind === "percent" ? valueText(p) : <Money value={p.value} />;
    case "max":
      return p.maxDiscount === null ? none : <Money value={p.maxDiscount} />;
    case "length":
      return formatCount(p.codeLength);
    case "prefix":
      return p.prefix === "" ? none : <span className="block truncate">{p.prefix}</span>;
    case "status":
      return (
        <div className="flex flex-col items-start gap-1">
          <div className="max-w-full" onClick={stop}>
            <StatusMenu p={p} row={row} />
          </div>
          <NearlyUsedUp p={p} />
        </div>
      );
  }
}

export function DesktopTable({
  rows,
  columns: c,
  measure,
  ...row
}: RowProps & {
  rows: readonly Program[];
  columns: Columns<ProgramColumnId>;
  measure: Columns<ProgramColumnId>["measure"];
}) {
  return (
    <div ref={measure}>
      {/* Kẻ nằm ở từng ô (border-separate): kẻ của dòng không đi theo cột ghim khi cuộn. */}
      <Table className="table-fixed border-separate border-spacing-0" style={{ minWidth: c.total }}>
        <TableHeader className="sticky top-0 z-10 bg-muted">
          <TableRow className="bg-inherit hover:bg-inherit">
            {c.shown.map((s, i) => (
              <TableHead
                key={s.id}
                style={{ width: s.width, ...s.style }}
                className={cn(
                  "h-auto border-b py-2 text-small leading-4 font-semibold whitespace-normal text-foreground-mid",
                  i === 0 && "pl-4",
                  align(s.id),
                  s.className,
                )}
              >
                {s.label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((p) => (
            <TableRow
              key={p.id}
              className="cursor-pointer border-0 bg-card transition-none hover:bg-muted has-aria-expanded:bg-muted"
              onClick={(e) => {
                // Bấm trong menu hay hộp nổi cũng bong bóng tới đây qua cây React: chỉ nhận cú bấm nằm trong dòng.
                if (e.target instanceof Element && e.currentTarget.contains(e.target)) row.open(p);
              }}
            >
              {c.shown.map((s, i) => (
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
                  {cell(s.id, p, row)}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export function PhoneRow({ p, ...row }: RowProps & { p: Program }) {
  return (
    <li
      className="flex flex-col gap-2 p-3"
      onClick={(e) => {
        if (e.target instanceof Element && e.currentTarget.contains(e.target)) row.open(p);
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Link to={row.linkTo(p)} className="line-clamp-2 font-semibold text-primary-strong" onClick={stop}>
            {p.name}
          </Link>
          <div className="text-xs break-all text-foreground-mid tabular-nums">{codeText(p)}</div>
        </div>
        <div className="-mt-1.5 shrink-0" onClick={stop}>
          <StatusMenu p={p} row={row} />
        </div>
      </div>
      <div>{describeTerms(p)}</div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-foreground-mid tabular-nums">
        <span>
          {formatDate(p.validFrom)} - {lastDay(p.validTo)}
        </span>
        <span>
          Đã dùng {formatCount(p.usedCount)}
          {p.maxUses !== null && ` / ${formatCount(p.maxUses * p.quantity)}`}
          {p.givenCount > 0 && ` · đã tặng ${formatCount(p.givenCount)}`}
        </span>
      </div>
      <NearlyUsedUp p={p} />
    </li>
  );
}
