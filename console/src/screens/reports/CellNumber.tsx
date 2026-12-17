// Ô số bấm được của một bảng báo cáo bán hàng (Task 240, M6-17; hành vi (a)): nút mở danh sách chi tiết khi ô có đơn
// (n > 0), chữ tĩnh khi 0. Ô đang xem được đánh dấu bằng aria-pressed.
import { sameCell, type Cell } from "./cells";
import { vnd } from "./format";
import { ShadButton, cn } from "../../ui";

export interface CellNumberProps {
  n: number;
  text: string;
  cell: Cell;
  /** Ô đang mở (theo địa chỉ). */
  open: Cell | null;
  onOpen: (c: Cell) => void;
  money?: boolean;
}

export function CellNumber({ n, text, cell, open, onOpen, money = false }: CellNumberProps) {
  if (n <= 0) return money ? <span className="money">{text}</span> : <>{text}</>;
  return (
    <ShadButton
      variant="ghost"
      type="button"
      className={cn(
        "inline-block h-auto min-h-0 shrink gap-0 rounded-none border-0 p-0 [font:inherit] text-left text-inherit whitespace-normal hover:bg-transparent hover:text-inherit aria-expanded:bg-transparent",
        money ? "cell-n money" : "cell-n",
      )}
      aria-pressed={sameCell(cell, open)}
      onClick={() => {
        onOpen(cell);
      }}
    >
      {text}
    </ShadButton>
  );
}

/** Ô tiền chỉ để xem của bảng báo cáo: "1.150.000 ₫", hay "—" khi máy chủ trả null (mẫu số 0). */
export function MoneyCell({ v }: { v: number | null }) {
  return <span className="money">{v === null ? "—" : vnd(v)}</span>;
}
