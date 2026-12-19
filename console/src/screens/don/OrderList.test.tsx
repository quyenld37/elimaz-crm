// @vitest-environment jsdom
// Danh sách đơn, khung chi tiết và trang Đóng gói (Task 719, mẫu đã chốt 19/12): nhóm và số đếm từ máy chủ, chọn nhiều
// đơn xác nhận lần lượt bằng version vừa đọc, nút chính của khung chi tiết và sang đơn kế (C2), hủy đơn, Đóng gói nhiều
// đơn hỏi lại, quyền thiếu thì không có nút, 403 vẽ khung thiếu quyền.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { onRealtimeChanged } from "../../app/queryClient";
import { O1, O2, grantsOf, installFake, listItem, onlyWrite, order, renderAt, SH1, type Fake } from "./donTestkit";

let fake: Fake;
beforeEach(() => {
  fake = installFake();
  fake.grants = grantsOf(
    "order.confirm",
    "order.update",
    "order.cancel",
    "fulfillment.ship",
    "fulfillment.print",
    "fulfillment.pack",
    "fulfillment.cancel",
    "inventory.read",
  );
  fake.list = [
    listItem({ duplicateSuspect: true }),
    listItem({ id: O2, code: "DH0001235", customerName: "Trần Thị B", careBy: undefined }),
  ];
  fake.orders.set(O1, order({ id: O1, code: "DH0001236", version: 7 }));
  fake.orders.set(O2, order({ id: O2, code: "DH0001235", version: 4 }));
});
afterEach(() => {
  cleanup();
});

const rowOf = (code: RegExp) => screen.getByRole("row", { name: code });
const CONFIRM_LABELS = ["draft", "new", "awaiting_discount_approval", "awaiting_customer", "out_of_stock"];

describe("Danh sách đơn", () => {
  it("mở ở nhóm Xác nhận: tab có số đếm, danh sách hỏi đúng nhãn của nhóm, dòng nghi trùng có nhãn", async () => {
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0001236/ });
    expect(fake.listCalls.at(-1)?.getAll("label").sort()).toEqual([...CONFIRM_LABELS].sort());
    expect(screen.getByRole("tab", { name: /^Xác nhận/, selected: true })).toBeTruthy();
    expect(within(rowOf(/DH0001236/)).getByText("Nghi trùng")).toBeTruthy();
    expect(within(rowOf(/DH0001235/)).getByText("Chưa giao ai")).toBeTruthy();
  });

  it("số đếm về chậm (0) mà danh sách đã có 2 đơn: tab đang xem và chân bảng không ghi ít hơn 2", async () => {
    fake.counts = {
      groups: [{ group: "confirm", count: 0, attention: 0, labels: ["draft", "new"] }],
      cancelKinds: [],
      labels: [],
      total: 0,
    };
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0001236/ });
    expect(await screen.findByText("1–2 / 2 đơn")).toBeTruthy();
    expect(within(screen.getByRole("tab", { name: /^Xác nhận/, selected: true })).getByText("2")).toBeTruthy();
  });

  it("số đếm về mà không có nhóm đang xem: bảng trống, không đứng mãi ở đang tải", async () => {
    fake.counts = { groups: [], cancelKinds: [], labels: [], total: 0 };
    renderAt("/don");
    expect(await screen.findByText(/^Không có đơn/)).toBeTruthy();
    expect(fake.listCalls).toHaveLength(0);
  });

  it("nhóm Hủy là tab chỉ xem: không có ô chọn dòng", async () => {
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0001236/ });
    fireEvent.mouseDown(screen.getByRole("tab", { name: /^Hủy/ }));
    await waitFor(() => {
      expect(fake.listCalls.at(-1)?.getAll("label").sort()).toEqual(["cancel_requested", "cancelled"]);
    });
    expect(screen.queryByRole("checkbox", { name: /Chọn DH/ })).toBeNull();
  });

  it("đổi nhóm khi danh sách mới chưa về: dòng của nhóm cũ mờ, khóa, không vẽ như dữ liệu của nhóm mới", async () => {
    renderAt("/don");
    const row = await screen.findByRole("row", { name: /DH0001236/ });
    let release: () => void = () => undefined;
    fake.listGate = new Promise<void>((r) => {
      release = r;
    });
    fireEvent.mouseDown(screen.getByRole("tab", { name: /^Hủy/ }));
    await waitFor(() => {
      expect(row.closest("[inert]")).not.toBeNull();
    });
    expect(row.closest("[aria-busy=true]")).not.toBeNull();
    release();
    fake.listGate = undefined;
    await waitFor(() => {
      expect(document.querySelector("[inert]")).toBeNull();
    });
  });

  it("chọn 2 đơn → Xác nhận 2/2: mỗi đơn đọc lại version rồi gửi confirm, xong hiện khung kết quả", async () => {
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0001236/ });
    fireEvent.click(screen.getByRole("checkbox", { name: "Chọn DH0001236" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Chọn DH0001235" }));
    fireEvent.click(await screen.findByRole("button", { name: "Xác nhận 2/2" }));
    await waitFor(() => {
      expect(fake.writes.filter((w) => w.path.endsWith("/confirm"))).toHaveLength(2);
    });
    const bodies = fake.writes.filter((w) => w.path.endsWith("/confirm")).map((w) => w.body.version);
    expect(bodies).toEqual([7, 4]);
    expect(fake.writes.every((w) => w.key !== null)).toBe(true);
    expect(await screen.findByText(/Đã xác nhận/)).toBeTruthy();
  });

  it("thiếu quyền order.confirm, order.update: nhóm Xác nhận không có ô chọn", async () => {
    fake.grants = grantsOf("order.read");
    renderAt("/don");
    await screen.findByRole("row", { name: /DH0001236/ });
    expect(screen.queryByRole("checkbox", { name: /Chọn DH/ })).toBeNull();
  });

  it("máy chủ trả 403 khi đọc danh sách: khung thiếu quyền, không vẽ bảng rỗng", async () => {
    fake.listError = 403;
    renderAt("/don");
    expect((await screen.findAllByText(/quyền/)).length).toBeGreaterThan(0);
    expect(screen.queryByText("Không có đơn nào")).toBeNull();
  });

  it("máy chủ lỗi 500: hộp lỗi, đầu trang không ghi đang tải, tab và chân bảng không ghi số 0", async () => {
    fake.listError = 500;
    renderAt("/don");
    expect(await screen.findByText("Không tải được danh sách đơn")).toBeTruthy();
    expect(screen.getByText(/^Chưa tải được/)).toBeTruthy();
    expect(screen.queryByText(/Đang tải/)).toBeNull();
    expect(screen.queryByText(/0 đơn/)).toBeNull();
    expect(screen.getByRole("tab", { name: "Xác nhận" }).textContent).toBe("Xác nhận");
  });

  it("báo hiệu order.changed của đơn đang hiện: đọc lại đúng dòng bằng mã đơn", async () => {
    const { qc } = renderAt("/don");
    await screen.findByRole("row", { name: /DH0001236/ });
    const before = fake.listCalls.length;
    act(() => {
      onRealtimeChanged(qc, { topic: "order.changed", entity: { type: "order", id: O1 } });
    });
    await waitFor(() => {
      expect(fake.listCalls.slice(before).some((q) => q.get("q") === "DH0001236" && q.get("limit") === "1")).toBe(true);
    });
  });
});

describe("Khung chi tiết đơn", () => {
  it("Xác nhận đơn gửi version đã đọc, xong sang đơn kế của trang (C2)", async () => {
    renderAt(`/don?mo=${O1}`);
    await screen.findByText("Đơn 1 / 2");
    fireEvent.click(await screen.findByRole("button", { name: "Xác nhận đơn" }));
    expect(await onlyWrite(fake, `/api/v1/orders/${O1}/confirm`)).toEqual({ version: 7 });
    await waitFor(
      () => {
        expect(screen.getByRole("heading", { name: "DH0001235" })).toBeTruthy();
      },
      { timeout: 3000 },
    );
  });

  it("Hủy đơn: chọn lý do trong hộp rồi gửi version và lý do", async () => {
    renderAt(`/don?mo=${O1}`);
    fireEvent.pointerDown(await screen.findByRole("button", { name: "Thêm" }), { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Hủy đơn" }));
    const dlg = await screen.findByRole("dialog", { name: /Hủy đơn DH0001236/ });
    fireEvent.click(within(dlg).getByRole("button", { name: "Hủy đơn" }));
    const body = await onlyWrite(fake, `/api/v1/orders/${O1}/cancel`);
    expect(body).toMatchObject({ version: 7, reason: "customer_changed_mind" });
  });

  it("/don/:id cũ chuyển sang danh sách mở đúng đơn ở khung phải", async () => {
    renderAt(`/don/${O1}`);
    expect(await screen.findByRole("heading", { name: "DH0001236" })).toBeTruthy();
  });
});

describe("Đóng gói", () => {
  const packed = (id: string, code: string) =>
    listItem({
      id,
      code,
      label: "awaiting_pickup",
      shipment: {
        id: SH1,
        code: "VD1",
        carrierKey: "spx",
        status: "awaiting_pickup",
        labelPrintedAt: "2026-12-19T03:00:00Z",
      },
      packingStatus: "none",
    });

  it("đánh dấu 2 đơn đã đóng gói: hỏi lại trước, Thôi thì không gửi gì", async () => {
    fake.list = [packed(O1, "DH0001236"), packed(O2, "DH0001235")];
    renderAt("/don?nhom=pack");
    fireEvent.click(await screen.findByRole("radio", { name: /Chờ đóng gói/ }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Chọn DH0001236" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Chọn DH0001235" }));
    fireEvent.click(screen.getByRole("button", { name: /Đã đóng gói 2\/2/ }));
    const ask = await screen.findByRole("alertdialog", { name: /Đánh dấu 2 đơn đã đóng gói/ });
    fireEvent.click(within(ask).getByRole("button", { name: "Thôi" }));
    expect(fake.writes).toHaveLength(0);
  });
});
