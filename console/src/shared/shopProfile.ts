// Thông tin shop in lên phiếu: màn Cài đặt chung sửa, hộp In của Đơn hàng đọc (docs/plan/cai-dat.md, việc 4).
// API chưa có trên nhánh này (plan docs/plan/ky-thuat/cai-dat-may-chu.md, PR CD-1): gộp xong thì thay bằng client sinh.
import { useQuery } from "@tanstack/react-query";
import { client } from "../api/client.gen";
import { unwrap } from "../app/errors";
import { queryKey } from "../app/queryClient";
import { displayPhone } from "./khung/format";

/** Ô chưa nhập là chuỗi rỗng; chưa lưu lần nào thì version 0. SĐT dạng +84…. */
export interface ShopProfile {
  name: string;
  phone: string;
  address: string;
  version: number;
}

export const SHOP_URL = "/api/v1/settings/shop";
export const shopProfileKey = queryKey("settings.shop");

/** Chỉ cần đăng nhập: ai in phiếu cũng đọc được. */
export const useShopProfile = () =>
  useQuery({
    queryKey: shopProfileKey,
    queryFn: () => unwrap(client.get<{ 200: ShopProfile }>({ url: SHOP_URL })),
  });

/** SĐT máy chủ lưu (+84…) thành dạng 0… như mọi chỗ trên màn và phiếu in. */
export const localPhone = (phone: string) => displayPhone(phone.replace(/^\+84/u, "0"));
