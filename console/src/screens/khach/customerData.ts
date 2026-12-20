// Dữ liệu dùng chung của màn Khách: khóa truy vấn theo chủ đề customer.changed (cùng chủ đề với ô tìm khách của Lên
// đơn), hồ sơ, dòng thời gian, nhãn, và cách đọc lại sau một lệnh ghi.
import { useInfiniteQuery, useQuery, type QueryClient } from "@tanstack/react-query";
import {
  countCustomers,
  getCustomer,
  getCustomerSegmentSettings,
  getCustomerTimeline,
  listCustomerMergeCandidates,
  listCustomerTags,
  listDeletedCustomers,
  listFeedback,
  listOrders,
  type TimelinePage,
} from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { CUSTOMER_TOPIC } from "../len-don/CustomerBlock";
import { customerKey as feedbackKey, PROFILE_PAGE } from "../feedback/feedbackData";

export { CUSTOMER_TOPIC };
export { usePerms } from "../don/orderData";

/** Số mục mỗi trang dòng thời gian (Limit tối đa 100). */
export const TIMELINE_PAGE = 50;

export const customerKey = (id: string) => queryKey(CUSTOMER_TOPIC, "detail", id);
export const timelineKey = (id: string) => queryKey(CUSTOMER_TOPIC, "timeline", id);
export const tagsKey = () => queryKey(CUSTOMER_TOPIC, "tags");

/** Hồ sơ theo gốc của khách id (id là gốc hay hồ sơ con đều được). */
export function useCustomer(id: string) {
  return useQuery({ queryKey: customerKey(id), queryFn: () => unwrap(getCustomer({ path: { id } })) });
}

/** Dòng thời gian của cả nhóm, mới nhất trước, tải thêm theo con trỏ. */
export function useTimeline(id: string) {
  return useInfiniteQuery({
    queryKey: timelineKey(id),
    initialPageParam: "",
    getNextPageParam: (last: TimelinePage) => last.nextCursor,
    queryFn: ({ pageParam }) =>
      unwrap(
        getCustomerTimeline({
          path: { id },
          query: { limit: TIMELINE_PAGE, ...(pageParam === "" ? {} : { cursor: pageParam }) },
        }),
      ),
  });
}

export function useTags() {
  return useQuery({ queryKey: tagsKey(), queryFn: () => unwrap(listCustomerTags()) });
}

/** Số khách theo nhóm dựng sẵn và nhãn, kèm ngưỡng đang dùng (Task 576, 573). */
export function useCustomerCounts() {
  return useQuery({
    queryKey: queryKey(CUSTOMER_TOPIC, "counts"),
    queryFn: () => unwrap(countCustomers()),
  });
}

/** Ngưỡng nhóm khách của shop (version 0: chưa sửa lần nào, đang dùng mặc định). */
export function useSegmentSettings(enabled: boolean) {
  return useQuery({
    queryKey: queryKey(CUSTOMER_TOPIC, "segment-settings"),
    queryFn: () => unwrap(getCustomerSegmentSettings()),
    enabled,
  });
}

/** "Đã xóa" của khách: xóa trong 30 ngày gần nhất, mới xóa trước (tối đa 200). */
export function useDeletedCustomers(enabled: boolean) {
  return useQuery({
    queryKey: queryKey(CUSTOMER_TOPIC, "deleted"),
    queryFn: () => unwrap(listDeletedCustomers()),
    enabled,
  });
}

/** Số đơn gần đây ở thẻ Đơn hàng của hồ sơ. */
export const RECENT_ORDERS = 8;

/** Đơn gần đây của cả nhóm khách (lọc theo gốc), mới nhất trước. */
export function useCustomerOrders(rootId: string) {
  return useQuery({
    queryKey: queryKey(CUSTOMER_TOPIC, "orders", rootId),
    queryFn: () => unwrap(listOrders({ query: { customerId: rootId, limit: RECENT_ORDERS } })),
  });
}

/** Hồ sơ có SĐT trùng với khách id (gợi ý gộp); chỉ đọc khi người xem có customer.merge. */
export function useMergeCandidates(id: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKey(CUSTOMER_TOPIC, "merge-candidates", id),
    enabled,
    queryFn: () => unwrap(listCustomerMergeCandidates({ path: { id } })),
  });
}

/** 5 góp ý mới nhất của khách (khối Góp ý của hồ sơ); chỉ đọc khi có customer.feedback.read. */
export function useCustomerFeedback(customerId: string, enabled: boolean) {
  return useQuery({
    queryKey: feedbackKey(customerId),
    enabled,
    queryFn: () => unwrap(listFeedback({ query: { customerId, limit: PROFILE_PAGE } })),
  });
}

/** Sau một lệnh ghi: đọc lại mọi dữ liệu khách (hồ sơ, dòng thời gian, danh sách, nhãn). */
export function reloadCustomers(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: queryKey(CUSTOMER_TOPIC) });
}

export const headers = (key: string) => ({ "Idempotency-Key": key });
