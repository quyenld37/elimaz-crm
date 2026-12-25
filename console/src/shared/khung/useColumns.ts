// Ẩn, hiện, ghim cột cho mọi bảng, tính bằng TanStack Table. Màn khai báo ColumnSpec và tự vẽ ô; ở đây trả về các cột
// đang hiện đúng thứ tự (ghim trái, giữa, ghim phải) kèm lớp và vị trí dính. Lưu trên trình duyệt của máy.
import { useCallback, useMemo, useState, type CSSProperties } from "react";
import {
  columnPinningFeature,
  columnSizingFeature,
  columnVisibilityFeature,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import { NO_CHOICE, parseChoice, resolveColumns, type ColumnChoice, type ColumnSpec, type Pin } from "./columnRules";

const features = tableFeatures({ columnPinningFeature, columnSizingFeature, columnVisibilityFeature });
/** Phần cuộn được giữa hai bên ghim, tối thiểu (px). */
const MIN_MIDDLE = 200;
const NO_ROWS: Record<string, never>[] = [];

function read(key: string): ColumnChoice {
  try {
    return parseChoice(localStorage.getItem(key));
  } catch {
    return NO_CHOICE;
  }
}

function write(key: string, c: ColumnChoice): void {
  try {
    if (c === NO_CHOICE) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(c));
  } catch {
    // Máy chặn lưu: chỉ nhớ trong lần mở này.
  }
}

export interface ShownColumn<Id extends string> {
  id: Id;
  label: string;
  /** Đặt cho ô đầu cột; cột co giãn không có bề rộng. */
  width: number | undefined;
  /** Đặt cho cả ô đầu cột và ô dữ liệu. */
  className: string;
  style: CSSProperties;
}

export function useColumns<Id extends string>(
  key: string,
  specs: readonly ColumnSpec<Id>[],
  hiddenNow: readonly Id[] = [],
  /** Phần giữa phải còn lại để cột ghim được dính; bảng toàn số hẹp (báo cáo) cho phép ít hơn. */
  minMiddle = MIN_MIDDLE,
) {
  const [room, setRoom] = useState(Infinity);
  const measure = useCallback((el: HTMLElement | null) => {
    if (el === null) return;
    const ro = new ResizeObserver(() => {
      setRoom(el.clientWidth);
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
    };
  }, []);
  const [choice, setChoice] = useState(() => read(key));
  const { visibility, start, end } = resolveColumns(specs, choice, hiddenNow);
  const columns = useMemo(() => specs.map((c) => ({ id: c.id, size: c.width })), [specs]);
  const table = useTable({
    features,
    data: NO_ROWS,
    columns,
    state: { columnVisibility: visibility, columnPinning: { start, end } },
  });
  const total = table.getTotalSize();
  const wide = total > room;
  const groups = {
    start: table.getStartVisibleLeafColumns(),
    center: table.getCenterVisibleLeafColumns(),
    end: table.getEndVisibleLeafColumns(),
  };
  // Ghim quá nhiều trên màn hẹp thì phần giữa không còn chỗ để cuộn tới: tạm thôi dính.
  const pinned = [...groups.start, ...groups.end].reduce((sum, c) => sum + c.getSize(), 0);
  const stick = pinned + minMiddle <= room;
  const shown = [...groups.start, ...groups.center, ...groups.end].flatMap((c): ShownColumn<Id>[] => {
    const spec = specs.find((s) => s.id === c.id);
    if (spec === undefined) return [];
    const pin = stick && c.getIsPinned();
    // Kẻ ở mép phần ghim, chỉ khi bảng phải cuộn ngang.
    const edge =
      wide && stick && c === groups.start.at(-1)
        ? "after:absolute after:inset-y-0 after:right-0 after:w-px after:bg-input"
        : wide && stick && c === groups.end[0]
          ? "after:absolute after:inset-y-0 after:left-0 after:w-px after:bg-input"
          : "";
    return [
      {
        id: spec.id,
        label: spec.label,
        width: spec.flex === true ? undefined : c.getSize(),
        className: pin === false ? "" : `sticky z-1 bg-inherit ${edge}`,
        style:
          pin === "start"
            ? { insetInlineStart: c.getStart("start") }
            : pin === "end"
              ? { insetInlineEnd: c.getAfter("end") }
              : {},
      },
    ];
  });
  const save = (next: ColumnChoice) => {
    setChoice(next);
    write(key, next);
  };
  return {
    specs,
    shown,
    /** Bề rộng nhỏ nhất của bảng; hẹp hơn thì cuộn ngang. */
    total,
    /** Đặt vào `ref` của thẻ bọc bảng, để biết bảng có phải cuộn ngang không. */
    measure,
    has: (id: Id) => visibility[id] === true,
    pinOf: (id: Id): Pin => (start.includes(id) ? "start" : end.includes(id) ? "end" : "none"),
    /** Màn tự ẩn vì hẹp, không phải nhân viên ẩn: nội dung cột đó phải hiện ở chỗ khác. */
    folded: (id: Id) => hiddenNow.includes(id) && choice.show[id] === undefined,
    changed: choice !== NO_CHOICE,
    setShow: (id: Id, on: boolean) => {
      save({ ...choice, show: { ...choice.show, [id]: on } });
    },
    setPin: (id: Id, pin: Pin) => {
      save({ ...choice, pin: { ...choice.pin, [id]: pin } });
    },
    reset: () => {
      save(NO_CHOICE);
    },
  };
}
export type Columns<Id extends string> = ReturnType<typeof useColumns<Id>>;
