// Khung "Danh sách – chi tiết trong một trang" dùng chung (Task 716; luật chủ shop 18/12 trong
// docs/yeu-cau/2026-12-18-lam-lai-giao-dien.md, gốc là console/src/mau1812/ListDetail.tsx của Task 715):
// 1. Vào màn: bảng rộng. 2. Bấm một dòng: bảng thu thành cột trái (bộ lọc, dòng đang chọn giữ nguyên), chi tiết mở phải.
// 3. Đổi dòng ở cột trái hoặc ↑ ↓; × hoặc Esc về bảng rộng; còn thay đổi chưa lưu thì hỏi Lưu · Bỏ · Ở lại.
// 5. Thêm mới mở ở khung phải (?mo=moi). Địa chỉ trang ghi dòng đang mở (?mo=<id>) cạnh bộ lọc của màn: F5, gửi link mở
//    đúng chỗ. 6. Điện thoại: chi tiết phủ kín màn, có ← và ‹ ›, bảng và bộ lọc nằm nguyên bên dưới.
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import { ArrowLeft, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Maximize2, Minimize2, X } from "lucide-react";
import { Slot } from "radix-ui";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { cn } from "cn";
import { Saving } from "./states";

/** Giá trị ?mo= khi mở form thêm mới ở khung phải. */
export const NEW_ID = "moi";
const PARAM = "mo";
const PUSHED = "khungMoDong";

/** Dòng đang mở theo địa chỉ trang. Mở từ bảng rộng thêm một bước lịch sử (nút Back về bảng); đổi dòng thay bước đó. */
export function useOpenParam() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const id = params.get(PARAM);
  const openId = id === null || id === "" ? null : id;
  const pushed = typeof location.state === "object" && location.state !== null && PUSHED in location.state;
  const set = (next: string | null) => {
    const q = new URLSearchParams(location.search);
    if (next === null) {
      if (pushed) {
        void navigate(-1);
        return;
      }
      q.delete(PARAM);
      void navigate({ search: q.toString() }, { replace: true });
      return;
    }
    q.set(PARAM, next);
    if (openId === null) void navigate({ search: q.toString() }, { state: { [PUSHED]: true } });
    else void navigate({ search: q.toString() }, { replace: true, state: pushed ? { [PUSHED]: true } : null });
  };
  return [openId, set] as const;
}

// Điện thoại và máy tính bảng dọc (dưới 1024px): bảng thành thẻ, chi tiết phủ kín màn (chủ shop 18/12: màn nhỏ không vỡ).
const PHONE = "(max-width: 1023px)";

function subscribePhone(cb: () => void) {
  if (typeof window.matchMedia !== "function") return () => undefined;
  const m = window.matchMedia(PHONE);
  m.addEventListener("change", cb);
  return () => {
    m.removeEventListener("change", cb);
  };
}

/** Màn hẹp hơn 1024px (điện thoại, máy tính bảng dọc). Không có matchMedia (test jsdom) thì coi là máy tính. */
export function useIsNarrow(): boolean {
  return useSyncExternalStore(
    subscribePhone,
    () => typeof window.matchMedia === "function" && window.matchMedia(PHONE).matches,
    () => false,
  );
}

/** Mở một dòng từ bảng rộng: DataTable và thẻ điện thoại lấy hàm này qua context. */
export const OpenRow = createContext<((id: string) => void) | null>(null);
/** Dòng đang mở (để bảng, thẻ tô dòng đó). */
export const ActiveRow = createContext<string | null>(null);

function insideControl(t: EventTarget): boolean {
  return t instanceof Element && t.closest("button, a, input, label, [role=checkbox], [role=menuitem]") !== null;
}

function typing(t: EventTarget | null): boolean {
  return t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));
}

function modalOpen(): boolean {
  return document.querySelector("[role=dialog][data-state=open], [role=alertdialog][data-state=open]") !== null;
}

/** Bọc một dòng (hay thẻ) của bảng rộng: bấm vào thì mở dòng đó; bấm ô chọn, nút, link bên trong thì không. */
export function RowOpen({ id, children }: { id: string; children: ReactElement }) {
  const open = useContext(OpenRow);
  const active = useContext(ActiveRow);
  if (open === null) return children;
  return (
    <Slot.Root
      data-row={id}
      aria-current={active === id ? "true" : undefined}
      className="cursor-pointer"
      onClick={(e: MouseEvent) => {
        if (!insideControl(e.target)) open(id);
      }}
    >
      {children}
    </Slot.Root>
  );
}

export interface ListDetailProps<T> {
  rows: readonly T[];
  rowId: (r: T) => string;
  /** Dòng đang mở (null: bảng rộng; NEW_ID: form thêm mới). Thường lấy từ useOpenParam(). */
  openId: string | null;
  onOpen: (id: string | null) => void;
  /** Tên một dòng cho nhãn vị trí "Đơn 3 / 50". */
  noun: string;
  /** Bảng rộng: tiêu đề, tab, lọc, thanh hàng loạt, bảng (thẻ trên điện thoại), thanh phân trang. */
  wide: ReactNode;
  /** Đầu cột trái khi đang mở: tiêu đề, ô tìm, tóm tắt bộ lọc, thanh hàng loạt. */
  compactHead: ReactNode;
  compactRow: (r: T, active: boolean) => ReactNode;
  /** Chân cột trái (thường là thanh phân trang gọn). */
  compactFoot?: ReactNode;
  /** Chi tiết theo id; `row` là dòng trên trang đang xem (không có khi mở bằng link tới dòng ở trang khác). */
  detail: (id: string, row: T | undefined) => ReactNode;
  /** Form thêm mới (?mo=moi). Không có thì màn không cho thêm ở khung phải. */
  create?: ReactNode;
  /** Chi tiết hay form đang có thay đổi chưa lưu: đổi dòng, đóng thì hỏi Lưu · Bỏ · Ở lại. */
  dirty?: boolean;
  /** Lưu khi người dùng chọn "Lưu" ở câu hỏi; trả false khi lưu lỗi (ở lại dòng này). */
  onSave?: () => Promise<boolean>;
  /** Chi tiết rộng (form nhiều cột): có nút phóng to ẩn cột trái. */
  expandable?: boolean;
}

export function ListDetail<T>(p: ListDetailProps<T>) {
  const { rows, rowId, openId, onOpen, noun, dirty = false, onSave } = p;
  const phone = useIsNarrow();
  const [pending, setPending] = useState<{ to: string | null } | null>(null);
  const [saving, setSaving] = useState(false);
  const [wideDetail, setWideDetail] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  const idx = openId === null ? -1 : rows.findIndex((r) => rowId(r) === openId);
  const request = (to: string | null) => {
    if (to === openId) return;
    if (dirty) setPending({ to });
    else onOpen(to);
  };
  const go = (d: number) => {
    if (idx < 0) return;
    const next = rows[Math.min(rows.length - 1, Math.max(0, idx + d))];
    if (next !== undefined) request(rowId(next));
  };

  useEffect(() => {
    if (openId === null) return;
    const onKey = (e: KeyboardEvent) => {
      // Phím ô chọn, hộp thoại đã dùng, hoặc đang gõ trong ô: để yên.
      if (e.defaultPrevented || typing(e.target) || modalOpen()) return;
      if (e.key === "Escape") request(null);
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

  // Dòng đang mở luôn nằm trong tầm nhìn của cột trái (đổi bằng ↑ ↓ có thể ra ngoài).
  useEffect(() => {
    if (openId === null) return;
    const el = listRef.current?.querySelector(`[data-row="${CSS.escape(openId)}"]`);
    if (el instanceof HTMLElement && typeof el.scrollIntoView === "function") el.scrollIntoView({ block: "nearest" });
  }, [openId]);

  const ask = (
    <UnsavedDialog
      open={pending !== null}
      saving={saving}
      canSave={onSave !== undefined}
      onStay={() => {
        setPending(null);
      }}
      onDiscard={() => {
        const to = pending?.to ?? null;
        setPending(null);
        onOpen(to);
      }}
      onSave={async () => {
        if (onSave === undefined) return;
        setSaving(true);
        const ok = await onSave().catch(() => false);
        setSaving(false);
        const to = pending?.to ?? null;
        setPending(null);
        if (ok) onOpen(to);
      }}
    />
  );

  if (openId === null || (openId === NEW_ID && p.create === undefined)) {
    return (
      <OpenRow.Provider value={request}>
        <ActiveRow.Provider value={null}>
          {/* Máy tính: vừa khít khung màn: đầu màn, tab, lọc đứng yên; chỉ bảng (DataTable) cuộn. */}
          <div className="flex min-w-0 flex-col gap-3 p-3 md:p-5 lg:h-full lg:min-h-0 lg:*:shrink-0">{p.wide}</div>
        </ActiveRow.Provider>
      </OpenRow.Provider>
    );
  }

  const isNew = openId === NEW_ID;
  const cur = idx >= 0 ? rows[idx] : undefined;
  const pos = isNew ? `${noun} mới` : idx >= 0 ? `${noun} ${String(idx + 1)} / ${String(rows.length)}` : noun;
  const body = isNew ? p.create : p.detail(openId, cur);

  const head = (
    <div className="sticky top-0 z-20 flex h-10 shrink-0 items-center gap-1 border-b bg-background/95 px-2 backdrop-blur md:px-3">
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          request(null);
        }}
        aria-label={phone ? "Về danh sách" : "Đóng"}
      >
        {phone ? <ArrowLeft /> : <X />}
        {!phone && "Đóng"}
      </Button>
      {p.expandable === true && !phone && (
        <Button
          variant="ghost"
          size="sm"
          aria-pressed={wideDetail}
          onClick={() => {
            setWideDetail((v) => !v);
          }}
        >
          {wideDetail ? <Minimize2 /> : <Maximize2 />}
          {wideDetail ? "Thu nhỏ" : "Phóng to"}
        </Button>
      )}
      {saving && <Saving />}
      <span className="ml-auto text-xs whitespace-nowrap text-muted-foreground tabular-nums">{pos}</span>
      {!isNew && idx >= 0 && (
        <>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Dòng trước"
            disabled={idx === 0}
            onClick={() => {
              go(-1);
            }}
          >
            {phone ? <ChevronLeft /> : <ChevronUp />}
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
            {phone ? <ChevronRight /> : <ChevronDown />}
          </Button>
        </>
      )}
    </div>
  );

  if (phone) {
    // Bảng rộng nằm nguyên bên dưới (bộ lọc, vị trí cuộn giữ nguyên); chi tiết phủ kín màn (máy tính bảng dọc: phủ
    // vùng nội dung, chừa thanh trái và thanh trên).
    return (
      <OpenRow.Provider value={request}>
        <ActiveRow.Provider value={openId}>
          <div className="flex min-w-0 flex-col gap-3 p-3" aria-hidden="true" inert>
            {p.wide}
          </div>
          <section
            key={openId}
            aria-label={pos}
            className="fixed inset-0 z-40 flex flex-col overflow-y-auto bg-page duration-150 animate-in fade-in md:top-14 md:left-14"
          >
            {head}
            <div className="min-w-0 flex-1">{body}</div>
          </section>
          {ask}
        </ActiveRow.Provider>
      </OpenRow.Provider>
    );
  }

  return (
    <div className="flex h-full min-h-0">
      {!wideDetail && (
        <section className="flex w-80 shrink-0 flex-col border-r bg-background duration-200 animate-in fade-in">
          {p.compactHead}
          <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto">
            {rows.map((r) => {
              const id = rowId(r);
              const on = id === openId;
              return (
                <div
                  key={id}
                  aria-current={on ? "true" : undefined}
                  data-row={id}
                  onClick={(e) => {
                    if (!insideControl(e.target)) request(id);
                  }}
                  className={cn(
                    "cursor-pointer border-b",
                    on ? "bg-primary-soft shadow-[inset_3px_0_0_var(--primary)]" : "hover:bg-muted/60",
                  )}
                >
                  {p.compactRow(r, on)}
                </div>
              );
            })}
          </div>
          {p.compactFoot}
          <div className="flex shrink-0 items-center gap-1.5 border-t px-3 py-2 text-xs text-muted-foreground">
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd> đổi dòng · <Kbd>Esc</Kbd> về bảng
          </div>
        </section>
      )}
      <section
        key={openId}
        aria-label={pos}
        className="flex min-w-0 flex-1 flex-col overflow-y-auto duration-200 animate-in fade-in slide-in-from-right-2"
      >
        {head}
        <div className="min-w-0 flex-1">{body}</div>
      </section>
      {ask}
    </div>
  );
}

function UnsavedDialog({
  open,
  saving,
  canSave,
  onStay,
  onDiscard,
  onSave,
}: {
  open: boolean;
  saving: boolean;
  canSave: boolean;
  onStay: () => void;
  onDiscard: () => void;
  onSave: () => Promise<void>;
}) {
  return (
    <AlertDialog
      open={open}
      onOpenChange={(o) => {
        if (!o && !saving) onStay();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Còn thay đổi chưa lưu</AlertDialogTitle>
          <AlertDialogDescription>Lưu trước khi rời dòng này, hay bỏ các thay đổi?</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={saving}>Ở lại</AlertDialogCancel>
          <Button variant="outline" disabled={saving} onClick={onDiscard}>
            Bỏ thay đổi
          </Button>
          {canSave && (
            <Button
              disabled={saving}
              onClick={() => {
                void onSave();
              }}
            >
              {saving ? "Đang lưu…" : "Lưu"}
            </Button>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Thanh thao tác hàng loạt: "Đã chọn N đơn", nút thao tác, bỏ chọn. Điện thoại: nổi ở đáy, trên thanh menu dưới. */
export function BulkBar({
  count,
  noun,
  children,
  note,
  onClear,
  className,
}: {
  count: number;
  noun: string;
  children?: ReactNode;
  /** Câu phụ (vd. "2 đơn không còn chờ xác nhận, sẽ bỏ qua"). */
  note?: ReactNode;
  onClear: () => void;
  className?: string;
}) {
  if (count === 0) return null;
  return (
    <>
      {/* Điện thoại: thanh nổi ở đáy; chừa chỗ để cuộn hết trang thì thanh phân trang không nằm dưới thanh này. */}
      <div aria-hidden="true" className="order-last h-16 shrink-0 md:hidden" />
      <div
        role="region"
        aria-label="Thao tác hàng loạt"
        className={cn(
          "flex min-h-10 flex-wrap items-center gap-x-2 gap-y-1 rounded-md border bg-primary-soft px-3 py-1 text-sm",
          "max-md:fixed max-md:inset-x-3 max-md:bottom-18 max-md:z-30 max-md:shadow-lg",
          className,
        )}
      >
        <span className="font-medium whitespace-nowrap">
          Đã chọn {count} {noun}
        </span>
        {note !== undefined && <span className="min-w-0 text-xs text-muted-foreground max-lg:hidden">{note}</span>}
        <span className="ml-auto flex flex-wrap items-center justify-end gap-1.5">
          {children}
          <Button size="sm" variant="ghost" aria-label="Bỏ chọn" onClick={onClear}>
            <X />
          </Button>
        </span>
      </div>
    </>
  );
}
