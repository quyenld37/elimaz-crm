import type { ColumnSpec } from "../../shared/khung";

export type CampaignColumnId = "name" | "percent" | "scope" | "place" | "period" | "revenue" | "status";
export const CAMPAIGN_COLUMNS_KEY = "crm.chien-dich.cot";
export const CAMPAIGN_COLUMNS: readonly ColumnSpec<CampaignColumnId>[] = [
  { id: "name", label: "Tên", width: 220, flex: true, locked: true },
  { id: "percent", label: "Giảm", width: 72 },
  { id: "scope", label: "Áp cho", width: 190 },
  { id: "place", label: "Nơi áp", width: 150 },
  { id: "period", label: "Thời gian", width: 150 },
  { id: "revenue", label: "Doanh thu đơn đã giao", width: 136 },
  { id: "status", label: "Trạng thái", width: 170, locked: true, pin: "end" },
];
export const NARROW_HIDDEN: readonly CampaignColumnId[] = ["place"];
