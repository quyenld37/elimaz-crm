// Thông tin shop in lên phiếu: màn Cài đặt chung sửa, hộp In của Đơn hàng đọc (docs/plan/cai-dat.md, việc 4).
import { useQuery } from "@tanstack/react-query";
import { getShopProfile, type ShopProfile } from "../api";
import { unwrap } from "../app/errors";
import { queryKey } from "../app/queryClient";
import { displayPhone } from "./khung/format";

export type { ShopProfile };
export const shopProfileKey = queryKey("settings.shop");

/** Chỉ cần đăng nhập: ai in phiếu cũng đọc được. Ô chưa nhập là chuỗi rỗng; chưa lưu lần nào thì version 0. */
export const useShopProfile = () => useQuery({ queryKey: shopProfileKey, queryFn: () => unwrap(getShopProfile()) });

/**
 * SĐT, địa chỉ người gửi trên phiếu, như Nhanh: theo kho của đơn; shop điền riêng ô nào thì lấy ô đó. Không biết kho
 * (phiếu trả, bản xem trước) thì lấy kho đầu.
 */
export function senderOf(shop: ShopProfile | undefined, warehouseId?: string) {
  const all = shop?.senders ?? [];
  const from = warehouseId === undefined ? all[0] : all.find((s) => s.warehouseId === warehouseId);
  const pick = (own: string | undefined, kho: string | undefined) =>
    own === undefined || own.trim() === "" ? (kho ?? "") : own;
  return { phone: localPhone(pick(shop?.phone, from?.phone)), address: pick(shop?.address, from?.address) };
}

/** SĐT máy chủ lưu (+84…) thành dạng 0… như mọi chỗ trên màn và phiếu in. */
export const localPhone = (phone: string) => displayPhone(phone.replace(/^\+84/u, "0"));
