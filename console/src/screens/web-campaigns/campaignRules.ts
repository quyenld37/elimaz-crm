// Luật của màn Chiến dịch giảm giá: nút theo trạng thái, kiểm form, dựng thân gửi. Trạng thái và giá do máy chủ tính.
import type {
  CampaignTarget,
  WebCampaign,
  WebCampaignAppliesTo,
  WebCampaignInput,
  WebCampaignPreviewCounts,
  WebCampaignScope,
  WebCampaignStatus,
} from "../../api";
import { formatCount } from "../../shared/khung";

export const NAME_MAX = 120;
export const TARGET_MAX = 30;
export const REASON_MAX = 300;

export type CampaignTab = "all" | WebCampaignStatus;
export const STATUS_TEXT: Readonly<Record<WebCampaignStatus, string>> = {
  draft: "Nháp",
  paused: "Tạm dừng",
  scheduled: "Sắp chạy",
  active: "Đang chạy",
  ended: "Đã kết thúc",
};
export const TABS: readonly { key: CampaignTab; text: string }[] = [
  { key: "all", text: "Tất cả" },
  { key: "active", text: STATUS_TEXT.active },
  { key: "scheduled", text: STATUS_TEXT.scheduled },
  { key: "draft", text: STATUS_TEXT.draft },
  { key: "paused", text: STATUS_TEXT.paused },
  { key: "ended", text: STATUS_TEXT.ended },
];
export const PLACE_TEXT: Readonly<Record<WebCampaignAppliesTo, string>> = {
  web: "Chỉ website",
  all_orders: "Website và đơn nhân viên lên",
};

/** preview: mở hộp xem trước, từ đó mới bật được. */
export type RowAction = "edit" | "preview" | "pause" | "copy" | "delete";
export function rowActions(status: WebCampaignStatus): readonly RowAction[] {
  if (status === "draft" || status === "paused") return ["edit", "preview", "delete"];
  return status === "ended" ? ["pause"] : ["copy", "pause"];
}

/** "Mọi sản phẩm", "3 sản phẩm", "Áo sơ mi, Đầm"; danh mục chưa đọc được tên thì ghi số. */
export function scopeText(c: Pick<WebCampaign, "scope" | "targetIds">, names: ReadonlyMap<string, string>): string {
  if (c.scope === "all") return "Mọi sản phẩm";
  if (c.scope === "products") return `${formatCount(c.targetIds.length)} sản phẩm`;
  const known = c.targetIds.flatMap((id) => names.get(id) ?? []);
  return known.length === c.targetIds.length ? known.join(", ") : `${formatCount(c.targetIds.length)} danh mục`;
}

const VN = 7 * 3_600_000;
/** Ngày, giờ Việt Nam → mốc gửi máy chủ; chưa chọn ngày: null. */
export const vnMoment = (day: string, time: string): string | null =>
  day === "" ? null : new Date(Date.parse(`${day}T${time}:00+07:00`)).toISOString();
const vnLocal = (iso: string) => new Date(Date.parse(iso) + VN).toISOString();

/** Vì sao chưa bật được; null: bật được. `seen`: số của lần xem trước vừa rồi. */
export function enableBlock(
  c: Pick<WebCampaign, "revision" | "endsAt">,
  seen: WebCampaignPreviewCounts | null,
  now: number,
): string | null {
  if (Date.parse(c.endsAt) <= now) return "Giờ kết thúc đã qua. Sửa thời gian rồi mới bật được.";
  if (seen?.revision !== c.revision) return "Xem trước giá rồi mới bật được.";
  return seen.modelCount === 0 ? "Chiến dịch không có sản phẩm nào đang bán, chưa bật được." : null;
}

export interface CampaignDraft {
  name: string;
  percent: string;
  scope: WebCampaignScope;
  targets: readonly CampaignTarget[];
  appliesTo: WebCampaignAppliesTo;
  allowCoupon: boolean;
  clearance: boolean;
  fromDay: string;
  fromTime: string;
  toDay: string;
  toTime: string;
}
export const EMPTY_CAMPAIGN: CampaignDraft = {
  name: "",
  percent: "",
  scope: "categories",
  targets: [],
  appliesTo: "web",
  allowCoupon: false,
  clearance: false,
  fromDay: "",
  fromTime: "00:00",
  toDay: "",
  toTime: "23:59",
};

export function draftOf(c: WebCampaign, targets: readonly CampaignTarget[]): CampaignDraft {
  const [from, to] = [vnLocal(c.startsAt), vnLocal(c.endsAt)];
  return {
    name: c.name,
    percent: String(c.percent),
    scope: c.scope,
    targets,
    appliesTo: c.appliesTo,
    allowCoupon: c.allowCoupon,
    clearance: c.clearance,
    fromDay: from.slice(0, 10),
    fromTime: from.slice(11, 16),
    toDay: to.slice(0, 10),
    toTime: to.slice(11, 16),
  };
}

/** Đích đã lưu, đủ và đúng thứ tự; mục máy chủ không còn trả tên vẫn hiện để người dùng bỏ. */
export function savedTargets(c: WebCampaign): CampaignTarget[] {
  const byId = new Map((c.targets ?? []).map((t) => [t.id, t]));
  return c.targetIds.map((id) => byId.get(id) ?? { id, code: "", name: "Mục không còn trong shop" });
}

export type DraftErrors = Partial<Record<"name" | "percent" | "targets" | "from" | "to", string>>;

/** `cap`: mức giảm cao nhất của shop; chưa đọc được thì máy chủ kiểm. */
export function draftErrors(d: CampaignDraft, cap: number | undefined): DraftErrors {
  const e: DraftErrors = {};
  const name = d.name.trim();
  if (name === "") e.name = "Nhập tên chiến dịch";
  else if (Array.from(name).length > NAME_MAX) e.name = `Tên tối đa ${String(NAME_MAX)} ký tự`;
  const percent = /^\d{1,2}$/u.test(d.percent.trim()) ? Number(d.percent) : 0;
  if (percent < 1) e.percent = "Nhập số nguyên từ 1 đến 99";
  else if (cap !== undefined && percent > cap) e.percent = `Shop đang cho giảm tối đa ${String(cap)}%`;
  if (d.scope !== "all") {
    if (d.targets.length === 0)
      e.targets = d.scope === "products" ? "Chọn ít nhất một sản phẩm" : "Chọn ít nhất một danh mục";
    else if (d.targets.length > TARGET_MAX) e.targets = `Chọn tối đa ${String(TARGET_MAX)} mục`;
  }
  const from = vnMoment(d.fromDay, d.fromTime);
  const to = vnMoment(d.toDay, d.toTime);
  if (from === null) e.from = "Chọn ngày bắt đầu";
  if (to === null) e.to = "Chọn ngày kết thúc";
  else if (from !== null && to <= from) e.to = "Phải sau lúc bắt đầu";
  return e;
}

/** Thân gửi của form đã hết lỗi. */
export const toInput = (d: CampaignDraft): WebCampaignInput => ({
  name: d.name.trim(),
  percent: Number(d.percent),
  scope: d.scope,
  targetIds: d.scope === "all" ? [] : d.targets.map((t) => t.id),
  allowCoupon: d.allowCoupon,
  clearance: d.clearance,
  appliesTo: d.appliesTo,
  startsAt: vnMoment(d.fromDay, d.fromTime) ?? "",
  endsAt: vnMoment(d.toDay, d.toTime) ?? "",
});
