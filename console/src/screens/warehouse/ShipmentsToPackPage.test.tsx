// @vitest-environment jsdom
// Màn Đóng gói (kế hoạch M3 Task 136, ca VC04; mockup docs/mockups/m3/kho.html trạng thái A, B, E; HV23, HV24): chọn 5
// vận đơn hai hãng + tự giao → hai lô nhãn và câu "1 vận đơn tự giao không có nhãn hãng"; in lại không đổi cột
// "Đóng gói"; đóng gói chỉ đi tới ("đã ở bước sau"); lô lỗi thử lại đúng vận đơn của tài khoản đó. Task 690 (ca 16,
// mockup docs/mockups/ux-1212 d-kho-dong-goi): thanh chọn nhiều chung (In nhãn k/n, Đã đóng gói k/n, ⋯ In phiếu nhặt,
// Đang đóng gói), báo kết quả ở BulkResult, bấm mã đơn mở khung làm việc của màn Đơn.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LabelBatchCreated } from "../../api";
import { order, spxShipment } from "../don/donTestkit";
import {
  ACC_BEST,
  ACC_VTP,
  WH,
  WH2,
  fiveRows,
  grantsOf,
  installFake,
  packRow,
  orderId,
  renderAt,
  shipId,
  stubDialog,
  type Fake,
} from "./warehouseTestkit";
import { changeValue, isChecked } from "../../ui/selectTestkit";

let fake: Fake;
beforeEach(() => {
  stubDialog();
  fake = installFake();
  fake.rows = fiveRows();
});
afterEach(() => {
  localStorage.clear(); // số dòng/trang được nhớ trong trình duyệt
  cleanup();
  vi.unstubAllGlobals();
});

const B1 = "0195f3b2-0000-7000-8000-00000000bb01";
const B2 = "0195f3b2-0000-7000-8000-00000000bb02";
const B3 = "0195f3b2-0000-7000-8000-00000000bb03";

async function selectAll() {
  renderAt("/warehouse/pack");
  await screen.findByRole("row", { name: /DH0001240/ });
  for (const code of ["DH0001240", "DH0001241", "DH0001242", "DH0001243", "DH0001225"]) {
    fireEvent.click(screen.getByRole("checkbox", { name: `Chọn ${code}` }));
  }
  return bulkBar();
}

const bulkBar = () => screen.getByRole("region", { name: "Thao tác hàng loạt" });

/** Bấm một việc trong ⋯ của thanh chọn nhiều. */
function clickMore(bar: HTMLElement, item: RegExp) {
  fireEvent.click(within(bar).getByRole("button", { name: /^Thao tác khác cho/ }));
  fireEvent.click(screen.getByRole("menuitem", { name: item }));
}

/** Chọn 5 dòng, bấm In nhãn 3/5 (đơn đã đóng gói, tự giao không in), máy chủ trả body nếu có, chờ hộp kết quả. */
async function openLabels(body?: LabelBatchCreated) {
  if (body !== undefined) fake.replies.push({ status: 202, body });
  const bar = await selectAll();
  fireEvent.click(within(bar).getByRole("button", { name: "In nhãn 3/5" }));
  return screen.findByRole("dialog", { name: "In nhãn · 3 vận đơn" });
}

const created: LabelBatchCreated = {
  batches: [
    { id: B1, carrierAccountId: ACC_VTP, count: 2 },
    { id: B2, carrierAccountId: ACC_BEST, count: 1 },
  ],
  skipped: [],
};

describe("Đóng gói — danh sách", () => {
  it("đọc vận đơn chờ thu gom của kho đầu tiên; cột Nhãn, Đóng gói, Thu hộ theo dữ liệu", async () => {
    renderAt("/warehouse/pack");
    const r40 = await screen.findByRole("row", { name: /DH0001240/ });
    expect(fake.listCalls[0]?.getAll("shipmentStatus")).toEqual(["awaiting_pickup"]);
    expect(fake.listCalls[0]?.get("warehouseId")).toBe(WH);
    expect(within(r40).getByText("Viettel Post · 1234567890140")).toBeTruthy();
    expect(within(r40).getByText(/^Đã in /)).toBeTruthy();
    expect(within(r40).getByText("1.960.000 ₫")).toBeTruthy();
    const r42 = screen.getByRole("row", { name: /DH0001242/ });
    expect(within(r42).getByText("Chưa in")).toBeTruthy();
    expect(within(r42).getByText("Đang đóng gói")).toBeTruthy();
    expect(within(r42).getByText("112.450.000 ₫")).toBeTruthy();
    expect(within(screen.getByRole("row", { name: /DH0001243/ })).getByText("0 ₫")).toBeTruthy();
    const self = screen.getByRole("row", { name: /DH0001225/ });
    expect(within(self).getByText("Không có nhãn hãng")).toBeTruthy();
    expect(within(self).getByText("Shop tự giao · E261121R2W8KN")).toBeTruthy();
  });

  it("tài khoản nhập tay: cột Nhãn hiện 'Không có nhãn hãng'", async () => {
    fake.rows = [fiveRows()[1] ?? fiveRows()[0]].flatMap((r) =>
      r === undefined ? [] : [{ ...r, shipment: r.shipment && { ...r.shipment, mode: "manual" as const } }],
    );
    renderAt("/warehouse/pack");
    const row = await screen.findByRole("row", { name: /DH0001241/ });
    expect(within(row).getByText("Không có nhãn hãng")).toBeTruthy();
  });

  it("bộ lọc: Chưa in nhãn gửi labelPrinted=false; Đã đóng gói gửi packingStatus=packed; đổi kho gửi warehouseId", async () => {
    renderAt("/warehouse/pack");
    await screen.findByRole("row", { name: /DH0001240/ });
    fireEvent.click(screen.getByRole("tab", { name: "Chưa in nhãn" }));
    await waitFor(() => {
      expect(fake.listCalls.at(-1)?.get("labelPrinted")).toBe("false");
    });
    fireEvent.click(screen.getByRole("tab", { name: "Đã đóng gói" }));
    await waitFor(() => {
      expect(fake.listCalls.at(-1)?.get("packingStatus")).toBe("packed");
    });
    expect(fake.listCalls.at(-1)?.get("labelPrinted")).toBeNull();
    changeValue(screen.getByRole("combobox", { name: "Kho" }), WH2);
    await waitFor(() => {
      expect(fake.listCalls.at(-1)?.get("warehouseId")).toBe(WH2);
    });
  });

  it("0 dòng: 'Không có đơn chờ đóng gói'", async () => {
    fake.rows = [];
    renderAt("/warehouse/pack");
    expect(await screen.findByText("Không có đơn chờ đóng gói")).toBeTruthy();
  });

  it("còn trang sau: không coi là hết, Trang sau dùng được", async () => {
    fake.nextCursor = "c2";
    renderAt("/warehouse/pack");
    expect(await screen.findByRole("button", { name: "Trang sau" })).toBeTruthy();
  });

  it("ca 16: chọn 5 dòng → thanh chọn nhiều chung: In nhãn 3/5, Đã đóng gói 4/5, ⋯ In phiếu nhặt + Đang đóng gói 3/5; thiếu quyền in thì không có In nhãn, In phiếu nhặt", async () => {
    const bar = await selectAll();
    expect(within(bar).getByText("5 đơn đã chọn")).toBeTruthy();
    expect(within(bar).getByRole("button", { name: "In nhãn 3/5" })).toBeTruthy();
    expect(within(bar).getByRole("button", { name: "Đã đóng gói 4/5" })).toBeTruthy();
    expect(within(bar).queryByRole("button", { name: /Đang đóng gói|In phiếu nhặt/ })).toBeNull();
    fireEvent.click(within(bar).getByRole("button", { name: "Thao tác khác cho 5 đơn" }));
    expect(screen.getByRole("menuitem", { name: "In phiếu nhặt" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Đang đóng gói 3/5" })).toBeTruthy();
    expect(screen.queryByRole("toolbar")).toBeNull(); // thanh selbar viết riêng đã bỏ
    cleanup();
    fake.grants = grantsOf("fulfillment.pack");
    const bar2 = await selectAll();
    expect(within(bar2).queryByRole("button", { name: /In nhãn/ })).toBeNull();
    expect(within(bar2).getByRole("button", { name: "Đã đóng gói 4/5" })).toBeTruthy();
    fireEvent.click(within(bar2).getByRole("button", { name: "Thao tác khác cho 5 đơn" }));
    expect(screen.queryByRole("menuitem", { name: "In phiếu nhặt" })).toBeNull();
  });

  it("In phiếu nhặt mở trang in ở tab mới với mã các vận đơn đã chọn", async () => {
    const open = vi.fn();
    vi.stubGlobal("open", open);
    const bar = await selectAll();
    clickMore(bar, /^In phiếu nhặt/);
    const url = new URL(String(open.mock.calls[0]?.[0]), "http://x");
    expect(url.pathname).toBe("/warehouse/picking-list");
    expect(url.searchParams.getAll("shipmentIds")).toEqual([40, 41, 42, 43, 25].map(shipId));
    expect(url.searchParams.get("warehouseId")).toBe(WH);
  });
});

describe("Đóng gói — khung làm việc (ca 16)", () => {
  it("bấm mã đơn: khung của màn Đơn bên phải, '2/5 trong Chờ thu gom', bước In nhãn và đóng gói, món cần nhặt; ẩn cột Món, Nhãn; Đã đóng gói một đơn chạy luôn rồi mở đơn kế", async () => {
    for (const n of [41, 42]) {
      fake.orders.set(
        orderId(n),
        order({
          id: orderId(n),
          code: `DH00012${String(n)}`,
          status: "confirmed",
          label: "awaiting_pickup",
          currentShipmentId: shipId(n),
          warehouseId: WH,
          packingStatus: "none",
        }),
      );
      fake.shipments.set(shipId(n), spxShipment({ id: shipId(n), orderId: orderId(n) }));
    }
    renderAt("/warehouse/pack");
    await screen.findByRole("row", { name: /DH0001241/ });
    expect(screen.getByRole("columnheader", { name: "Món" })).toBeTruthy();
    // Bấm chỗ trống của dòng cũng mở khung (như màn Đơn).
    fireEvent.click(within(screen.getByRole("row", { name: /DH0001241/ })).getByText("Chưa in"));
    const panel = await screen.findByRole("complementary", { name: "DH0001241" });
    expect(within(panel).getByText("2/5 trong Chờ thu gom")).toBeTruthy();
    expect(await within(panel).findByRole("region", { name: "In nhãn và đóng gói" })).toBeTruthy();
    expect(within(panel).getByRole("region", { name: /Sản phẩm cần nhặt/ })).toBeTruthy();
    expect(within(panel).getByRole("button", { name: "Đơn trước" })).toBeTruthy();
    expect(screen.queryByRole("columnheader", { name: "Món" })).toBeNull();
    expect(screen.queryByRole("columnheader", { name: "Nhãn" })).toBeNull();
    fake.replies.push({ status: 200, body: { items: [{ orderId: orderId(41), result: "updated" }] } });
    const packBtn = await within(panel).findByRole("button", { name: "Đã đóng gói" });
    await waitFor(() => {
      expect(packBtn.closest("fieldset")?.disabled).toBe(false);
    });
    fireEvent.click(packBtn);
    expect(await screen.findByRole("complementary", { name: "DH0001242" })).toBeTruthy();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(fake.writes[0]).toMatchObject({
      path: "/api/v1/orders/packing",
      body: { orderIds: [orderId(41)], to: "packed" },
    });
  });
});

describe("Đóng gói — in nhãn theo lô (VC04)", () => {
  it("5 vận đơn hai hãng → hai lô, câu tự giao; lô sẵn sàng có tệp PDF; in không đổi cột Đóng gói", async () => {
    fake.batches.set(B1, {
      id: B1,
      carrierAccountId: ACC_VTP,
      status: "ready",
      count: 2,
      url: "https://files.example/vtp.pdf?sig=1",
      createdAt: "2026-11-21T08:20:00Z",
    });
    fake.batches.set(B2, { id: B2, carrierAccountId: ACC_BEST, status: "pending", count: 1, createdAt: "" });
    const dlg = await openLabels(created);
    expect(fake.writes).toHaveLength(1);
    expect(fake.writes[0]).toMatchObject({
      method: "POST",
      path: "/api/v1/label-batches",
      body: { shipmentIds: [40, 41, 42].map(shipId) },
    });
    expect(fake.writes[0]?.key).toMatch(/.+/);
    expect(await within(dlg).findByText("Viettel Post — Kho chính")).toBeTruthy();
    const link = await within(dlg).findByRole("link", { name: "Mở nhãn để in" });
    expect(link.getAttribute("href")).toBe("https://files.example/vtp.pdf?sig=1");
    expect(within(dlg).getByText("Best Express — Kho chính")).toBeTruthy();
    expect(within(dlg).getByText("1 vận đơn · đang lấy nhãn từ hãng…")).toBeTruthy();
    // In không ghi gì vào đóng gói: chỉ một yêu cầu ghi (lô nhãn), cột Đóng gói giữ nguyên.
    fireEvent.click(within(dlg).getByRole("button", { name: "Đóng" }));
    expect(fake.writes.map((w) => w.path)).toEqual(["/api/v1/label-batches"]);
    expect(within(screen.getByRole("row", { name: /DH0001243/ })).getByText("Đã đóng gói")).toBeTruthy();
    expect(within(screen.getByRole("row", { name: /DH0001242/ })).getByText("Đang đóng gói")).toBeTruthy();
  });

  it("lô lỗi: 'Thử lại lô …' gửi lại đúng vận đơn của tài khoản đó, lô khác giữ nguyên", async () => {
    fake.batches.set(B1, { id: B1, carrierAccountId: ACC_VTP, status: "failed", count: 2, createdAt: "" });
    fake.batches.set(B2, { id: B2, carrierAccountId: ACC_BEST, status: "pending", count: 1, createdAt: "" });
    fake.batches.set(B3, { id: B3, carrierAccountId: ACC_VTP, status: "pending", count: 2, createdAt: "" });
    const dlg = await openLabels(created);
    expect(await within(dlg).findByText("Viettel Post — Kho chính: hãng không trả nhãn.")).toBeTruthy();
    fake.replies.push({
      status: 202,
      body: { batches: [{ id: B3, carrierAccountId: ACC_VTP, count: 2 }], skipped: [] },
    });
    fireEvent.click(within(dlg).getByRole("button", { name: "Thử lại lô Viettel Post — Kho chính" }));
    await waitFor(() => {
      expect(fake.writes).toHaveLength(2);
    });
    expect(fake.writes[1]?.body).toEqual({ shipmentIds: [40, 41, 42].map(shipId) });
    expect(fake.writes[1]?.key).not.toBe(fake.writes[0]?.key);
    expect(await within(dlg).findAllByText("2 vận đơn · đang lấy nhãn từ hãng…")).toHaveLength(1);
    expect(within(dlg).queryByText("Viettel Post — Kho chính: hãng không trả nhãn.")).toBeNull();
    expect(within(dlg).getByText("1 vận đơn · đang lấy nhãn từ hãng…")).toBeTruthy();
  });

  it("đường dẫn tệp không phải http(s) thì không có liên kết", async () => {
    fake.batches.set(B1, {
      id: B1,
      carrierAccountId: ACC_VTP,
      status: "ready",
      count: 3,
      url: "javascript:alert(1)",
      createdAt: "",
    });
    fake.replies.push({
      status: 202,
      body: { batches: [{ id: B1, carrierAccountId: ACC_VTP, count: 3 }], skipped: [] },
    });
    const dlg = await openLabels();
    await within(dlg).findByText("Viettel Post — Kho chính");
    expect(within(dlg).queryByRole("link")).toBeNull();
  });

  it("lỗi API khi in: hiện câu lỗi, không mở hộp", async () => {
    fake.replies.push({ status: 403, body: { error: "forbidden", request_id: "t" } });
    const bar = await selectAll();
    fireEvent.click(within(bar).getByRole("button", { name: "In nhãn 3/5" }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeTruthy();
    });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("Đóng gói — chỉ đi tới (HV24)", () => {
  it("ca 15: Đã đóng gói 4 đơn hỏi lại, Thôi không gửi; đồng ý gửi 4 đơn, báo ở khung kết quả; chọn lại Đang đóng gói → 'đã ở bước sau'", async () => {
    let bar = await selectAll();
    fireEvent.click(within(bar).getByRole("button", { name: "Đã đóng gói 4/5" }));
    let dlg = await screen.findByRole("alertdialog", { name: "Đánh dấu 4 đơn đã đóng gói?" });
    fireEvent.click(within(dlg).getByRole("button", { name: "Thôi" }));
    expect(dlg.isConnected && screen.queryByRole("alertdialog") !== null).toBe(false); // Thôi: hộp đóng
    expect(fake.writes).toEqual([]);
    fake.replies.push({
      status: 200,
      body: { items: [40, 41, 42, 25].map((n) => ({ orderId: orderId(n), result: "updated" })) },
    });
    // Máy chủ đổi xong thì lần đọc lại danh sách thấy cả năm đơn "Đã đóng gói".
    fake.rows = fiveRows().map((r) => ({ ...r, packingStatus: "packed" as const }));
    fireEvent.click(within(bar).getByRole("button", { name: "Đã đóng gói 4/5" }));
    dlg = await screen.findByRole("alertdialog", { name: "Đánh dấu 4 đơn đã đóng gói?" });
    fireEvent.click(within(dlg).getByRole("button", { name: "Đánh dấu 4 đơn" }));
    expect(await screen.findByText("Đã đánh dấu 4 đơn đã đóng gói.")).toBeTruthy();
    expect(fake.writes).toHaveLength(1); // lần bấm Thôi không gửi gì
    expect(fake.writes[0]).toMatchObject({
      path: "/api/v1/orders/packing",
      body: { orderIds: [40, 41, 42, 25].map(orderId), to: "packed" },
    });
    await waitFor(() => {
      expect(within(screen.getByRole("row", { name: /DH0001241/ })).getByText("Đã đóng gói")).toBeTruthy();
    });
    // Bỏ chọn các đơn đã xong; còn một đơn (DH0001243 không gửi) thì làm tiếp ở khung, không còn thanh (Task 693).
    expect(await screen.findByRole("complementary", { name: "DH0001243" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Thao tác hàng loạt" })).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "Chọn DH0001241" }));
    bar = bulkBar();
    expect(within(bar).queryByRole("button", { name: /Đã đóng gói/ })).toBeNull();
    fireEvent.click(within(bar).getByRole("button", { name: "Thao tác khác cho 2 đơn" }));
    expect(screen.queryByRole("menuitem", { name: /Đang đóng gói/ })).toBeNull(); // 0/1 làm được: không hiện
    expect(screen.getByRole("menuitem", { name: "In phiếu nhặt" })).toBeTruthy();
    // Danh sách còn bản cũ ở chỗ khác: dữ liệu dòng nói "Chưa đóng gói" nhưng máy chủ báo đã ở bước sau.
    cleanup();
    fake.rows = fiveRows();
    fake.writes = [];
    await openAndPick41And42();
    // DH0001242 đang đóng gói nên "Đang đóng gói 1/2" chỉ gửi DH0001241.
    fake.replies.push({ status: 200, body: { items: [{ orderId: orderId(41), result: "already_further" }] } });
    clickMore(bulkBar(), /^Đang đóng gói/);
    expect(await screen.findByText("Đã ở bước sau (Chưa đóng gói), không đổi.")).toBeTruthy();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(fake.writes[0]?.body).toEqual({ orderIds: [orderId(41)], to: "picking" });
    expect(screen.getByRole("status").textContent).toContain("1 đơn chưa làm được.");
    expect(screen.getByRole("status").textContent).not.toMatch(/tải lại/i);
  });

  it("đơn không đổi được (not_allowed) được kể ra trong khung kết quả, vẫn còn chọn", async () => {
    fake.replies.push({
      status: 200,
      body: {
        items: [
          { orderId: orderId(41), result: "updated" },
          { orderId: orderId(42), result: "not_allowed" },
        ],
      },
    });
    renderAt("/warehouse/pack");
    await screen.findByRole("row", { name: /DH0001240/ });
    fireEvent.click(screen.getByRole("checkbox", { name: "Chọn DH0001241" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Chọn DH0001242" }));
    clickMore(bulkBar(), /^Đang đóng gói/);
    expect(await screen.findByText("Đã đánh dấu 1 đơn đang đóng gói. 1 đơn chưa làm được.")).toBeTruthy();
    expect(screen.getByText("Không còn chờ thu gom hoặc ngoài kho bạn được giao.")).toBeTruthy();
    // Còn đúng một đơn chưa làm được: mở đơn đó ở khung để làm tiếp (Task 693).
    expect(await screen.findByRole("complementary", { name: "DH0001242" })).toBeTruthy();
  });

  it("lỗi API khi đóng gói: một dòng lỗi chung trong khung kết quả", async () => {
    fake.replies.push({ status: 403, body: { error: "forbidden", request_id: "t" } });
    await openAndPick41And42();
    fireEvent.click(within(bulkBar()).getByRole("button", { name: /^Đã đóng gói/ }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: /^Đánh dấu/ }));
    expect(await screen.findByText(/đơn chưa làm được\./)).toBeTruthy();
  });
});

/** Mở màn Đóng gói rồi chọn DH0001241, DH0001242 (từ hai dòng mới có thanh chọn nhiều, Task 693). */
async function openAndPick41And42() {
  renderAt("/warehouse/pack");
  await screen.findByRole("row", { name: /DH0001241/ });
  for (const c of ["DH0001241", "DH0001242"]) fireEvent.click(screen.getByRole("checkbox", { name: `Chọn ${c}` }));
}

describe("Đóng gói — chọn nhiều bằng chạm (điện thoại, chủ shop 17/12)", () => {
  const touch = (el: Element) => {
    fireEvent.pointerDown(el, { pointerType: "touch", clientX: 10, clientY: 10 });
  };
  const lift = (el: Element) => {
    fireEvent.pointerUp(el, { pointerType: "touch" });
    fireEvent.click(el);
  };
  const rowOf = (code: string) => screen.getByRole("row", { name: new RegExp(code) });

  it("giữ lâu đơn đầu chỉ chọn, không mở khung; chạm các đơn sau thêm vào chọn; chuột chọn một dòng vẫn mở khung", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderAt("/warehouse/pack");
    await screen.findByRole("row", { name: /DH0001240/ });
    touch(rowOf("DH0001240"));
    act(() => {
      vi.advanceTimersByTime(500);
    });
    lift(rowOf("DH0001240"));
    expect(screen.queryByRole("complementary")).toBeNull();
    expect(within(bulkBar()).getByText("1 đơn đã chọn")).toBeTruthy();
    for (const code of ["DH0001241", "DH0001242"]) {
      touch(rowOf(code));
      lift(rowOf(code));
    }
    expect(screen.queryByRole("complementary")).toBeNull();
    expect(within(bulkBar()).getByText("3 đơn đã chọn")).toBeTruthy();
    vi.useRealTimers();
    // Chuột: bỏ hết rồi tích một ô → mở đơn đó ở khung như cũ (Task 690).
    fireEvent.click(within(bulkBar()).getByRole("button", { name: "Bỏ chọn" }));
    const box = screen.getByRole("checkbox", { name: "Chọn DH0001240" });
    fireEvent.pointerDown(box, { pointerType: "mouse" });
    fireEvent.click(box);
    expect(await screen.findByRole("complementary", { name: "DH0001240" })).toBeTruthy();
  });
});

describe("Đóng gói — trần chọn", () => {
  const BAR = { name: "Thao tác hàng loạt" };
  for (const total of [201, 203]) {
    it(`trang ${String(total)} dòng (100 dòng/trang): chọn hết từng trang tới đúng 200; dòng vượt trần chọn tay không được và có báo; Bỏ chọn xóa hết`, async () => {
      fake.rows = Array.from({ length: total }, (_, i) => packRow(i + 1));
      renderAt("/warehouse/pack");
      await screen.findByRole("row", { name: /DH0001201\b/ });
      changeValue(screen.getByRole("combobox", { name: "Số dòng mỗi trang" }), "100");
      fireEvent.click(screen.getByRole("checkbox", { name: "Chọn tất cả" }));
      const bar = await screen.findByRole("region", BAR);
      expect(within(bar).getByText("100 đơn đã chọn")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Trang sau" }));
      fireEvent.click(await screen.findByRole("checkbox", { name: "Chọn tất cả" }));
      expect(within(screen.getByRole("region", BAR)).getByText("200 đơn đã chọn")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Trang sau" }));
      const last = await screen.findByRole<HTMLInputElement>("checkbox", { name: `Chọn DH00012${String(total)}` });
      expect(isChecked(last)).toBe(false);
      fireEvent.click(last);
      expect(isChecked(last)).toBe(false);
      expect(await screen.findByRole("alert")).toBeTruthy();
      expect(within(screen.getByRole("region", BAR)).getByText("200 đơn đã chọn")).toBeTruthy();
      fireEvent.click(within(bar).getByRole("button", { name: "Bỏ chọn" }));
      await waitFor(() => {
        expect(screen.queryByRole("region", BAR)).toBeNull();
      });
      expect(screen.queryByRole("alert")).toBeNull();
    });
  }
});
