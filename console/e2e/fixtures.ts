// Fixture chung của test trình duyệt (kế hoạch M1 Task 48).
//
// `apiGuard` (tự bật cho mọi test): mọi yêu cầu /api/** và /health/** chưa được khai bị trả 501 và làm test đỏ, kể cả
// spec quên dùng `api` (không lặng lẽ đi qua proxy của Vite tới API dev). Chỉ tắt khi CRM_E2E_REAL_API=1: spec chạy với
// API dev thật (4197, dữ liệu seed-dev); đường đó còn cần thẻ Cloudflare Access cho máy dev (docs/tasks/task-48.md,
// "Việc phát hiện thêm").
// `api`: API giả bằng page.route, đúng kiểu của client sinh (src/api/types.gen.ts).
import { test as base, expect, type Locator, type Page, type Route } from "@playwright/test";
import type { Balance, BalanceCounts, Grant, Me } from "../src/api";

/** Laptop của chủ shop và điện thoại (mockup M1). */
/** Menu trái (Sidebar shadcn): cột trái ở máy tính, khung trượt (Sheet) ở điện thoại. */
export const SIDE = '[data-sidebar="sidebar"]';

export const DESKTOP = { width: 1512, height: 767 } as const;
export const PHONE = { width: 390, height: 844 } as const;

export interface FakeApi {
  /** API sống: /health/live 200, /api/v1/me trả `me`, luồng realtime mở và im (không băng báo). */
  live(me?: Partial<Me>): Promise<void>;
  /**
   * Sản phẩm, danh mục, nhãn, kho rỗng (listProducts, listCategories, listTags, listWarehouses). Người có
   * catalog.read mở "/" là vào Danh sách sản phẩm (màn đầu tiên của menu, Task 50; người có inventory.read thì màn đọc
   * thêm danh sách kho cho cột "Có thể bán"), nên spec của khung khai đường này.
   */
  catalog(): Promise<void>;
  /** API tắt: mọi yêu cầu tới /health và /api lỗi mạng. */
  down(): Promise<void>;
  /** Khai thêm một đường (ghi đè đường cùng mẫu đã khai). */
  on(pattern: string | RegExp, handler: (route: Route) => Promise<void> | void): Promise<void>;
  /** Yêu cầu tới API chưa được khai. */
  readonly unexpected: string[];
}

export const OWNER_GRANTS: Grant[] = ["realtime.subscribe", "catalog.read", "inventory.read"].map((permission) => ({
  permission,
  scope: { type: "all", id: "" },
}));

// Chỉ đường của API (/api/…, /health/…), không bắt tệp mã do Vite phục vụ như /src/api/client.gen.ts.
const isApi = (url: URL) => /^\/(api|health)\//.test(url.pathname);

/** Trả thân JSON với mã HTTP cho một đường của API giả. */
export const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

/** Danh sách có trang sau: trang đầu trả `items` kèm nextCursor; trang có `cursor` trả rỗng (bảng tự lấy tiếp không lặp dòng). */
export const jsonFirstPage = (route: Route, items: unknown[]) =>
  json(
    route,
    200,
    new URL(route.request().url()).searchParams.has("cursor") ? { items: [] } : { items, nextCursor: "c2" },
  );

/** Nhật ký yêu cầu ghi của API giả có trạng thái, và lỗi trả cho lần ghi kế tiếp (mã HTTP, mã lỗi). */
export interface WriteLog {
  writes: { method: string; path: string; key: string | null; body: unknown }[];
  failNext: { status: number; code: string } | null;
}

/** record: ghi yêu cầu vào log.writes, trả thân; fail: trả log.failNext (một lần) nếu có. */
export function writeRecorder(log: WriteLog) {
  return {
    record: (r: Route): unknown => {
      const req = r.request();
      const body: unknown = req.postData() === null ? null : req.postDataJSON();
      log.writes.push({
        method: req.method(),
        path: new URL(req.url()).pathname,
        key: req.headers()["idempotency-key"] ?? null,
        body,
      });
      return body;
    },
    fail: async (r: Route): Promise<boolean> => {
      const f = log.failNext;
      if (f === null) return false;
      log.failNext = null;
      await json(r, f.status, { error: f.code, request_id: "e2e" });
      return true;
    },
  };
}

/** Trang không cuộn ngang (khung hẹp 390, 360). */
/** Số tóm tắt tồn của cả kho như máy chủ (countBalances; Sắp hết: có thể bán 1–2), tính từ dữ liệu giả của spec. */
export function balanceCountsOf(items: readonly Balance[]): BalanceCounts {
  const pos = items.filter((b) => b.available > 0);
  return {
    variants: items.length,
    availableUnits: pos.reduce((n, b) => n + b.available, 0),
    availableVariants: pos.length,
    heldUnits: items.reduce((n, b) => n + b.held, 0),
    lowStock: items.filter((b) => b.available > 0 && b.available <= 2).length,
    outOfStock: items.filter((b) => b.available === 0).length,
    shortage: items.filter((b) => b.available < 0).length,
  };
}

export async function noHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

/** Danh sách đang mở của ô chọn shadcn (Radix Select, Base UI Combobox): mỗi lúc chỉ mở một. */
const openList = (page: Page): Locator => page.getByRole("listbox").last();

/**
 * Chọn mục của ô chọn ui/Select hay ui/Combobox (Task 704: không còn <select> gốc): bấm mở, rồi bấm mục có
 * `data-value` đúng `value`, hoặc mục tên `label`.
 */
export async function pick(trigger: Locator, choice: string | { label: string }): Promise<void> {
  await trigger.click();
  const list = openList(trigger.page());
  const item =
    typeof choice === "string"
      ? list.locator(`[role="option"][data-value="${choice}"]`)
      : list.getByRole("option", { name: choice.label, exact: true });
  await item.click();
}

/** Tên các mục của ô chọn (mở, đọc, đóng bằng Esc). */
export async function optionNames(trigger: Locator): Promise<string[]> {
  const page = trigger.page();
  await trigger.click();
  const options = openList(page).getByRole("option");
  await options.first().waitFor();
  const names = await options.allTextContents();
  await page.keyboard.press("Escape");
  return names.map((n) => n.trim());
}

/** Màn sửa mẫu đọc danh sách kho cho ô tồn (inventory.read): khai không kho nào, nên màn không gọi tồn. */
export const noWarehouses = (api: FakeApi) => api.on("**/api/v1/inventory/warehouses", (r) => json(r, 200, []));

const realApi = process.env.CRM_E2E_REAL_API === "1";

export const test = base.extend<{ apiGuard: string[]; api: FakeApi }>({
  apiGuard: [
    async ({ page }, provide) => {
      const unexpected: string[] = [];
      if (!realApi) {
        // Đăng ký trước nên được gọi sau cùng (Playwright gọi route khai sau trước): chỉ bắt đường chưa khai.
        await page.route(isApi, async (route) => {
          unexpected.push(`${route.request().method()} ${new URL(route.request().url()).pathname}`);
          await json(route, 501, { error: "not_implemented", request_id: "e2e" });
        });
      }
      await provide(unexpected);
      expect(unexpected, "yêu cầu tới API chưa khai trong test").toEqual([]);
    },
    { auto: true },
  ],
  api: async ({ page, apiGuard }, provide) => {
    if (realApi) throw new Error("CRM_E2E_REAL_API=1: spec này dùng API giả, chạy không đặt biến đó");
    const unexpected = apiGuard;
    const api: FakeApi = {
      unexpected,
      async live(me) {
        const body: Me = {
          userId: "0195f3b2-0000-7000-8000-000000000001",
          email: "lan@elimaz.vn",
          grants: OWNER_GRANTS,
          ...me,
        };
        // Số đếm menu mà khung gọi ở mọi màn: rỗng hợp lệ. Khai TRƯỚC route của spec nên spec cần số khác thì khai đè.
        await page.route(/\/api\/v1\/shipments\/review(\?|$)/, (r) =>
          json(r, 200, {
            items: [],
            counts: { carrierCancelled: 0, review: 0, stuck: 0, callbacksOpen: 0, callbacksOverdue: 0, inDoubt: 0 },
          }),
        );
        await page.route(/\/api\/v1\/fulfillment-dispatch-reviews(\?|$)/, (r) =>
          json(r, 200, { items: [], counts: { total: 0, customer: 0, order: 0, address: 0, stock: 0, changed: 0 } }),
        );
        await page.route(/\/api\/v1\/follow-ups(\?|$)/, (r) => json(r, 200, { items: [] }));
        await page.route("**/health/live", (r) => json(r, 200, { status: "ok" }));
        await page.route("**/api/v1/me", (r) => json(r, 200, body));
        // Luồng mở và im: không trả lời (watchdog của lớp realtime là 60 s, dài hơn mọi test).
        await page.route("**/api/v1/stream", () => undefined);
      },
      async catalog() {
        await page.route(/\/api\/v1\/catalog\/products(\?|$)/, (r) => json(r, 200, { items: [] }));
        await page.route(/\/api\/v1\/catalog\/products\/counts(\?|$)/, (r) =>
          json(r, 200, { total: 0, draft: 0, active: 0, discontinued: 0, missingImage: 0 }),
        );
        await page.route("**/api/v1/catalog/deleted-products", (r) => json(r, 200, []));
        await page.route("**/api/v1/catalog/categories", (r) => json(r, 200, []));
        await page.route("**/api/v1/catalog/tags", (r) => json(r, 200, []));
        await page.route("**/api/v1/inventory/warehouses", (r) => json(r, 200, []));
      },
      async down() {
        await page.route(isApi, (r) => r.abort("connectionrefused"));
      },
      async on(pattern, handler) {
        await page.route(pattern, handler);
      },
    };
    await provide(api);
  },
});

export { expect };

export type Viewport = typeof DESKTOP | typeof PHONE;

/** Chạy cùng một nhóm test ở cả hai khổ màn (DESKTOP rồi PHONE), mỗi khổ một `describe` tên "rộng × cao". */
export function forEachViewport(body: (vp: Viewport) => void): void {
  for (const vp of [DESKTOP, PHONE]) {
    test.describe(`${String(vp.width)} × ${String(vp.height)}`, () => {
      test.use({ viewport: vp });
      body(vp);
    });
  }
}
