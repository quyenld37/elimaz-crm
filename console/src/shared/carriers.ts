// Tài khoản hãng giao: nhãn trạng thái và các hãng chưa nối, dùng ở Cài đặt và Website.
import type { CarrierAccount } from "../api";
import type { Hue } from "./khung";

/** Hãng chưa nối, hiện có ổ khóa. */
export const LOCKED_CARRIERS = [
  "GHN",
  "Viettel Post",
  "J&T Express",
  "EMS",
  "Best Express",
  "VNPost",
  "Ahamove",
  "Grab",
];
/** Nhãn trạng thái tài khoản hãng. */
export const CARRIER_STATUS: Readonly<Record<CarrierAccount["status"], { text: string; hue: Hue }>> = {
  draft: { text: "Chưa kiểm tra", hue: "gray" },
  checking: { text: "Đang kiểm tra", hue: "amber" },
  active: { text: "Đã kết nối", hue: "green" },
  auth_failed: { text: "Sai khóa", hue: "red" },
  paused: { text: "Tạm dừng", hue: "orange" },
  revoked: { text: "Đã ngắt", hue: "gray" },
  disabled: { text: "Đã ngắt", hue: "gray" },
};
