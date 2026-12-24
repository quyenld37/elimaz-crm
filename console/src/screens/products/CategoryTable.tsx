// Bảng cây danh mục: máy tính là bảng, điện thoại là danh sách thụt vào theo cấp. Thứ tự sửa ngay tại dòng.
import { useState } from "react";
import { Ellipsis, ImageOff, Lock } from "lucide-react";
import { Link } from "react-router";
import type { Category } from "../../api";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "cn";
import { LockedItem, StatusBadge, TEXT_LATER, formatCount, type Columns } from "../../shared/khung";
import type { CategoryColumnId } from "./categoryColumns";
import { MAX_LEVEL, type TreeRow } from "./categoryTree";

export interface CategoryActions {
  canManage: boolean;
  /** Một lệnh ghi đang chạy: khóa mọi thao tác. */
  busy: boolean;
  /** Dòng đang lưu Thứ tự. */
  saving: string;
  onEdit: (c: Category) => void;
  onAddChild: (c: Category) => void;
  onDelete: (c: Category) => void;
  onPosition: (c: Category, position: number) => void;
}

/** Chữ thụt theo cấp. */
const INDENT = ["", "pl-6", "pl-12"];
const indent = (level: number) => INDENT[level - 1] ?? "pl-12";

/** Bấm ra danh sách sản phẩm đã lọc theo danh mục, đủ mọi trạng thái bán. */
function Count({ c }: { c: Category }) {
  const n = formatCount(c.productCount ?? 0);
  return (
    <Button asChild variant="link" className="h-auto p-0 font-semibold text-primary-strong tabular-nums max-md:py-2">
      <Link to={`/san-pham?dm=${c.id}&tt=all`} aria-label={`${n} sản phẩm của ${c.name}, mở danh sách`}>
        {n}
      </Link>
    </Button>
  );
}

function Position({ c, a }: { c: Category; a: CategoryActions }) {
  const [text, setText] = useState(String(c.position));
  const changed = text !== String(c.position);
  const save = () => {
    if (changed && !a.busy) a.onPosition(c, Number(text));
  };
  if (!a.canManage) return <span className="tabular-nums">{c.position}</span>;
  return (
    <div className="flex items-center gap-1.5">
      <Input
        aria-label={`Thứ tự của ${c.name}`}
        inputMode="numeric"
        placeholder="0"
        maxLength={9}
        className="h-8 w-16 text-right tabular-nums max-md:h-11"
        disabled={a.busy}
        value={text}
        onChange={(e) => {
          setText(e.target.value.replace(/\D/gu, ""));
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") save();
        }}
      />
      {changed && (
        <Button size="sm" variant="outline" className="max-md:h-11" disabled={a.busy} onClick={save}>
          {a.saving === c.id && <Spinner />} Lưu
        </Button>
      )}
    </div>
  );
}

function RowMenu({ c, level, a }: { c: Category; level: number; a: CategoryActions }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="max-md:size-11"
          disabled={a.busy}
          aria-label={`Thao tác với ${c.name}`}
        >
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuItem
          onSelect={() => {
            a.onEdit(c);
          }}
        >
          Sửa
        </DropdownMenuItem>
        {level < MAX_LEVEL && (
          <DropdownMenuItem
            onSelect={() => {
              a.onAddChild(c);
            }}
          >
            Thêm danh mục con
          </DropdownMenuItem>
        )}
        <LockedItem text="Up ảnh" />
        <LockedItem text="Up icon" />
        <LockedItem text="Link trên website" />
        <DropdownMenuItem
          variant="destructive"
          onSelect={() => {
            a.onDelete(c);
          }}
        >
          Xóa
        </DropdownMenuItem>
        <LockedItem text="Chuyển sản phẩm sang danh mục khác" />
        <LockedItem text="Gỡ sản phẩm thuộc danh mục" />
        <DropdownMenuLabel className="font-normal">{TEXT_LATER}</DropdownMenuLabel>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const NoPicture = () => <ImageOff aria-label="Đang khóa" className="size-4 text-muted-foreground" />;

const ALIGN: Partial<Record<CategoryColumnId, string>> = { index: "pl-4", count: "text-right" };

export function CategoryTable({
  rows,
  total,
  columns: c,
  measure,
  ...a
}: CategoryActions & {
  rows: readonly TreeRow[];
  /** Tổng số SP của mọi danh mục. */
  total: number;
  columns: Columns<CategoryColumnId>;
  measure: Columns<CategoryColumnId>["measure"];
}) {
  const shown = c.shown.filter((col) => a.canManage || col.id !== "menu");
  const cell = (id: CategoryColumnId, r: TreeRow, i: number) => {
    switch (id) {
      case "index":
        return <span className="text-foreground-mid tabular-nums">{i + 1}</span>;
      case "name":
        return (
          <div className={indent(r.level)}>
            <div className={cn("line-clamp-3 break-words", r.level === 1 && "font-semibold")}>{r.name}</div>
            {c.folded("code") && <div className="text-xs break-all text-foreground-mid">{r.slug}</div>}
          </div>
        );
      case "code":
        return <div className="break-all">{r.slug}</div>;
      case "image":
      case "icon":
        return <NoPicture />;
      case "status":
        return <StatusBadge hue="green">Hoạt động</StatusBadge>;
      case "position":
        return <Position key={`${r.id}:${String(r.version)}`} c={r} a={a} />;
      case "count":
        return <Count c={r} />;
      case "menu":
        return <RowMenu c={r} level={r.level} a={a} />;
    }
  };
  const before = shown.findIndex((col) => col.id === "count");
  return (
    <div ref={measure}>
      <Table className="table-fixed border-separate border-spacing-0" style={{ minWidth: c.total }}>
        <TableHeader className="sticky top-0 z-10 bg-muted">
          <TableRow className="bg-inherit hover:bg-inherit">
            {shown.map((col) => (
              <TableHead
                key={col.id}
                style={{ ...col.style, width: col.width }}
                className={cn("border-b text-small font-semibold text-foreground-mid", ALIGN[col.id], col.className)}
              >
                {col.id === "menu" ? (
                  <span className="sr-only">{col.label}</span>
                ) : col.id === "image" || col.id === "icon" ? (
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
          {rows.map((r, i) => (
            <TableRow key={r.id} className="border-0 bg-card">
              {shown.map((col) => (
                <TableCell
                  key={col.id}
                  style={col.style}
                  className={cn("border-b py-2 align-middle whitespace-normal", ALIGN[col.id], col.className)}
                >
                  {cell(col.id, r, i)}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell colSpan={before} className="pl-4 font-semibold">
              Tổng số SP
            </TableCell>
            <TableCell className="text-right font-semibold tabular-nums">{formatCount(total)}</TableCell>
            {shown.length > before + 1 && <TableCell colSpan={shown.length - before - 1} />}
          </TableRow>
        </TableFooter>
      </Table>
    </div>
  );
}

export function CategoryCards({ rows, total, ...a }: CategoryActions & { rows: readonly TreeRow[]; total: number }) {
  return (
    <>
      <ul className="divide-y">
        {rows.map((r) => (
          <li key={r.id} className="p-3">
            <div className={indent(r.level)}>
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <div className={cn("line-clamp-3 break-words", r.level === 1 && "font-semibold")}>{r.name}</div>
                  <div className="text-xs break-all text-foreground-mid">{r.slug}</div>
                </div>
                {a.canManage && <RowMenu c={r} level={r.level} a={a} />}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <span className="text-xs text-foreground-mid">
                  Số SP <Count c={r} />
                </span>
                <span className="flex items-center gap-2 text-xs text-foreground-mid">
                  Thứ tự <Position key={`${r.id}:${String(r.version)}`} c={r} a={a} />
                </span>
              </div>
            </div>
          </li>
        ))}
      </ul>
      <p className="flex justify-between border-t bg-muted px-3 py-3 font-semibold">
        Tổng số SP <span className="tabular-nums">{formatCount(total)}</span>
      </p>
    </>
  );
}
