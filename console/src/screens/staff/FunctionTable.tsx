// Bảng dòng 3 cấp (module → nhóm chức năng → chức năng) của hai tab phân quyền: hàng tiêu đề và cột Chức năng đứng yên,
// mỗi module một cụm content-visibility để trình duyệt chỉ vẽ cụm đang thấy. Cột còn lại do nơi gọi vẽ.
import type { ReactNode } from "react";
import { Lock } from "lucide-react";
import { cn } from "cn";
import type { PermissionMatrixRow as FnRow } from "../../api";

export function FunctionTable({
  label,
  template,
  minWidth,
  phone,
  columns,
  columnsHidden = false,
  clusters,
  renderRow,
}: {
  label: string;
  /** grid-template-columns của mọi hàng. */
  template: string;
  /** Máy tính: bề rộng tối thiểu trước khi cuộn ngang. */
  minWidth?: string | undefined;
  phone: boolean;
  /** Các ô tiêu đề sau cột Chức năng. */
  columns: ReactNode;
  /** Điện thoại: tên cột đã ghi ở chỗ khác, chỉ để trình đọc màn hình. */
  columnsHidden?: boolean;
  clusters: readonly (readonly FnRow[])[];
  renderRow: (row: FnRow) => ReactNode;
}) {
  return (
    <div className={cn("min-h-0 flex-1", !phone && "overflow-auto border-t")}>
      <div role="table" aria-label={label} style={phone ? undefined : { minWidth }}>
        <div role="rowgroup" className={columnsHidden ? "sr-only" : "sticky top-0 z-20"}>
          <div role="row" className="grid border-b bg-muted" style={{ gridTemplateColumns: template }}>
            <div
              role="columnheader"
              className="sticky left-0 flex items-end border-r bg-muted px-3 py-2 text-small font-semibold text-foreground-mid"
            >
              Chức năng
            </div>
            {columns}
          </div>
        </div>
        {clusters.map((rows) => (
          <div
            key={rows[0]?.id}
            role="rowgroup"
            className="[content-visibility:auto]"
            style={{ containIntrinsicSize: `auto ${String(rows.length * (phone ? 45 : 37))}px` }}
          >
            {rows.map(renderRow)}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Một ô tiêu đề cột. `stack`: điện thoại xếp dọc tên và nút; "always": xếp dọc ở mọi bề rộng. */
export function ColumnTitle({ stack, children }: { stack?: "phone" | "always"; children: ReactNode }) {
  return (
    <div
      role="columnheader"
      className={cn(
        "flex min-w-0 items-end justify-center gap-1 px-1 py-2 text-center text-small font-semibold break-words text-foreground-mid",
        stack === "phone" && "items-center max-md:flex-col max-md:justify-end",
        stack === "always" && "flex-col items-center gap-0 pt-0",
      )}
    >
      {children}
    </div>
  );
}

const INDENT: Readonly<Record<number, string>> = { 1: "pl-3", 2: "pl-6", 3: "pl-10" };

/** Một dòng: ô tên chức năng (thụt theo cấp, dòng khóa mờ có ổ khóa), rồi các ô của nơi gọi. */
export function FunctionRow({ row, template, children }: { row: FnRow; template: string; children: ReactNode }) {
  const locked = row.state !== "ready";
  return (
    <div role="row" className="group grid min-h-9 border-b" style={{ gridTemplateColumns: template }}>
      <div
        role="rowheader"
        className={cn(
          "sticky left-0 z-10 flex min-w-0 items-center gap-1.5 border-r py-2 pr-2 break-words",
          INDENT[row.level],
          row.level === 1 ? "bg-muted font-semibold" : "bg-card group-hover:bg-muted",
          row.level === 2 && "font-semibold",
          locked && "text-muted-foreground",
        )}
      >
        <span className="min-w-0">{row.name}</span>
        {locked && row.level === 3 && <Lock aria-label="Đang khóa, sẽ làm sau" className="size-3.5 shrink-0" />}
      </div>
      {children}
    </div>
  );
}
