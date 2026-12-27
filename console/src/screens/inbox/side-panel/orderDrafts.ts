// Đơn đang soạn của từng hội thoại, chỉ ở bộ nhớ: có SĐT, địa chỉ nên không ghi xuống máy; tải lại trang là mất và trình
// duyệt hỏi trước. Form cất nội dung, khóa chống trùng vào `box`; đổi hội thoại, đóng ngăn kéo là form bị tháo ra nhưng
// ngăn của hội thoại nào vẫn ở hội thoại đó, lệnh đang lưu vẫn chạy tiếp và báo về đúng ngăn đã bấm.
import { holdUnload, type OrderBox } from "../../../shared/khung";

export interface SavedOrder {
  id: string;
  code: string;
}

export interface OrderWork {
  readonly box: OrderBox;
  /** Nhân viên đã gõ gì đó. */
  readonly dirty: boolean;
  readonly saving: boolean;
  /** Lỗi của lần lưu cuối; null: không có. */
  readonly failed: unknown;
  /** Đơn vừa lưu xong ở hội thoại này. */
  readonly saved?: SavedOrder;
  /** Tăng mỗi lần bắt đầu một đơn mới: dựng lại form trống. */
  readonly round: number;
}

const blank = (round = 0, saved?: SavedOrder): OrderWork => ({
  box: { content: undefined },
  dirty: false,
  saving: false,
  failed: null,
  round,
  ...(saved === undefined ? {} : { saved }),
});

export function createOrderDrafts() {
  let owner = "";
  const works = new Map<string, OrderWork>();
  const listeners = new Set<() => void>();
  const changed = () => {
    for (const fn of listeners) fn();
  };
  const get = (id: string): OrderWork => {
    let w = works.get(id);
    if (w === undefined) {
      w = blank();
      works.set(id, w);
    }
    return w;
  };
  const put = (id: string, w: OrderWork) => {
    works.set(id, w);
    changed();
  };
  /** Ngăn lúc bấm còn đúng là ngăn đang có (chưa đổi người, chưa bỏ đơn). */
  const holds = (id: string, box: OrderBox) => works.get(id)?.box === box;

  return {
    subscribe: (fn: () => void) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    /** Người đang dùng; khác người để lại thì xóa hết. */
    setOwner(userId: string) {
      if (userId === owner) return;
      owner = userId;
      if (works.size === 0) return;
      works.clear();
      changed();
    },
    get,
    drafting: (id: string) => works.get(id)?.dirty === true,
    /** Còn đơn dở hay đang lưu: hỏi trước khi tải lại, đóng tab. */
    busy: () => [...works.values()].some((w) => w.dirty || w.saving),
    setDirty(id: string, dirty: boolean) {
      const w = get(id);
      if (w.dirty !== dirty) put(id, { ...w, dirty });
    },
    /** false: hội thoại này đang có lệnh lưu chưa xong. */
    start(id: string): boolean {
      const w = get(id);
      if (w.saving) return false;
      put(id, { ...w, saving: true, failed: null });
      return true;
    },
    end(id: string, box: OrderBox, failed: unknown) {
      if (holds(id, box)) put(id, { ...get(id), saving: false, failed });
    },
    saved(id: string, box: OrderBox, order: SavedOrder) {
      if (holds(id, box)) put(id, blank(get(id).round + 1, { id: order.id, code: order.code }));
    },
    /** Bỏ đơn đang soạn. */
    drop(id: string) {
      const w = get(id);
      if (!w.saving) put(id, blank(w.round + 1, w.saved));
    },
    /** Đóng dải "Đã lưu đơn". */
    dismiss(id: string) {
      const { box, dirty, saving, failed, round } = get(id);
      put(id, { box, dirty, saving, failed, round });
    },
  };
}

/** Kho của tab này. */
export const orderDrafts = createOrderDrafts();
holdUnload(orderDrafts.busy);
