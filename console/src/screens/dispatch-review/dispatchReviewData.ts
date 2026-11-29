// Dữ liệu của màn "Cần duyệt trước khi gửi" (Task 583, tự gửi hãng D): danh sách theo trang bằng con trỏ, số đếm theo nhóm,
// nhãn nhóm luật, câu thời gian chờ. Màn không tự chấm luật: lý do, nhóm, "đã đổi" đều do máy chủ trả.
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { listDispatchReviews, type DispatchReviewItem, type DispatchReviewPage } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { ORDER_TOPIC } from "../don/orderData";

export const PAGE = 50;

export type Group = DispatchReviewItem["groups"][number];
/** "" là mọi nhóm. */
export type GroupFilter = Group | "";

export const GROUP_LABEL: Readonly<Record<Group, string>> = {
  customer: "Khách",
  order: "Đơn",
  address: "Địa chỉ, hãng",
  stock: "Kho",
};
export const GROUPS: readonly Group[] = ["customer", "order", "address", "stock"];

export interface ReviewFilter {
  group: GroupFilter;
  changed: boolean;
  code: string;
}

/** Cùng chủ đề order.changed: sửa, hủy, gửi hãng đều báo đơn đổi nên danh sách tự đọc lại. */
export const reviewKey = (f: ReviewFilter) =>
  queryKey(ORDER_TOPIC, "dispatch-review", f.group, f.changed, f.code.trim());

export function useDispatchReviews(f: ReviewFilter) {
  const code = f.code.trim();
  const list = useInfiniteQuery({
    queryKey: reviewKey(f),
    initialPageParam: "",
    getNextPageParam: (last: DispatchReviewPage) =>
      last.nextCursor === undefined || last.nextCursor === "" ? undefined : last.nextCursor,
    queryFn: ({ pageParam }) =>
      unwrap(
        listDispatchReviews({
          query: {
            limit: PAGE,
            ...(pageParam === "" ? {} : { cursor: pageParam }),
            ...(f.group === "" ? {} : { group: f.group }),
            ...(f.changed ? { changed: true } : {}),
            ...(code === "" ? {} : { code }),
          },
        }),
      ),
  });
  const rows = list.data?.pages.flatMap((p) => p.items) ?? [];
  return { list, rows, counts: list.data?.pages[0]?.counts };
}

/** Tên kênh của đơn cho câu chữ ("web" → Website); kênh khác giữ mã. */
export const channelLabel = (channel: string): string => (channel === "web" ? "Website" : channel);

/** Lý do làm nút Gửi khóa: hàng giữ cho đơn không còn đủ (H1) thì tạo vận đơn không được. */
export function sendBlockedReason(it: DispatchReviewItem): string | undefined {
  const stock = it.reasons.some((r) => r.code === "H1" && r.status !== "warn");
  return stock ? "Hàng giữ cho đơn không còn đủ ở kho" : undefined;
}

/** "42 phút", "2 giờ 5 phút", "3 ngày": đã chờ bao lâu từ lần chấm. */
export function waitText(decidedAt: string, now: number): string {
  const t = Date.parse(decidedAt);
  if (!Number.isFinite(t)) return "";
  const min = Math.max(0, Math.floor((now - t) / 60_000));
  if (min < 1) return "vừa xong";
  if (min < 60) return `${String(min)} phút`;
  const h = Math.floor(min / 60);
  if (h < 24) return min % 60 === 0 ? `${String(h)} giờ` : `${String(h)} giờ ${String(min % 60)} phút`;
  return `${String(Math.floor(h / 24))} ngày`;
}

/** Số đơn "Cần duyệt" cho số đếm trên menu: một trang 1 dòng, lấy counts của máy chủ (cùng tiền tố khóa với danh sách nên
 * sửa, hủy, gửi hãng đều làm nó đọc lại). */
export function useReviewTotal() {
  return useQuery({
    queryKey: queryKey(ORDER_TOPIC, "dispatch-review", "nav-count"),
    queryFn: () => unwrap(listDispatchReviews({ query: { limit: 1 } })),
    select: (p: DispatchReviewPage) => p.counts.total,
  });
}
