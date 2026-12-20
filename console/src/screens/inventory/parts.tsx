// Mảnh chung của các màn Kho chọn kho để làm việc (Kiểm kho, Kiểm kho mở sổ; Task 729 làm lại trên khung): trạng thái
// tải, lỗi, chưa có kho; ô chọn kho; số lượng có nút bớt/thêm; thanh nút dính đáy của phiên đếm.
import { Minus, Plus } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { Warehouse } from "../../api";
import { ApiError } from "../../app/errors";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EmptyBlock, ErrorBlock, LoadingLines } from "../../shared/khung";
import { parseCount } from "./stocktakeRules";

/** Tải, lỗi, chưa có kho: null khi đã có kho để làm việc. */
export function WarehouseGate(p: {
  loading: boolean;
  error: Error | null;
  hasWarehouse: boolean;
  onRetry: () => void;
  emptyTitle: string;
  emptyText: string;
}) {
  if (p.error !== null)
    return (
      <ErrorBlock
        what="danh sách kho"
        {...(p.error instanceof ApiError ? { requestId: p.error.requestId } : {})}
        onRetry={p.onRetry}
      />
    );
  if (p.loading) return <LoadingLines rows={4} />;
  if (!p.hasWarehouse) return <EmptyBlock title={p.emptyTitle} text={p.emptyText} />;
  return null;
}

/** Ô "Kho" của màn bắt đầu phiên đếm: mỗi kho một lựa chọn. */
export function WarehouseField(p: { warehouses: readonly Warehouse[]; value: string; onChange: (id: string) => void }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor="kho-chon">Kho</Label>
      <Select value={p.value} onValueChange={p.onChange}>
        <SelectTrigger id="kho-chon" className="w-full sm:w-72">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {p.warehouses.map((w) => (
            <SelectItem key={w.id} value={w.id}>
              {w.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/** Số đếm có nút Bớt 1 / Thêm 1; gõ số không hợp lệ thì giữ chữ đang gõ, không đổi số. */
export function CountStepper(p: {
  label: string;
  value: number;
  onSet: (n: number) => void;
  onAdd: (d: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <span className="flex shrink-0 items-center gap-1">
      <Button
        variant="outline"
        size="icon-sm"
        aria-label="Bớt 1"
        onClick={() => {
          p.onAdd(-1);
        }}
      >
        <Minus />
      </Button>
      <Input
        className="h-8 w-20 text-right tabular-nums"
        inputMode="numeric"
        placeholder="0"
        aria-label={p.label}
        value={draft ?? String(p.value)}
        onChange={(e) => {
          setDraft(e.target.value);
          const n = parseCount(e.target.value);
          if (n !== null) p.onSet(n);
        }}
        onBlur={() => {
          setDraft(null);
        }}
      />
      <Button
        variant="outline"
        size="icon-sm"
        aria-label="Thêm 1"
        onClick={() => {
          p.onAdd(1);
        }}
      >
        <Plus />
      </Button>
    </span>
  );
}

/** Thanh nút dính đáy của phiên: câu ghi chú bên trái, nút bên phải. */
export function ActionBar({ note, children }: { note?: string; children: ReactNode }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-20 border-t bg-background/95 p-3 backdrop-blur md:left-16">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {note !== undefined && <span className="mr-auto min-w-0 text-sm text-muted-foreground">{note}</span>}
        {children}
      </div>
    </div>
  );
}
