// Bảng tích giả đang sống trong dev server: một nguồn cho cả tab Phân quyền nhóm và bốn tài khoản giả, nên tích một ô
// cho Thủ kho rồi mở ?as=thukho là thấy nút hiện ra. Khởi động lại dev server thì về mặc định.
import { SEED_ROWS } from "./matrixData.ts";
import { ROLES } from "./matrixKeys.ts";

export interface GroupState {
  key: string;
  name: string;
  version: number;
  ticked: Set<string>;
  hasColumn: boolean;
}

export const defaultTicks = (role: string) =>
  new Set(SEED_ROWS.filter((r) => r.defaultFor.includes(role)).map((r) => r.id));

const column = (key: string, name: string, hasColumn: boolean): GroupState => ({
  key,
  name,
  version: 1,
  ticked: defaultTicks(key),
  hasColumn,
});

export const groups: GroupState[] = [
  ...ROLES.map(([key, name]) => column(key, name, true)),
  column("shipper", "Nhân viên vận chuyển", false),
];

export const groupOf = (key: string) => groups.find((g) => g.key === key);

/** Hợp khóa chính và khóa kèm của các dòng đang tích, thêm quyền ai cũng có. */
export function permissionsOf(ticked: ReadonlySet<string>): string[] {
  const keys = SEED_ROWS.filter((r) => ticked.has(r.id)).flatMap((r) =>
    r.key === undefined ? [] : [r.key, ...(r.with ?? [])],
  );
  return [...new Set(["realtime.subscribe", ...keys])];
}

/** Mọi khóa của bảng: tài khoản chủ có hết, kể cả khóa hợp đồng chưa khai. */
export const ALL_KEYS = permissionsOf(new Set(SEED_ROWS.map((r) => r.id)));

/** userId của /me giả (chủ shop) và của 26 nhân viên giả. */
export const OWNER_ID = "0195f3b2-0000-7000-8000-000000000001";
export const staffIdOf = (n: number) =>
  n === 0 ? OWNER_ID : `0195f3b2-0040-7000-8000-${n.toString(16).padStart(12, "0")}`;

/** Tài khoản giả ?as= là người nào trong danh sách nhân viên. */
export const ACCOUNT_STAFF = {
  chu: OWNER_ID,
  thukho: staffIdOf(1),
  rieng: staffIdOf(2),
  giamdoc: staffIdOf(11),
  banhang: staffIdOf(10),
} as const;

/** Quyền riêng đang lưu, theo người; không có mặt là theo nhóm. */
export const ownTicks = new Map<string, Set<string>>([
  [ACCOUNT_STAFF.rieng, new Set(SEED_ROWS.filter((r) => r.key === "order.read").map((r) => r.id))],
  // Cột Nhân viên bán hàng không tích "Danh sách đơn đặt hàng": người ?as=banhang được tích riêng bộ của Thủ kho, như
  // tài khoản [TEST] lúc bật thử công tắc trên Nhanh.
  [ACCOUNT_STAFF.banhang, defaultTicks("stock_keeper")],
  [staffIdOf(6), defaultTicks("cs")],
  [staffIdOf(23), defaultTicks("cashier")],
]);
