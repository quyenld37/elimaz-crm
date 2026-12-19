// Form thêm/sửa trong khung phải (bước 2 lô 2, docs/yeu-cau/2026-12-18-lam-lai-giao-dien.md; giữ cách hoạt động của bộ
// cũ, chủ shop 18/12): thanh Lưu dính đầu khung (tên, trạng thái, Hủy thay đổi, Lưu; Ctrl/⌘ S lưu), bấm Lưu còn lỗi thì
// khối "Chưa lưu được: N lỗi cần sửa" liệt kê từng lỗi, bấm một lỗi nhảy tới ô đó. Kiểu theo màn mẫu Sản phẩm (mau1812).
// Khi nào không dùng: form tối đa 5 ô (dùng FormDialog), câu hỏi xác nhận (ConfirmPopover, ConfirmDialog).
import { AlertTriangle } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "cn";
import { OneLine } from "./cells";

export interface FormBarProps {
  title: string;
  /** Dòng phụ khi không có thay đổi (vd. "Sửa lần cuối 14:02 bởi Hồ Thị Lan"). */
  note?: string;
  dirty: boolean;
  saving?: boolean;
  /** Số lỗi còn lại sau lần bấm Lưu bị chặn (0: không có). */
  errorCount?: number;
  onSave: () => void;
  /** Bỏ thay đổi, về bản đã lưu. Không có thì không hiện nút. */
  onReset?: () => void;
  /** Nút phụ trước Lưu (vd. "Xem trước giá"). */
  extra?: ReactNode;
  className?: string;
}

/** Thanh Lưu dính đầu khung phải của form dài. Ctrl/⌘ S: luôn chặn hộp "Lưu trang", chỉ lưu khi có thay đổi. */
export function FormBar({
  title,
  note,
  dirty,
  saving = false,
  errorCount = 0,
  onSave,
  onReset,
  extra,
  className,
}: FormBarProps) {
  const canSave = dirty && !saving;
  // Bản mới nhất của onSave và "lưu được không" cho phím tắt (gán sau mỗi lần vẽ, không gán trong lúc vẽ).
  const save = useRef(onSave);
  const can = useRef(canSave);
  useEffect(() => {
    save.current = onSave;
    can.current = canSave;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "s" || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      e.preventDefault();
      if (can.current) save.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, []);
  const sub =
    errorCount > 0
      ? `Chưa lưu: ${String(errorCount)} lỗi cần sửa`
      : saving
        ? "Đang lưu…"
        : dirty
          ? "Có thay đổi chưa lưu"
          : (note ?? "Đã lưu");
  return (
    <div
      data-slot="form-bar"
      className={cn("sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 border-b bg-background px-4", className)}
    >
      <div className="min-w-0 flex-1">
        <OneLine text={title} className="font-semibold" />
        <OneLine text={sub} className={cn("text-xs", errorCount > 0 ? "text-destructive" : "text-muted-foreground")} />
      </div>
      {onReset !== undefined && dirty && (
        <Button variant="outline" className="h-ctl max-md:hidden" disabled={saving} onClick={onReset}>
          Hủy thay đổi
        </Button>
      )}
      {extra}
      <Button className="h-ctl" disabled={!canSave} onClick={onSave} aria-keyshortcuts="Control+S Meta+S">
        {saving && <Spinner />}
        {saving ? "Đang lưu" : "Lưu"}
      </Button>
    </div>
  );
}

export interface FormError {
  /** id của ô lỗi (bấm lỗi thì focus ô đó). Không có: lỗi chung, không nhảy. */
  field?: string;
  /** Tên ô như nhãn trên màn (vd. "Tên sản phẩm"). */
  label?: string;
  text: string;
}

/** Khối lỗi đầu form sau lần bấm Lưu bị chặn: tóm tắt số lỗi, từng lỗi bấm được để tới ô. */
export function ErrorSummary({ errors, className }: { errors: readonly FormError[]; className?: string }) {
  if (errors.length === 0) return null;
  return (
    <Alert variant="destructive" className={className} role="alert">
      <AlertTriangle />
      <AlertTitle>Chưa lưu được: {errors.length} lỗi cần sửa</AlertTitle>
      <AlertDescription>
        <ul className="list-disc pl-4">
          {errors.map((e, i) => (
            <li key={`${e.field ?? ""}-${String(i)}`} className="break-words">
              {e.field !== undefined && e.label !== undefined ? (
                <button
                  type="button"
                  className="cursor-pointer underline"
                  onClick={() => document.getElementById(e.field ?? "")?.focus()}
                >
                  {e.label}
                </button>
              ) : (
                e.label
              )}
              {e.label !== undefined && " "}
              {e.text}
            </li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  );
}
