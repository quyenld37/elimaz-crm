// Kiểm ô và thân gửi của Cài đặt chung, khớp giới hạn của máy chủ (PR CD-1; SetWarehousePickupRequest).
import type { SetWarehousePickupRequest } from "../../api";
import { cleanPhone } from "../../shared/khung";

export const MAX = { shopName: 100, shopAddress: 300, pickupName: 120, pickupLine: 500, phone: 20 };

export interface ShopValues {
  name: string;
  phone: string;
  address: string;
}

export interface PickupValues {
  name: string;
  phone: string;
  line: string;
  provinceCode: string;
  wardCode: string;
  /** Chỉ để hiện; không gửi. */
  wardName: string;
}

export type Errors<T> = Partial<Record<keyof T, string>>;

const TEXT_PHONE = "SĐT chưa đúng. Nhập dạng 0900 000 000";
/** Như NormalizePhone của máy chủ: 0, 84 hay +84, rồi 9 hoặc 10 số không bắt đầu bằng 0. */
const okPhone = (s: string) => /^(\+84|84|0)[1-9]\d{8,9}$/u.test(cleanPhone(s));

export function validateShop(v: ShopValues): Errors<ShopValues> {
  const e: Errors<ShopValues> = {};
  const name = v.name.trim();
  if (name === "") e.name = "Nhập tên shop";
  else if (name.length > MAX.shopName) e.name = `Tên shop tối đa ${String(MAX.shopName)} ký tự`;
  if (v.phone.trim() !== "" && !okPhone(v.phone)) e.phone = TEXT_PHONE;
  if (v.address.trim().length > MAX.shopAddress) e.address = `Địa chỉ tối đa ${String(MAX.shopAddress)} ký tự`;
  return e;
}

export function validatePickup(v: PickupValues): Errors<PickupValues> {
  const e: Errors<PickupValues> = {};
  if (v.name.trim() === "") e.name = "Nhập tên người giao hàng cho hãng";
  if (v.phone.trim() === "") e.phone = "Nhập SĐT người giao";
  else if (!okPhone(v.phone)) e.phone = TEXT_PHONE;
  if (v.line.trim() === "") e.line = "Nhập số nhà, đường";
  if (v.provinceCode === "") e.provinceCode = "Chọn tỉnh, thành phố";
  if (v.wardCode === "") e.wardCode = "Chọn xã, phường. SPX cần ô này để lấy hàng";
  return e;
}

const contact = (v: { name: string; phone: string }) => ({ name: v.name.trim(), phone: cleanPhone(v.phone) });

export const shopBody = (v: ShopValues, version: number) => ({
  version,
  ...contact(v),
  address: v.address.trim(),
});

export const pickupBody = (v: PickupValues, version: number): SetWarehousePickupRequest => ({
  version,
  ...contact(v),
  line: v.line.trim(),
  provinceCode: v.provinceCode,
  wardCode: v.wardCode,
});
