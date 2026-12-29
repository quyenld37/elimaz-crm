// Gọi API của màn Quà sinh nhật. Khóa truy vấn nằm dưới chủ đề mã giảm giá: máy tạo mã hay mã vừa dùng thì tự tải lại.
import type { QueryClient } from "@tanstack/react-query";
import {
  exportBirthdayCustomers,
  getBirthdaySettings,
  listBirthdayCustomers,
  listBirthdayTodo,
  listConversations,
  markBirthdayMessaged,
  runBirthdayGifts,
  saveBirthdaySettings,
  type BirthdayCustomerStateFilter,
  type BirthdayExportRequest,
  type BirthdayGift,
  type SaveBirthdaySettingsRequest,
} from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { cleanPhone, displayPhone } from "../../shared/khung";

export const MANAGE = "promotion.birthday.manage";
/** Máy chủ trả tối đa chừng này khách cần nhắn; một lần đánh dấu tối đa MARK_MAX mã. */
export const TODO_MAX = 500;
export const MARK_MAX = 200;
const key = (...parts: unknown[]) => queryKey("promotion.coupon", "birthday", ...parts);
export const reloadBirthday = (qc: QueryClient) => void qc.invalidateQueries({ queryKey: key() });
const once = (k: string) => ({ "Idempotency-Key": k });

// Ngày sinh nhật còn mấy ngày đổi theo ngày, không có báo hiệu: vào màn là tải lại.
export const settingsQuery = { queryKey: key("settings"), staleTime: 0, queryFn: () => unwrap(getBirthdaySettings()) };
export const todoQuery = {
  queryKey: key("todo"),
  staleTime: 0,
  queryFn: () => unwrap(listBirthdayTodo({ query: { limit: TODO_MAX } })),
};
export interface CustomerFilter {
  state?: BirthdayCustomerStateFilter;
  month?: number;
  q?: string;
}
export const customersQuery = (query: CustomerFilter & { limit: number; cursor?: string }) => ({
  queryKey: key("customers", query),
  staleTime: 0,
  queryFn: () => unwrap(listBirthdayCustomers({ query })),
});

export const markMessaged = (k: string, codes: string[]) =>
  unwrap(markBirthdayMessaged({ body: { codes }, headers: once(k) }));
export const runGifts = (k: string) => unwrap(runBirthdayGifts({ headers: once(k) }));
export const saveSettings = (k: string, body: SaveBirthdaySettingsRequest) =>
  unwrap(saveBirthdaySettings({ body, headers: once(k) }));
export const exportCustomers = (k: string, body: BirthdayExportRequest) =>
  unwrap(exportBirthdayCustomers({ body, headers: once(k) }));

/** Hội thoại hộp thư mới nhất của khách; null: khách chưa nhắn shop (hoặc hội thoại ở Page người xem không được giao). */
export const findChat = (g: Pick<BirthdayGift, "phone" | "customerId">) =>
  unwrap(listConversations({ query: { q: cleanPhone(displayPhone(g.phone)), kind: "inbox", limit: 20 } })).then(
    (p) => p.items.find((c) => c.customer.id === g.customerId)?.id ?? null,
  );
