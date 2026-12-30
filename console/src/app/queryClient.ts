// Lớp lấy dữ liệu (TanStack Query; lựa chọn: docs/chon-cong-cu-console.md) và chỗ nối với báo hiệu realtime.
//
// Quy ước khóa truy vấn: phần tử đầu là chủ đề realtime của dữ liệu (`queryKey(TOPICS.product, "list", params)`).
// Báo hiệu changed của chủ đề X → đánh dấu cũ mọi truy vấn bắt đầu bằng X, chỉ tải lại truy vấn đang mở (có màn đang
// xem). resync (vừa nối hay nối lại) → như vậy cho mọi truy vấn. Báo hiệu không mang dữ liệu: luôn tải lại bằng API
// (spec 04 mục 6). Nhịp dự phòng 20 s chỉ cho LIVE_TOPICS (chủ shop 27/12/2026); dữ liệu khác mới lại khi vào màn, khi
// có báo hiệu, khi mở lại tab.
import { QueryCache, QueryClient, type QueryKey } from "@tanstack/react-query";
import type { ChangedEvent } from "../realtime/client";
import { ApiError, emitForbidden } from "./errors";

/** Chủ đề realtime của M1 (máy chủ: realtime.Signal.Topic). */
export const TOPICS = {
  product: "catalog.product",
  balance: "inventory.balance",
  file: "files.file",
} as const;

export type Topic = (typeof TOPICS)[keyof typeof TOPICS];

/** Khóa truy vấn theo quy ước: chủ đề đứng đầu. Dữ liệu không có chủ đề realtime dùng chuỗi riêng (ví dụ "identity.me"). */
export function queryKey(topic: string, ...parts: unknown[]): QueryKey {
  return [topic, ...parts];
}

/** Thử lại truy vấn đọc: lỗi mạng và 5xx tối đa 2 lần; 4xx không (quyền, không có, sai dữ liệu không tự hết). */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (failureCount >= 2) return false;
  return !(error instanceof ApiError && error.status < 500);
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    // Lệnh xem bị 403: quyền vừa đổi, vỏ đọc lại getMe để menu theo quyền mới. Bỏ qua chính getMe, không thì đọc lại mãi.
    queryCache: new QueryCache({
      onError: (error, query) => {
        if (error instanceof ApiError && error.status === 403 && query.queryKey[0] !== "identity.me") emitForbidden();
      },
    }),
    defaultOptions: {
      queries: {
        retry: shouldRetry,
        // Dữ liệu tươi nhờ báo hiệu realtime; không tải lại chỉ vì quay lại tab hay nối mạng lại (resync lo việc đó).
        staleTime: 30_000,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
      },
      // Đường ghi đi qua useWriteAction (tự gửi lại cùng khóa); mutation của TanStack không tự thử lại.
      mutations: { retry: false },
    },
  });
}

/**
 * meta của một truy vấn (useQuery({ meta })) đổi cách báo hiệu changed của chủ đề tải lại nó:
 * - realtimeEntity: truy vấn của đúng một đối tượng (chi tiết đơn) — chỉ tải lại khi entity.id của báo hiệu khớp;
 * - realtimeManual: màn tự xử lý báo hiệu qua subscribeChanged (danh sách tải lại từng dòng) — changed không tải lại.
 * Cả hai vẫn được onRealtimeResync tải lại. Truy vấn không có meta: mọi changed của chủ đề đều tải lại.
 */
export interface RealtimeMeta extends Record<string, unknown> {
  realtimeEntity?: string;
  realtimeManual?: boolean;
}

function reloadsOn(meta: Record<string, unknown> | undefined, e: ChangedEvent): boolean {
  if (meta === undefined) return true;
  if (meta.realtimeManual === true) return false;
  const id = meta.realtimeEntity;
  return typeof id !== "string" || id === e.entity.id;
}

// Người nghe báo hiệu changed của từng QueryClient (một QueryClient cho cả tab; test tạo nhiều).
const listeners = new WeakMap<QueryClient, Set<(e: ChangedEvent) => void>>();

/** Nghe mọi báo hiệu changed đi qua onRealtimeChanged của qc; trả hàm hủy. Báo hiệu chỉ là "X vừa đổi": tải lại bằng API. */
export function subscribeChanged(qc: QueryClient, fn: (e: ChangedEvent) => void): () => void {
  let set = listeners.get(qc);
  if (set === undefined) {
    set = new Set();
    listeners.set(qc, set);
  }
  set.add(fn);
  return () => {
    set.delete(fn);
  };
}

/** Nối onChanged của createRealtimeClient: tải lại đúng các truy vấn đang mở của chủ đề (theo RealtimeMeta), báo người nghe. */
export function onRealtimeChanged(qc: QueryClient, e: ChangedEvent): void {
  void qc.invalidateQueries({
    queryKey: [e.topic],
    refetchType: "active",
    predicate: (q) => reloadsOn(q.meta, e),
  });
  for (const fn of [...(listeners.get(qc) ?? [])]) fn(e);
}

/** Nối onResync của createRealtimeClient: tải lại mọi truy vấn đang mở. */
export function onRealtimeResync(qc: QueryClient): void {
  void qc.invalidateQueries({ refetchType: "active" });
}

/** Số cũ là bán nhầm hay trả lời sót: đơn, vận đơn, tồn kho, hội thoại, giao dịch ngân hàng. Chỉ nhóm này có nhịp dự phòng. */
const LIVE_TOPICS: readonly unknown[] = [
  "order.changed",
  "shipment.changed",
  TOPICS.balance,
  "conversation.changed",
  "bank_transaction.changed",
];
const FRESH_MS = 20_000;

/** Nối onTick của createRealtimeClient. Tab ẩn thì bỏ nhịp; truy vấn có refetchInterval đã tự gọi thì không gọi thêm. */
export function refreshLive(qc: QueryClient): void {
  if (document.visibilityState !== "visible") return;
  void qc.invalidateQueries({
    refetchType: "active",
    predicate: (q) =>
      LIVE_TOPICS.includes(q.queryKey[0]) && !q.observers.some((o) => Boolean(o.options.refetchInterval)),
  });
}

/** Mở lại tab: tải một lần các truy vấn đang mở đã quá 20 s. Trả hàm hủy. */
export function refreshOnReturn(qc: QueryClient): () => void {
  const onVisible = () => {
    if (document.visibilityState !== "visible") return;
    void qc.invalidateQueries({
      refetchType: "active",
      predicate: (q) => Date.now() - q.state.dataUpdatedAt >= FRESH_MS,
    });
  };
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    document.removeEventListener("visibilitychange", onVisible);
  };
}
