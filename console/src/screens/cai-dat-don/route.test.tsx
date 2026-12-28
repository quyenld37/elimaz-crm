// @vitest-environment jsdom
// Màn Cài đặt đơn tự đăng ký đúng đường, quyền, chỗ trên menu; đọc lại lỗi thì giữ nguyên màn.
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, expect, it, vi } from "vitest";
import { canSee } from "../../app/nav";
import { routeRows } from "../../app/routeTestkit";
import { emptyWrites, meReply, renderScreens, reply, stubApi } from "../../app/screenTestkit";
import { screens } from "./route";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const grant = (permission: string) => ({ permission, scope: { type: "all" as const, id: "" } });

it("route.tsx khai đúng path, nhãn, nhóm, quyền, trang ẩn, also, order", () => {
  expect(routeRows(screens)).toEqual([
    ["/cai-dat/don", "Đơn hàng và vận chuyển", "Đơn hàng", "order.settings.manage", false, [], 40],
  ]);
});

it("có quyền của một khối bất kỳ là vào được, chỉ order.read thì không", () => {
  const s = screens[0];
  if (s === undefined) throw new Error("thiếu màn");
  expect(canSee([grant("order.read")], s)).toBe(false);
  for (const p of ["order.settings.manage", "fulfillment.settings.manage", "fulfillment.carrier_accounts.read"]) {
    expect(canSee([grant(p)], s), p).toBe(true);
  }
});

it("đọc lại bị 429 (kể cả /me): bảng phí và popup đang mở giữ nguyên", async () => {
  let limited = false;
  const rule = {
    id: "p1",
    name: "Đồng giá",
    priority: 1,
    active: true,
    startsOn: "2026-12-27",
    endsOn: null,
    provinceCodes: [],
    wardCodes: [],
    wards: [],
    fee: 30_000,
    version: 1,
  };
  vi.stubGlobal(
    "fetch",
    vi.fn((req: Request) => {
      if (limited) return Promise.resolve(reply({ error: "rate_limited", request_id: "t" }, 429));
      const me = new URL(req.url).pathname === "/api/v1/me";
      return Promise.resolve(me ? meReply([grant("fulfillment.settings.manage")]) : reply({ items: [rule] }));
    }),
  );
  const { qc } = renderScreens(screens, "/cai-dat/don");
  expect((await screen.findAllByText("Đồng giá")).length).toBeGreaterThan(0);
  fireEvent.click(screen.getByRole("button", { name: "Thêm mức phí" }));
  fireEvent.change(screen.getByLabelText("Tên mức phí *"), { target: { value: "Đang gõ" } });
  limited = true;
  await act(() => qc.invalidateQueries({ refetchType: "active" }));
  expect(screen.getByDisplayValue("Đang gõ")).toBeTruthy();
  expect(screen.getAllByText("Đồng giá").length).toBeGreaterThan(0);
  expect(screen.queryByText(/Chưa tải được/u)).toBeNull();
});

// Khối Địa giới SPX.
const READ = "fulfillment.carrier_accounts.read";
const MANAGE = "fulfillment.carrier_accounts.manage";
const ward = (n: number) => ({ level: "ward", ourCode: String(n), name: `Xã Số ${String(n)}` });

function setup(perms: string[], count: number, status = "active") {
  const fake = stubApi(
    { ...emptyWrites(), count },
    (f, path, q) => {
      if (path === "/api/v1/me") return meReply(perms.map(grant));
      if (path === "/api/v1/inventory/warehouses") return reply([]);
      if (path === "/api/v1/carrier-locations/unmapped") {
        expect(q.get("carrier")).toBe("spx");
        const items = Array.from({ length: Math.min(f.count, 100) }, (_, i) => ward(i + 1));
        return reply(f.count > 100 ? { items, nextCursor: "ward:100" } : { items });
      }
      const account = { id: "tk1", name: "SPX chính", carrierKey: "spx", mode: "api", status, warehouseId: "k1" };
      return reply({ items: [{ ...account, hasCredentials: true, isDefaultForWarehouse: true, version: 1 }] });
    },
    (f) => {
      f.count = 0;
      return reply({ jobId: "v1" }, 202);
    },
  );
  renderScreens(screens, "/cai-dat/don");
  return fake;
}

it("bấm Đồng bộ địa giới: gửi đúng tài khoản, đọc lại thấy đã khớp hết", async () => {
  const fake = setup([READ, MANAGE], 150);
  expect(await screen.findByText(/Còn hơn 100 tỉnh, phường xã chưa khớp/u)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Đồng bộ địa giới" }));
  expect(await screen.findByText("Mọi tỉnh, phường xã đã khớp với SPX.")).toBeTruthy();
  expect(fake.writes.map((w) => w.path)).toEqual(["/api/v1/carrier-accounts/tk1/locations/sync"]);
  expect(fake.writes[0]?.key).toBeTruthy();
});

it("chỉ có quyền xem: thấy nơi chưa khớp, không có nút", async () => {
  setup([READ], 2);
  expect(await screen.findByText(/Còn 2 tỉnh, phường xã chưa khớp.*Xã Số 1, Xã Số 2/u)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Đồng bộ địa giới" })).toBeNull();
});

it("máy chủ từ chối: báo lỗi, nút bấm lại được", async () => {
  const fake = setup([READ, MANAGE], 2);
  fake.replies.push({ status: 409, body: { error: "carrier_account_unavailable", request_id: "t" } });
  fireEvent.click(await screen.findByRole("button", { name: "Đồng bộ địa giới" }));
  await waitFor(() => {
    expect(fake.writes).toHaveLength(1);
  });
  await waitFor(() => {
    expect(screen.getByRole("button", { name: "Đồng bộ địa giới" }).hasAttribute("disabled")).toBe(false);
  });
  expect(screen.getByText(/Còn 2 tỉnh/u)).toBeTruthy();
});

it("chưa có tài khoản đang nối: không hiện khối", async () => {
  setup([READ, MANAGE], 2, "paused");
  expect(await screen.findByText("SPX chính")).toBeTruthy();
  expect(screen.queryByText("Địa giới SPX")).toBeNull();
});

// Khối Thu phí khi khách từ chối nhận hàng.
const SHIPPING = { version: 2, feeOnRefuse: 30_000, codOverdueDays: 14 };
function setupFee(status = 200) {
  const fake = stubApi(
    { ...emptyWrites(), fee: 30_000 },
    (f, path) => {
      if (path === "/api/v1/me") return meReply(["fulfillment.settings.manage", "fulfillment.read"].map(grant));
      if (path === "/api/v1/fulfillment-settings") return reply({ ...SHIPPING, feeOnRefuse: f.fee });
      return reply({ items: [] });
    },
    () =>
      status === 200
        ? reply({ ...SHIPPING, version: 3, feeOnRefuse: 45_000 })
        : reply({ error: "version_conflict" }, status),
  );
  renderScreens(screens, "/cai-dat/don");
  return fake;
}
const feeBox = () => screen.findByLabelText("Mức phí");
const saveFee = () => screen.getByRole("button", { name: "Lưu" });

it("phí khi từ chối: ngoài 5.000 đến 100.000 không lưu được, đúng thì gửi cả bộ kèm version", async () => {
  const fake = setupFee();
  expect(await feeBox()).toHaveProperty("value", "30.000");
  expect(saveFee()).toHaveProperty("disabled", true);
  fireEvent.change(await feeBox(), { target: { value: "150.000" } });
  expect(screen.getByText("Phí từ 5.000 đến 100.000đ.")).toBeTruthy();
  expect(saveFee()).toHaveProperty("disabled", true);
  fireEvent.change(await feeBox(), { target: { value: "45.000" } });
  fireEvent.click(saveFee());
  await waitFor(() => {
    expect(fake.writes).toHaveLength(1);
  });
  expect(fake.writes[0]).toMatchObject({
    path: "/api/v1/fulfillment-settings",
    body: { ...SHIPPING, feeOnRefuse: 45_000 },
  });
  await waitFor(async () => {
    expect(await feeBox()).toHaveProperty("value", "45.000");
  });
});

it("phí khi từ chối: người khác vừa đổi thì báo", async () => {
  const error = vi.spyOn(toast, "error");
  setupFee(409);
  fireEvent.change(await feeBox(), { target: { value: "45.000" } });
  fireEvent.click(saveFee());
  await waitFor(() => {
    expect(JSON.stringify(error.mock.calls)).toContain("Cài đặt vừa đổi ở chỗ khác");
  });
  expect(await feeBox()).toHaveProperty("value", "45.000");
});
