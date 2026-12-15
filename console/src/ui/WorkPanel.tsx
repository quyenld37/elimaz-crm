// Khung làm việc bên phải (Task 684; mockup docs/mockups/ux-1212 a-xac-nhan, b-gui-hang, c-dong-goi): làm trọn một mục
// của danh sách mà không rời danh sách. Khác Drawer (hộp phủ có nền mờ): khung ghim cạnh danh sách (WorkSplit chia hai
// cột), danh sách vẫn bấm được. Từ 1000 px khung là cột thứ ba của khung app, cao cả màn (nút chính luôn thấy). Đầu
// khung: "n/N trong <tab>", ‹ ›, menu ⋯, × (Esc cũng đóng); mã + chip một dòng, tên · SĐT một dòng cắt "…"; cuối khung:
// ô "Xong thì mở đơn kế tiếp". Hàng nút chính (WorkActions) dính đáy khung, khóa khi `locked` (màn khóa tới khi mục mới
// tải xong, để bấm đúp không chạy luôn mục kế). Dưới 1000 px: khung phủ toàn màn, "‹ Danh sách" thay ×.
// Khi nào không dùng: xem nhanh chỉ đọc không cần đi lần lượt (dùng Drawer); việc một bước có hộp hỏi (Dialog).
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ActionMenu, type ActionMenuItem } from "./ActionMenu";
import { Button } from "./Button";
import { Checkbox } from "./Choice";

export interface WorkQueue {
  /** Mục đang mở; null: khung đóng. */
  current: string | null;
  /** Vị trí (từ 0) của mục đang mở trong danh sách; -1 khi mục đã rời danh sách (vd. xong bước, hết thuộc tab). */
  index: number;
  total: number;
  hasPrev: boolean;
  hasNext: boolean;
  /** Mục › sẽ mở (null: hết); màn dùng để tải sẵn, chuyển mục không chớp trắng. */
  nextId: string | null;
  open: (id: string) => void;
  close: () => void;
  prev: () => void;
  next: () => void;
  /** Ô "Xong thì mở đơn kế tiếp" (mặc định tích). */
  autoNext: boolean;
  setAutoNext: (v: boolean) => void;
  /** Màn gọi khi xong bước chính của mục đang mở: ô đang tích và còn mục kế thì mở mục kế. */
  done: () => void;
}

/**
 * Hàng đợi làm lần lượt trên danh sách ids (thứ tự đang hiện). Mục đang mở rời danh sách thì vẫn mở; › mở mục đã thế
 * chỗ nó (vị trí cũ), ‹ mở mục ngay trước vị trí cũ.
 */
export function useWorkQueue(ids: readonly string[]): WorkQueue {
  const [cur, setCur] = useState<{ id: string; at: number } | null>(null);
  const [autoNext, setAutoNext] = useState(true);
  const index = cur === null ? -1 : ids.indexOf(cur.id);
  const at = cur === null ? -1 : index >= 0 ? index : cur.at;
  const nextAt = index >= 0 ? index + 1 : at;
  const prevAt = at - 1;
  const go = (i: number) => {
    const id = ids[i];
    if (id !== undefined) setCur({ id, at: i });
  };
  const hasNext = cur !== null && ids[nextAt] !== undefined;
  const next = () => {
    go(nextAt);
  };
  return {
    current: cur?.id ?? null,
    index,
    total: ids.length,
    hasPrev: cur !== null && prevAt >= 0 && ids[prevAt] !== undefined,
    hasNext,
    nextId: cur === null ? null : (ids[nextAt] ?? null),
    open: (id) => {
      setCur({ id, at: Math.max(ids.indexOf(id), 0) });
    },
    close: () => {
      setCur(null);
    },
    prev: () => {
      go(prevAt);
    },
    next,
    autoNext,
    setAutoNext,
    done: () => {
      if (autoNext && hasNext) next();
    },
  };
}

export interface PickQueue {
  /** Dấu tích của bảng: các mục chọn nhiều, không thì mục đang mở ở khung. */
  selected: ReadonlySet<string>;
  /** Số mục chọn nhiều (từ 2); 0 khi chỉ làm một mục ở khung: thanh chọn nhiều hiện khi lớn hơn 0. */
  many: number;
  /** Ô tích của bảng đổi: từ 2 mục thì đóng khung; còn 1 thì mở mục đó ở khung; 0 thì đóng hết. */
  change: (next: ReadonlySet<string> | ((cur: ReadonlySet<string>) => ReadonlySet<string>)) => void;
  /** Mở một mục ở khung, bỏ chọn nhiều. */
  open: (id: string) => void;
  /** Bỏ chọn nhiều và đóng khung. */
  clear: () => void;
}

/**
 * Một chỗ bấm (chủ shop 14/12, Task 693): một mục thì làm ở khung bên phải, từ hai mục thì chỉ có thanh chọn nhiều;
 * không bao giờ có khung và thanh cùng lúc.
 */
export function usePickQueue(work: WorkQueue): PickQueue {
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  const selected: ReadonlySet<string> = picked ?? (work.current === null ? new Set() : new Set([work.current]));
  return {
    selected,
    many: picked?.size ?? 0,
    change: (s) => {
      const next = typeof s === "function" ? s(selected) : s;
      if (next.size >= 2) {
        setPicked(next);
        work.close();
        return;
      }
      setPicked(null);
      const [only] = next;
      if (only === undefined) work.close();
      else work.open(only);
    },
    open: (id) => {
      setPicked(null);
      work.open(id);
    },
    clear: () => {
      setPicked(null);
      work.close();
    },
  };
}

/** Chia hai cột: danh sách bên trái, khung làm việc bên phải khi `open`. */
export function WorkSplit({ open, panel, children }: { open: boolean; panel: ReactNode; children: ReactNode }) {
  return (
    <div className={open ? "ui-work-split is-open" : "ui-work-split"}>
      <div className="ui-work-list">{children}</div>
      {open && panel}
    </div>
  );
}

export interface WorkPanelProps {
  /** Tên khung (mã đơn): tên vùng cho trình đọc màn hình và tiêu đề. */
  title: string;
  queue: WorkQueue;
  /** Tên danh sách đang đi lần lượt, vd. tên tab: "1/6 trong Xác nhận". */
  where: string;
  /** Chip trạng thái cùng dòng tiêu đề. */
  badge?: ReactNode;
  /** Một dòng dưới tiêu đề (tên khách · SĐT); dài thì cắt "…", đủ chữ ở `title` của dòng. */
  sub?: ReactNode;
  /** Chữ đủ của dòng `sub` (hiện khi rê chuột lên dòng bị cắt). */
  subText?: string;
  /** Khối cuối đầu khung (vd. thanh các bước). */
  head?: ReactNode;
  /** Việc ít dùng (Mở trang đầy đủ…) trong ⋯ của đầu khung. */
  menu?: readonly ActionMenuItem[];
  children: ReactNode;
}

/** Có hộp thoại hay menu đang mở thì Esc là của nó, không đóng khung. */
const escOwnedElsewhere = (e: KeyboardEvent) =>
  e.defaultPrevented ||
  document.querySelector("dialog[open]") !== null ||
  (e.target instanceof Element && e.target.closest("[role='menu']") !== null);

export function WorkPanel({ title, queue: q, where, badge, sub, subText, head, menu, children }: WorkPanelProps) {
  const pos = q.index >= 0 ? `${String(q.index + 1)}/${String(q.total)} trong ${where}` : `Đã rời ${where}`;
  const titleRef = useRef<HTMLHeadingElement>(null);
  const close = q.close;
  // Esc đóng khung (trừ khi hộp thoại, menu đang mở dùng Esc).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !escOwnedElsewhere(e)) close();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, [close]);
  // Sang mục khác (‹ ›, tự mở mục kế): nút vừa bấm biến mất, con trỏ bàn phím về tiêu đề khung thay vì rơi ra trang.
  useEffect(() => {
    titleRef.current?.focus({ preventScroll: true });
  }, [title]);
  return (
    <aside className="ui-work" aria-label={title}>
      <div className="ui-work-nav">
        <span className="ui-work-back">
          <Button size="sm" variant="text" onClick={q.close}>
            ‹ Danh sách
          </Button>
        </span>
        <span className="ui-work-pos small muted num">{pos}</span>
        <span className="ui-work-pn">
          <Button size="sm" variant="secondary" aria-label="Đơn trước" disabled={!q.hasPrev} onClick={q.prev}>
            ‹
          </Button>
          <Button size="sm" variant="secondary" aria-label="Đơn kế tiếp" disabled={!q.hasNext} onClick={q.next}>
            ›
          </Button>
          {menu !== undefined && menu.length > 0 && <ActionMenu label={`Thao tác khác ${title}`} items={menu} />}
          <span className="ui-work-x">
            <Button size="sm" variant="text" aria-label="Đóng khung" onClick={q.close}>
              ×
            </Button>
          </span>
        </span>
      </div>
      <div className="ui-work-h">
        <div className="ui-work-tr">
          <h2 ref={titleRef} tabIndex={-1} className="ui-work-t num">
            {title}
          </h2>
          {badge}
        </div>
        {sub !== undefined && (
          <p className="ui-work-sub small" title={subText}>
            {sub}
          </p>
        )}
        {head}
      </div>
      <div className="ui-work-b">{children}</div>
      <div className="ui-work-f">
        <Checkbox label="Xong thì mở đơn kế tiếp" checked={q.autoNext} onChange={q.setAutoNext} />
      </div>
    </aside>
  );
}

/**
 * Hàng nút chính của khung (dính đáy); `locked` khóa mọi nút trong hàng (đang ghi, mục mới chưa tải xong). `notes`:
 * lý do một dòng cho việc không làm được (vd. "Cần quyền xác nhận đơn"), mỗi lý do một dòng trên hàng nút.
 */
export function WorkActions({
  locked,
  children,
  notes = [],
}: {
  locked: boolean;
  children?: ReactNode;
  notes?: readonly string[];
}) {
  return (
    <div className="ui-work-acts">
      {notes.map((n) => (
        <p key={n} className="small muted">
          {n}
        </p>
      ))}
      <fieldset disabled={locked} aria-busy={locked ? true : undefined}>
        {children}
      </fieldset>
    </div>
  );
}
