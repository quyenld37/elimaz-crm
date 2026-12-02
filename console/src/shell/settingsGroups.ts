// Mục lục trang Cài đặt chia 5 nhóm (H2, docs/mockups/ux-2911/nhom-he-thong.html mục 2). Màn tự khai path và nhóm cũ
// trong route.tsx; bảng ở đây chỉ xếp chúng vào nhóm của trang Cài đặt, nên màn cài đặt mới chưa có tên trong bảng vẫn
// có chỗ (theo nhóm cũ của màn) thay vì mất khỏi mục lục. "Bộ component" là trang kỹ thuật, tách xuống đáy (H4).
import type { Screen } from "../app/nav";

export const SETTINGS_GROUPS = ["Bán hàng", "Hộp chat", "Website", "Người và quyền", "Hệ thống"] as const;
export type SettingsGroup = (typeof SETTINGS_GROUPS)[number];

/** Trang kỹ thuật, không phải việc của chủ shop: xuống đáy mục lục, không có thẻ ở trang Tất cả cài đặt (H4). */
export const TECH_PATH = "/bo-component";

/** Thứ tự trong nhóm theo mockup; màn không có trong bảng đứng sau, giữ thứ tự cũ. */
const ORDER: readonly string[] = [
  "/cai-dat/don",
  "/settings/auto-dispatch",
  "/settings/carriers",
  "/settings/fulfillment",
  "/settings/channels",
  "/settings/inbox",
  "/settings/tags",
  "/settings/templates",
  "/website/khoa-dich-vu",
  "/nhan-vien",
  "/vai-tro",
  "/nhat-ky-thao-tac",
  "/suc-khoe",
  "/he-thong/su-kien-loi",
  "/he-thong/viec-nen",
  "/he-thong/tep-bi-mat",
];

const GROUP_OF_PATH: Readonly<Record<string, SettingsGroup>> = {
  "/nhan-vien": "Người và quyền",
  "/vai-tro": "Người và quyền",
  "/nhat-ky-thao-tac": "Người và quyền",
  "/website/khoa-dich-vu": "Website",
};

const GROUP_OF_SCREEN_GROUP: Partial<Record<Screen["group"], SettingsGroup>> = {
  "Đơn hàng": "Bán hàng",
  "Vận chuyển": "Bán hàng",
  "Hộp chat": "Hộp chat",
  Website: "Website",
  "Quản trị": "Người và quyền",
  "Hệ thống": "Hệ thống",
};

/** Mô tả một câu trên thẻ của trang Tất cả cài đặt (H5). */
export const SETTINGS_DESC: Readonly<Record<string, string>> = {
  "/cai-dat/don": "Giữ đơn nháp, khoảng tìm đơn trùng, mức giảm cần duyệt, nguồn đơn.",
  "/settings/auto-dispatch": "Đơn đủ điều kiện tự tạo vận đơn, chọn hãng theo luật.",
  "/settings/carriers": "Tài khoản Viettel Post, GHN, SPX… và trạng thái kết nối.",
  "/settings/fulfillment": "Hãng mặc định, khối lượng, phí, cho xem hàng.",
  "/settings/channels": "Page Facebook, Zalo: kết nối, bật gửi thật.",
  "/settings/inbox": "Nhãn hội thoại, mẫu trả lời, tự động.",
  "/settings/tags": "Nhãn để phân loại hội thoại.",
  "/settings/templates": "Câu trả lời soạn sẵn cho hộp chat.",
  "/website/khoa-dich-vu": "Khóa để website gọi vào CRM.",
  "/nhan-vien": "Thêm, khóa nhân viên và gán vai trò.",
  "/vai-tro": "Bộ quyền của từng vai trò.",
  "/nhat-ky-thao-tac": "Ai làm gì, lúc nào, đổi trường nào.",
  "/suc-khoe": "Tiến trình, hàng đợi, sao lưu, cảnh báo.",
  "/he-thong/su-kien-loi": "Các loại lỗi nhiều nhất trong 24 giờ.",
  "/he-thong/viec-nen": "Việc chạy nền hỏng hoặc không chắc đã gửi.",
  "/he-thong/tep-bi-mat": "Tệp có trong CRM nhưng kho tệp không còn.",
};

export function settingsGroupOf(s: Screen): SettingsGroup {
  return GROUP_OF_PATH[s.path] ?? GROUP_OF_SCREEN_GROUP[s.group] ?? "Bán hàng";
}

export interface SettingsSection {
  group: SettingsGroup;
  items: Screen[];
}

const rank = (path: string) => {
  const i = ORDER.indexOf(path);
  return i < 0 ? ORDER.length : i;
};

/** Màn cài đặt chia theo nhóm (nhóm rỗng bỏ cả tiêu đề) và màn kỹ thuật tách riêng (H2, H4). */
export function groupSettings(items: readonly Screen[]): { sections: SettingsSection[]; tech: Screen[] } {
  const tech = items.filter((s) => s.path === TECH_PATH);
  const rest = items.filter((s) => s.path !== TECH_PATH);
  const sections = SETTINGS_GROUPS.map((group) => ({
    group,
    items: rest
      .filter((s) => settingsGroupOf(s) === group)
      .map((s, i) => ({ s, i }))
      .sort((a, b) => rank(a.s.path) - rank(b.s.path) || a.i - b.i)
      .map((x) => x.s),
  })).filter((sec) => sec.items.length > 0);
  return { sections, tech };
}
