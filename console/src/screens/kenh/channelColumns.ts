// Các cột của bảng Kênh kết nối (máy tính).
import type { ColumnSpec } from "../../shared/khung";

export const CHANNEL_COLUMNS_KEY = "crm.kenh-ket-noi.cot";

export type ChannelColumnId = "name" | "platform" | "status" | "mode" | "checked";

export const CHANNEL_COLUMNS: readonly ColumnSpec<ChannelColumnId>[] = [
  { id: "name", label: "Trang", width: 240, flex: true, locked: true },
  { id: "platform", label: "Nền tảng", width: 120 },
  { id: "status", label: "Trạng thái", width: 152, locked: true },
  { id: "mode", label: "Chế độ gửi", width: 144, locked: true },
  { id: "checked", label: "Kiểm lần cuối", width: 152 },
];
