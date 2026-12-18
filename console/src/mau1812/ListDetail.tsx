// Khung "Danh sách – chi tiết trong một trang" (Task 715, luật chủ shop 18/12 trong
// docs/yeu-cau/2026-12-18-lam-lai-giao-dien.md): bảng rộng → bấm một dòng thì bảng thu thành cột trái, chi tiết mở bên
// phải; đổi dòng ở cột trái hoặc ↑ ↓; × hoặc Esc về bảng rộng. Điện thoại: chi tiết phủ kín màn, có ← và ‹ ›.
// Màn mẫu dùng khung này cho Đơn hàng, Sản phẩm, Khách hàng; khi làm thật đây là bản gốc của khung dùng chung.
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import { ArrowLeft, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, X } from "lucide-react";
import { Slot } from "radix-ui";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { cn } from "cn";

export interface ListDetailProps<T> {
  rows: readonly T[];
  rowId: (r: T) => string;
  /** Dòng đang mở (null: bảng rộng). */
  openId: string | null;
  onOpen: (id: string | null) => void;
  /** Tên một dòng, cho nhãn "Đơn 3 / 16". */
  noun: string;
  /** Bảng rộng: tiêu đề, tab, lọc, thanh hàng loạt, bảng (và thẻ trên điện thoại). */
  wide: ReactNode;
  /** Đầu cột trái khi đang mở: tiêu đề, ô tìm, tóm tắt bộ lọc đang dùng. */
  compactHead: ReactNode;
  compactRow: (r: T, active: boolean) => ReactNode;
  detail: (r: T) => ReactNode;
}

/** Mở một dòng từ bảng rộng (bảng và thẻ điện thoại lấy hàm này qua context, không phải truyền qua nhiều tầng). */
export const OpenRow = createContext<((id: string) => void) | null>(null);

/** Dòng đang mở, ghi vào địa chỉ trang (?mo=<id>) để F5 hay gửi link mở đúng chỗ. */
export function useOpenRow(fallback: string | null) {
  // ?mo=<id> mở đúng dòng đó; ?mo để trống thì dùng fallback (dòng đầu, cho ảnh chụp).
  const [id, setId] = useState(() => {
    const v = new URLSearchParams(window.location.search).get("mo");
    return v !== null && v !== "" ? v : fallback;
  });
  const set = (v: string | null) => {
    setId(v);
    const q = new URLSearchParams(window.location.search);
    if (v === null) q.delete("mo");
    else q.set("mo", v);
    window.history.replaceState(null, "", `?${q.toString()}`);
  };
  return [id, set] as const;
}

/** Bọc một dòng (hay thẻ) của bảng rộng: bấm vào thì mở dòng đó; bấm ô chọn, nút, link bên trong thì không. */
export function RowOpen({ id, children }: { id: string; children: ReactElement }) {
  const open = useContext(OpenRow);
  if (open === null) return children;
  return (
    <Slot.Root
      data-row={id}
      className="cursor-pointer"
      onClick={(e: MouseEvent) => {
        if (!insideControl(e.target)) open(id);
      }}
    >
      {children}
    </Slot.Root>
  );
}

function insideControl(t: EventTarget): boolean {
  return t instanceof Element && t.closest("button, a, input, [role=checkbox]") !== null;
}

function typing(t: EventTarget | null): boolean {
  return t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));
}

export function ListDetail<T>({
  rows,
  rowId,
  openId,
  onOpen,
  noun,
  wide,
  compactHead,
  compactRow,
  detail,
}: ListDetailProps<T>) {
  const idx = openId === null ? -1 : rows.findIndex((r) => rowId(r) === openId);
  const cur = idx >= 0 ? rows[idx] : undefined;
  const go = (d: number) => {
    const next = rows[Math.min(rows.length - 1, Math.max(0, idx + d))];
    if (next !== undefined) onOpen(rowId(next));
  };

  useEffect(() => {
    if (cur === undefined) return;
    const onKey = (e: KeyboardEvent) => {
      // Phím mà ô chọn, hộp thoại (Radix) đã dùng, hoặc đang gõ trong ô: để yên, không đổi hay đóng dòng.
      if (e.defaultPrevented || typing(e.target)) return;
      if (e.key === "Escape") onOpen(null);
      else if (e.key === "ArrowDown") go(1);
      else if (e.key === "ArrowUp") go(-1);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  });

  if (cur === undefined)
    return (
      <OpenRow.Provider value={onOpen}>
        {/* Máy tính: vừa khít khung màn (chủ shop 18/12, Task 716): đầu màn, tab, lọc đứng yên; chỉ bảng cuộn. */}
        <div className="flex flex-col gap-3 p-3 md:h-[calc(100svh-3.5rem)] md:min-h-0 md:p-5 md:*:shrink-0">{wide}</div>
      </OpenRow.Provider>
    );

  const pos = `${noun} ${String(idx + 1)} / ${String(rows.length)}`;
  return (
    <div className="flex md:h-[calc(100svh-3.5rem)]">
      <section className="hidden w-80 shrink-0 flex-col border-r bg-background duration-200 animate-in fade-in md:flex">
        {compactHead}
        <div className="flex-1 overflow-y-auto">
          {rows.map((r) => {
            const id = rowId(r);
            const on = id === openId;
            return (
              <div
                key={id}
                aria-current={on ? "true" : undefined}
                data-row={id}
                onClick={(e) => {
                  if (!insideControl(e.target)) onOpen(id);
                }}
                className={cn(
                  "cursor-pointer border-b",
                  on ? "bg-primary-soft shadow-[inset_3px_0_0_var(--primary)]" : "hover:bg-muted/60",
                )}
              >
                {compactRow(r, on)}
              </div>
            );
          })}
        </div>
        <div className="flex items-center gap-1.5 border-t px-3 py-2 text-xs text-muted-foreground">
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd> đổi dòng · <Kbd>Esc</Kbd> về bảng
        </div>
      </section>
      <section
        key={openId}
        className="min-w-0 flex-1 duration-200 animate-in fade-in slide-in-from-right-2 md:overflow-y-auto"
      >
        <div className="sticky top-0 z-20 flex h-10 max-md:top-12 items-center gap-1 border-b bg-background/95 px-2 backdrop-blur md:px-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              onOpen(null);
            }}
            aria-label="Về bảng"
          >
            <ArrowLeft className="md:hidden" />
            <X className="max-md:hidden" />
            <span className="max-md:hidden">Đóng</span>
          </Button>
          <span className="ml-auto text-xs text-muted-foreground tabular-nums">{pos}</span>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Dòng trước"
            disabled={idx === 0}
            onClick={() => {
              go(-1);
            }}
          >
            <ChevronUp className="max-md:hidden" />
            <ChevronLeft className="md:hidden" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Dòng sau"
            disabled={idx === rows.length - 1}
            onClick={() => {
              go(1);
            }}
          >
            <ChevronDown className="max-md:hidden" />
            <ChevronRight className="md:hidden" />
          </Button>
        </div>
        {detail(cur)}
      </section>
    </div>
  );
}
