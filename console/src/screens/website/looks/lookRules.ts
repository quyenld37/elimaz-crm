// Luật thuần của màn Bộ phối. Hiện/ẩn và lý do do máy chủ tính (previewLooks); máy chủ kiểm lại mọi giới hạn.
import type { Look, LookPhoto, LookProductRef, LookStatus } from "../../../api";
import { foldText } from "../../../shared/foldText";

export const MAX_LOOKS = 500;
export const MAX_HOME = 6;
export const MAX_ITEMS = 3;
export const MAX_CATEGORIES = 6;
export const NAME_MAX = 28;
export const TITLE_MAX = 60;
export const HEADLINE_MAX = 90;
export const STORY_MAX = 220;
export const SIZE_MAX = 6;
const HEIGHT_MIN = 130;
const HEIGHT_MAX = 200;

const percent = (at: number, size: number) =>
  size <= 0 ? 50 : Math.round(Math.min(100, Math.max(0, (at / size) * 100)) * 100) / 100;
/** Chỗ bấm trên ảnh thành phần trăm, nên ảnh to nhỏ thế nào chấm vẫn đúng chỗ. */
export function dotAt(
  e: { clientX: number; clientY: number },
  rect: { left: number; top: number; width: number; height: number },
): { x: number; y: number } {
  return { x: percent(e.clientX - rect.left, rect.width), y: percent(e.clientY - rect.top, rect.height) };
}

const homeOf = (ls: readonly Look[]) => ls.filter((l) => l.onHome);
export const canGoHome = (ls: readonly Look[]) => homeOf(ls).length < MAX_HOME;

/** Bật thì đứng cuối trang chủ; đã đủ 6 thì giữ nguyên. */
export function setHome(ls: readonly Look[], id: string, onHome: boolean): readonly Look[] {
  const look = ls.find((l) => l.id === id);
  if (look === undefined || look.onHome === onHome || (onHome && !canGoHome(ls))) return ls;
  if (!onHome) return ls.map((l) => (l.id === id ? { ...l, onHome } : l));
  const rest = ls.filter((l) => l.id !== id);
  const at = rest.findLastIndex((l) => l.onHome) + 1;
  return [...rest.slice(0, at), { ...look, onHome }, ...rest.slice(at)];
}

/** Đổi chỗ với bộ trang chủ đứng liền trước (-1) hay liền sau (1). */
export function moveHome(ls: readonly Look[], id: string, dir: -1 | 1): readonly Look[] {
  const home = homeOf(ls);
  const from = home.findIndex((l) => l.id === id);
  const [a, b] = [home[from], home[from + dir]];
  if (a === undefined || b === undefined) return ls;
  return ls.map((l) => (l === a ? b : l === b ? a : l));
}

export const newLook = (id: string): Look => ({ id, onHome: false, name: "", photoFileId: "", items: [] });
/** Bộ vừa thêm mà chưa điền gì: đóng ô soạn thì bỏ luôn. */
export const isBlank = (l: Look) => same(l, newLook(l.id));

export type LookField = "items" | "photo" | "name" | "height" | "window";
export function lookErrors(l: Look): Partial<Record<LookField, string>> {
  const e: Partial<Record<LookField, string>> = {};
  if (l.items.length === 0 || l.items.length > MAX_ITEMS) e.items = "Chọn 1 đến 3 sản phẩm";
  if (l.photoFileId === "") e.photo = "Chọn ảnh";
  if (l.name.trim() === "") e.name = "Đặt tên bộ phối";
  if (l.modelHeightCm !== undefined && (l.modelHeightCm < HEIGHT_MIN || l.modelHeightCm > HEIGHT_MAX))
    e.height = `Chiều cao từ ${String(HEIGHT_MIN)} đến ${String(HEIGHT_MAX)} cm`;
  if (l.startsAt !== undefined && l.endsAt !== undefined && Date.parse(l.endsAt) <= Date.parse(l.startsAt))
    e.window = "Giờ kết thúc phải sau giờ bắt đầu";
  return e;
}

/** Vì sao chưa lưu được cả danh sách; null: lưu được. */
export function blockReason(ls: readonly Look[]): string | null {
  const home = homeOf(ls).length;
  if (home > MAX_HOME)
    return `Trang chủ đang có ${String(home)} bộ, tối đa ${String(MAX_HOME)}. Bỏ bớt rồi mới lưu được.`;
  if (ls.length > MAX_LOOKS)
    return `Đang có ${String(ls.length)} bộ phối, tối đa ${String(MAX_LOOKS)}. Xóa bớt rồi mới lưu được.`;
  for (const l of ls) {
    const lack = Object.values(lookErrors(l))[0];
    if (lack !== undefined) return `Bộ "${l.name.trim() === "" ? "chưa đặt tên" : l.name}" chưa đủ: ${lack}.`;
  }
  return null;
}

const filled = (s: string | undefined): s is string => s !== undefined && s.trim() !== "";
/** Thân gửi máy chủ: bỏ ô chữ để trống. */
export function toRequest(l: Look): Look {
  return {
    id: l.id,
    onHome: l.onHome,
    name: l.name,
    ...(filled(l.title) ? { title: l.title } : {}),
    ...(filled(l.headline) ? { headline: l.headline } : {}),
    ...(filled(l.story) ? { story: l.story } : {}),
    photoFileId: l.photoFileId,
    ...(l.categoryIds === undefined || l.categoryIds.length === 0 ? {} : { categoryIds: l.categoryIds }),
    ...(l.modelHeightCm === undefined ? {} : { modelHeightCm: l.modelHeightCm }),
    ...(filled(l.modelSize) ? { modelSize: l.modelSize } : {}),
    ...(l.startsAt === undefined ? {} : { startsAt: l.startsAt }),
    ...(l.endsAt === undefined ? {} : { endsAt: l.endsAt }),
    items: l.items.map((i) => ({
      productId: i.productId,
      ...(filled(i.color) ? { color: i.color } : {}),
      x: i.x,
      y: i.y,
    })),
  };
}
export const same = (a: Look, b: Look) => JSON.stringify(toRequest(a)) === JSON.stringify(toRequest(b));

/** Tìm theo tên bộ, tên và mã sản phẩm, không phân biệt dấu. */
export function searchLooks(
  ls: readonly Look[],
  q: string,
  product: (id: string) => Pick<LookProductRef, "code" | "name"> | undefined,
): readonly Look[] {
  const words = foldText(q)
    .split(/\s+/u)
    .filter((w) => w !== "");
  if (words.length === 0) return ls;
  return ls.filter((l) => {
    const of = l.items.map((i) => product(i.productId));
    const hay = foldText([l.name, l.title ?? "", ...of.flatMap((p) => [p?.code ?? "", p?.name ?? ""])].join(" "));
    return words.every((w) => hay.includes(w));
  });
}

/** Vì sao bộ không hiện ở trang chủ, kèm tên món gây ra. */
export function hiddenText(s: LookStatus, nameOf: (id: string) => string | undefined): string {
  const item = s.productId === undefined ? "" : `: ${nameOf(s.productId) ?? "món đã xóa"}`;
  switch (s.reason) {
    case "scheduled":
      return "Chưa tới giờ hiện";
    case "expired":
      return "Đã hết thời gian hiện";
    case "product-missing":
      return `Món không còn bán${item}`;
    case "sold-out":
      return `Món hết hàng${item}`;
    case "photo-missing":
      return "Ảnh không còn dùng được";
    case "disabled":
    case undefined:
      return "Không ở trang chủ";
  }
}

/** Đường ảnh vừa với chỗ hiện: bản nhỏ nhất rộng từ `width`, không có thì bản to nhất. */
export function photoUrl(p: LookPhoto | undefined, width: number): string | undefined {
  const by = [...(p?.variants ?? [])].sort((a, b) => a.width - b.width);
  return (by.find((v) => v.width >= width) ?? by.at(-1))?.url;
}
