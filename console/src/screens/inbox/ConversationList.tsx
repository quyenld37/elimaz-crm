// Danh sách hội thoại cuộn ảo theo cửa sổ (TanStack Virtual) trong khung cuộn riêng của cột trái (Task 621: cột trái cuộn
// riêng, không kéo cả trang): chỉ dựng dòng đang thấy cộng 8 dòng mỗi phía; hai khối đệm giữ chiều cao. 200 hội thoại
// vẫn chỉ vài chục dòng trong DOM.
import { observeElementRect, useVirtualizer } from "@tanstack/react-virtual";
import { useRef } from "react";
import type { ConversationSummary } from "../../api";
import { ConversationRow } from "./ConversationRow";
import type { Platform } from "./platform";

/** Chiều cao ước tính một dòng trước khi đo thật (hai dòng chữ; comment có thêm dòng tên bài). */
const ROW_ESTIMATE = 96;
/** Khung nhìn giả cho nơi chưa đo được (jsdom, lần vẽ đầu). */
const INITIAL_RECT = { width: 330, height: 760 };

export interface ConversationListProps {
  rows: readonly ConversationSummary[];
  /** Dòng vừa có tin mới (nền hồng 5 giây). */
  flash: ReadonlySet<string>;
  selectedId?: string;
  search: string;
  now: number;
  /** Nội dung cuối khung cuộn (Đang xem n hội thoại, Tải thêm 50). */
  footer?: React.ReactNode;
  /** Nền tảng của từng tài khoản kênh (dấu nền tảng ở góc ảnh đại diện của dòng). */
  pagePlatform?: ReadonlyMap<string, Platform>;
}

export function ConversationList({
  rows,
  flash,
  selectedId,
  search,
  now,
  footer,
  pagePlatform,
}: ConversationListProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const v = useVirtualizer({
    count: rows.length,
    getScrollElement: () => boxRef.current,
    estimateSize: () => ROW_ESTIMATE,
    overscan: 8,
    initialRect: INITIAL_RECT,
    // Chưa đo được (0 px: jsdom, khung ẩn) thì dùng khung giả để không vẽ rỗng.
    observeElementRect: (inst, cb) =>
      observeElementRect(inst, (rect) => {
        cb(rect.height > 0 ? rect : INITIAL_RECT);
      }),
    getItemKey: (i) => rows[i]?.id ?? i,
    useAnimationFrameWithResizeObserver: true,
    measureElement: (el) => {
      const h = el.getBoundingClientRect().height;
      return h > 0 ? h : ROW_ESTIMATE;
    },
  });
  const items = v.getVirtualItems();
  const first = items.at(0);
  const last = items.at(-1);
  const padTop = first === undefined ? 0 : first.start;
  const padBottom = last === undefined ? 0 : v.getTotalSize() - last.end;
  return (
    <div className="rows" ref={boxRef}>
      <div className="cvlist" role="list" aria-label="Hội thoại">
        {padTop > 0 && <div aria-hidden="true" style={{ height: padTop }} />}
        {items.map((it) => {
          const r = rows[it.index];
          return (
            r !== undefined && (
              <div role="listitem" key={r.id} className="cv-li">
                <ConversationRow
                  row={r}
                  index={it.index}
                  search={search}
                  selected={r.id === selectedId}
                  fresh={flash.has(r.id)}
                  now={now}
                  platform={pagePlatform?.get(r.pageId) ?? "other"}
                  measure={v.measureElement}
                />
              </div>
            )
          );
        })}
        {padBottom > 0 && <div aria-hidden="true" style={{ height: padBottom }} />}
      </div>
      {footer}
    </div>
  );
}
