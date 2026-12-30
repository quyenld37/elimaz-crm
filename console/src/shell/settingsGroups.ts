// Mục lục trang Cài đặt (docs/plan/cai-dat.md, việc 1 và bảng "Từng mục của Nhanh"). Đây là chỗ duy nhất xếp mục:
// mục có path mở một màn (hiện theo quyền của màn đó), mục không có path là mục khóa. Trong nhóm, mục mở được đứng
// trước. Thêm màn cài đặt mới thì thêm một dòng ở đây (settingsGroups.test.ts đòi).
import { canSee, hasPermission, type Screen } from "../app/nav";
import type { Grant } from "../api";

export interface SettingsItem {
  label: string;
  desc: string;
  /** Không có: mục khóa, chưa làm. */
  path?: string;
}

export const SETTINGS_GROUPS: readonly {
  title: string;
  items: readonly SettingsItem[];
  /** Nhóm có mục mở được nhưng người đổi cài đặt của shop vẫn thấy các mục khóa dù không mở được mục nào. */
  keepLocked?: true;
}[] = [
  {
    title: "Nhân viên",
    items: [
      { label: "Nhân viên", path: "/nhan-vien", desc: "Thêm, khóa nhân viên, gán quyền." },
      { label: "Phân quyền nhóm", path: "/vai-tro", desc: "Bộ quyền của từng nhóm." },
      { label: "Phòng ban", desc: "Chia nhân viên theo phòng ban." },
      { label: "Log profile", desc: "Lịch sử đăng nhập của nhân viên." },
    ],
  },
  {
    title: "Bán hàng",
    items: [
      { label: "Đơn hàng và vận chuyển", path: "/cai-dat/don", desc: "Nối SPX, phí ship báo khách." },
      { label: "Nguồn đơn hàng", path: "/cai-dat/nguon-don", desc: "Thêm, đổi tên, ẩn nguồn đơn." },
      { label: "Bán hàng và xuất nhập kho", desc: "Chặn bán âm, trả hàng, sửa phiếu kho." },
      { label: "Tự gửi hãng", desc: "Đơn đủ điều kiện tự tạo vận đơn." },
      { label: "Khuyến mại vận chuyển", desc: "Mã giảm phí của hãng." },
      { label: "Tài khoản ngân hàng nhận COD", desc: "Nơi hãng chuyển tiền thu hộ." },
      { label: "Hóa đơn phí vận chuyển", desc: "Thông tin xuất hóa đơn." },
      { label: "Cửa hàng", desc: "Thêm, đổi tên, đóng kho." },
    ],
  },
  {
    title: "Mẫu in",
    items: [{ label: "Mẫu in", path: "/cai-dat/mau-in", desc: "Sửa phiếu gửi hàng, nhãn đơn, phiếu trả hàng." }],
  },
  {
    title: "Hộp chat",
    items: [
      { label: "Hộp chat", path: "/settings/inbox", desc: "Mẫu trả lời, nhãn hội thoại, tự động." },
      {
        label: "Kênh kết nối",
        path: "/settings/channels",
        desc: "Page Facebook, Zalo: kiểm tra kết nối, bật gửi thật.",
      },
    ],
  },
  {
    title: "Kết nối",
    keepLocked: true,
    items: [
      { label: "Tài khoản ngân hàng", path: "/cai-dat/thanh-toan", desc: "Nhận chuyển khoản QR qua SePay." },
      { label: "Zalo", desc: "Gửi tin mẫu cho khách." },
      { label: "Email", desc: "Máy chủ gửi thư." },
      { label: "SMS", desc: "Gửi tin nhắn cho khách." },
      { label: "MoMo", desc: "Thanh toán qua ví MoMo." },
    ],
  },
  {
    title: "Hệ thống",
    items: [
      { label: "Cài đặt chung", path: "/cai-dat/chung", desc: "Thông tin shop, địa chỉ lấy hàng của kho." },
      { label: "Sức khỏe hệ thống", path: "/suc-khoe", desc: "Tiến trình, hàng đợi, sao lưu, cảnh báo." },
      { label: "Sự kiện lỗi", path: "/he-thong/su-kien-loi", desc: "Các loại lỗi nhiều nhất trong 24 giờ." },
      { label: "Tệp bị mất", path: "/he-thong/tep-bi-mat", desc: "Tệp có trong CRM nhưng kho tệp không còn." },
      { label: "Nhật ký thao tác", desc: "Ai làm gì, lúc nào, đổi trường nào." },
      { label: "Việc nền lỗi", desc: "Việc chạy nền hỏng, chạy lại." },
      { label: "Cài đặt nhãn", desc: "Tên và thứ tự nhãn." },
      { label: "Chi nhánh", desc: "Danh sách chi nhánh." },
      { label: "Đại lý", desc: "Địa chỉ, giờ mở cửa của đại lý." },
      { label: "Hạn sử dụng", desc: "Theo dõi lô theo hạn dùng." },
      { label: "Nhập từ excel", desc: "Nhập dữ liệu từ tệp, một chỗ." },
      { label: "Business Tools", desc: "Công cụ thêm của Nhanh." },
    ],
  },
];

/** Nhóm toàn mục khóa (không có quyền của màn nào để theo), và nhóm keepLocked, chỉ hiện cho người đổi được cài đặt của shop. */
const LOCKED_ONLY_PERMISSION = "order.settings.manage";

export interface SettingsSection {
  title: string;
  items: SettingsItem[];
}

/**
 * Trang Cài đặt theo quyền: mục thiếu quyền (hay chưa có màn) bị ẩn. Mục khóa đi theo nhóm: chỉ hiện khi người xem mở
 * được ít nhất một mục của nhóm (hay theo keepLocked); nhóm không còn gì thì bỏ cả tiêu đề.
 */
export function groupSettings(screens: readonly Screen[], grants: readonly Grant[]): SettingsSection[] {
  const open = new Set(screens.filter((s) => canSee(grants, s)).map((s) => s.path));
  const settings = hasPermission(grants, LOCKED_ONLY_PERMISSION);
  return SETTINGS_GROUPS.flatMap(({ title, items, keepLocked }) => {
    const shown = items.filter((i) => i.path === undefined || open.has(i.path));
    const visible = items.some((i) => i.path !== undefined)
      ? shown.some((i) => i.path !== undefined) || (keepLocked === true && settings)
      : settings;
    return visible ? [{ title, items: shown }] : [];
  });
}
