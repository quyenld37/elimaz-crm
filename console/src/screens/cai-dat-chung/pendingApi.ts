// Chỗ màn Cài đặt chung cần mà API chưa có (PR CD-1). Đọc nằm ở shared/shopProfile.ts vì hộp In cũng đọc.
import { client } from "../../api/client.gen";
import { unwrap } from "../../app/errors";
import { SHOP_URL, type ShopProfile } from "../../shared/shopProfile";

export { useShopProfile, shopProfileKey, type ShopProfile } from "../../shared/shopProfile";

/** `version` cũ → 409. Không gửi `business`: máy chủ giữ thông tin hộ kinh doanh đang lưu. */
export const putShopProfile = (key: string, body: ShopProfile) =>
  unwrap(
    client.put<{ 200: ShopProfile }>({
      url: SHOP_URL,
      body,
      headers: { "Content-Type": "application/json", "Idempotency-Key": key },
    }),
  );
