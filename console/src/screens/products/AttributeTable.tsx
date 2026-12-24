// Bảng thuộc tính: máy tính là bảng, điện thoại là danh sách. Bấm tên hay số giá trị mở popup giá trị.
import { Ellipsis, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "cn";
import { LockedItem, TEXT_LATER, formatCount, type Columns } from "../../shared/khung";
import { LOCKED_COLUMNS, type AttributeColumnId } from "./attributeColumns";
import { isProtected, shortId } from "./attributeRules";
import type { AttributeRow } from "./pendingApi";

export interface AttributeActions {
  canManage: boolean;
  onOpen: (a: AttributeRow) => void;
  onEdit: (a: AttributeRow) => void;
  onDelete: (a: AttributeRow) => void;
}

const RIGHT: Partial<Record<AttributeColumnId, string>> = { values: "text-right", position: "text-right" };

function Name({ a, act }: { a: AttributeRow; act: AttributeActions }) {
  return (
    <Button
      variant="link"
      className="h-auto max-w-full justify-start p-0 text-left font-semibold whitespace-normal text-primary-strong max-md:py-1.5"
      onClick={() => {
        act.onOpen(a);
      }}
    >
      <span className="line-clamp-2 break-words">{a.name}</span>
    </Button>
  );
}

function RowMenu({ a, act }: { a: AttributeRow; act: AttributeActions }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" className="max-md:size-11" aria-label={`Thao tác với ${a.name}`}>
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuItem
          onSelect={() => {
            act.onEdit(a);
          }}
        >
          Sửa
        </DropdownMenuItem>
        {!isProtected(a.code) && (
          <DropdownMenuItem
            variant="destructive"
            onSelect={() => {
              act.onDelete(a);
            }}
          >
            Xóa
          </DropdownMenuItem>
        )}
        <LockedItem text="Nhập excel" />
        <DropdownMenuLabel className="font-normal">{TEXT_LATER}</DropdownMenuLabel>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AttributeTable({
  rows,
  columns: c,
  measure,
  ...act
}: AttributeActions & {
  rows: readonly AttributeRow[];
  columns: Columns<AttributeColumnId>;
  measure: Columns<AttributeColumnId>["measure"];
}) {
  const shown = c.shown.filter((col) => act.canManage || col.id !== "menu");
  const withCode = shown.some((col) => col.id === "code");
  const cell = (id: AttributeColumnId, a: AttributeRow) => {
    switch (id) {
      case "id":
        return <span className="text-foreground-mid tabular-nums">{shortId(a.id)}</span>;
      case "name":
        return (
          <div>
            <Name a={a} act={act} />
            {!withCode && <div className="text-xs break-all text-foreground-mid">{a.code}</div>}
          </div>
        );
      case "values":
        return (
          <Button
            variant="link"
            className="h-auto p-0 font-semibold text-primary-strong tabular-nums"
            aria-label={`${formatCount(a.values.length)} giá trị của ${a.name}, mở danh sách`}
            onClick={() => {
              act.onOpen(a);
            }}
          >
            {formatCount(a.values.length)}
          </Button>
        );
      case "code":
        return <span className="break-all">{a.code}</span>;
      case "position":
        return <span className="tabular-nums">{a.position}</span>;
      case "menu":
        return <RowMenu a={a} act={act} />;
      case "required":
      case "search":
      case "author":
        return <span className="text-muted-foreground">—</span>;
    }
  };
  return (
    <div ref={measure}>
      <Table className="table-fixed border-separate border-spacing-0" style={{ minWidth: c.total }}>
        <TableHeader className="sticky top-0 z-10 bg-muted">
          <TableRow className="bg-inherit hover:bg-inherit">
            {shown.map((col) => (
              <TableHead
                key={col.id}
                style={{ ...col.style, width: col.width }}
                className={cn("border-b text-small font-semibold text-foreground-mid", RIGHT[col.id], col.className)}
              >
                {col.id === "menu" ? (
                  <span className="sr-only">{col.label}</span>
                ) : LOCKED_COLUMNS.includes(col.id) ? (
                  <span className="inline-flex items-center gap-1">
                    {col.label} <Lock aria-label="Đang khóa" className="size-3.5" />
                  </span>
                ) : (
                  col.label
                )}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((a) => (
            <TableRow key={a.id} className="border-0 bg-card">
              {shown.map((col) => (
                <TableCell
                  key={col.id}
                  style={col.style}
                  className={cn("border-b py-2 align-middle whitespace-normal", RIGHT[col.id], col.className)}
                >
                  {cell(col.id, a)}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export function AttributeCards({ rows, ...act }: AttributeActions & { rows: readonly AttributeRow[] }) {
  return (
    <ul className="divide-y">
      {rows.map((a) => (
        <li key={a.id} className="flex items-start gap-2 p-3">
          <div className="min-w-0 flex-1">
            <Name a={a} act={act} />
            <div className="text-xs break-all text-foreground-mid">{a.code}</div>
            <div className="text-xs text-foreground-mid tabular-nums">
              {formatCount(a.values.length)} giá trị · Thứ tự {a.position} · ID {shortId(a.id)}
            </div>
          </div>
          {act.canManage && <RowMenu a={a} act={act} />}
        </li>
      ))}
    </ul>
  );
}
