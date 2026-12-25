// Ô đầu cột của bảng dùng useColumns: bề rộng, ghim và chữ như nhau ở mọi bảng.
import type { ReactNode } from "react";
import { TableHead } from "@/components/ui/table";
import { cn } from "cn";
import type { ShownColumn } from "./useColumns";

export function ColumnHead({
  col,
  align,
  children,
}: {
  col: ShownColumn<string>;
  /** Căn chữ, lề riêng của cột. */
  align?: string | undefined;
  children: ReactNode;
}) {
  return (
    <TableHead
      style={{ ...col.style, width: col.width }}
      className={cn("border-b text-small font-semibold text-foreground-mid", align, col.className)}
    >
      {children}
    </TableHead>
  );
}
