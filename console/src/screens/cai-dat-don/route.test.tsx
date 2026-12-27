// @vitest-environment jsdom
// Màn Cài đặt đơn tự đăng ký đúng đường, quyền, chỗ trên menu; đọc lại lỗi thì giữ nguyên màn.
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { canSee } from "../../app/nav";
import { routeRows } from "../../app/routeTestkit";
import { meReply, renderScreens, reply } from "../../app/screenTestkit";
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
