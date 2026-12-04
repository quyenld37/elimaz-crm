// @vitest-environment jsdom
// Cần gọi lại (kế hoạch M3 Task 135; VC07, KH09) dựng lại bằng src/ui với khung gọi bên phải (Task 571, HV20).
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onRealtimeChanged } from "../../app/queryClient";
import { typeDateTime } from "../../ui/dateTestkit";
import {
  AN,
  DUC,
  LONG_NAME,
  ME,
  PHONE,
  WORKER,
  grantsOf,
  installFake,
  renderAt,
  role,
  staff,
  stubDialog,
  task,
  taskId,
} from "./opsTestkit";

beforeEach(() => {
  stubDialog();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const rowOf = async (code: string) => {
  const link = await screen.findByRole("link", { name: code });
  const row = link.closest<HTMLElement>("tr");
  if (row === null) throw new Error("không thấy dòng");
  return row;
};
const codes = () => screen.getAllByRole("link", { name: /^DH/ }).map((a) => a.textContent);

/** Mở khung gọi của dòng (nút "Gọi lại"); trả khung. */
async function openDrawer(code: string) {
  fireEvent.click(within(await rowOf(code)).getByRole("button", { name: "Gọi lại" }));
  return screen.findByRole("dialog");
}
const saveBtn = (dlg: HTMLElement, name = "Lưu kết quả") =>
  within(dlg).getByRole<HTMLButtonElement>("button", { name });

describe("Cần gọi lại", () => {
  it("việc quá hạn đứng đầu có nhãn 'Quá hạn 3 giờ'; việc chưa quá hạn không có nhãn; tên dài không tràn", async () => {
    installFake({
      tasks: [
        task(1, -3, { customerName: LONG_NAME }),
        task(2, -1.5, { assignee: { id: AN, name: "Lê Văn Đức" } }),
        task(3, 6),
      ],
    });
    renderAt("/ops/callbacks");
    const first = await rowOf("DH0001001");
    expect(codes()).toEqual(["DH0001001", "DH0001002", "DH0001003"]);
    expect(within(first).getByText("Quá hạn 3 giờ")).toBeTruthy();
    expect(within(first).getByText("Chưa ai nhận")).toBeTruthy();
    expect(within(first).getByText(LONG_NAME).className).toContain("ellip-2");
    expect(within(first).getByText(/Nhận 3 · Hoàn 2 \(40%\)/)).toBeTruthy();
    expect(within(first).getByText("Hay hoàn")).toBeTruthy();
    expect(within(await rowOf("DH0001003")).queryByText(/Quá hạn/)).toBeNull();
  });

  it("120 việc: hiện 50 kèm 'còn nữa', 'Tải thêm' lấy trang kế bằng con trỏ, không bao giờ coi là hết khi còn con trỏ", async () => {
    const fake = installFake({
      tasks: Array.from({ length: 120 }, (_, i) => task(i, i + 1)),
      counts: { review: 0, stuck: 0, callbacksOpen: 120, callbacksOverdue: 0, inDoubt: 0, carrierCancelled: 0 },
    });
    renderAt("/ops/callbacks");
    await screen.findByText(/Đang xem 50 việc, còn nữa/);
    expect(screen.getByText(/120 việc mở/)).toBeTruthy();
    expect(codes()).toHaveLength(50);
    fireEvent.click(screen.getByRole("button", { name: /Tải thêm/ }));
    await waitFor(() => {
      expect(fake.listCalls.some((q) => q.get("cursor") === "50")).toBe(true);
    });
    await screen.findByText(/Đang xem 100 việc, còn nữa/);
  });

  it("SĐT không có sẵn trong danh sách; 'Hiện số để gọi' đọc đơn rồi 'Gọi' là liên kết tel: và nhận việc cho mình", async () => {
    const fake = installFake({ tasks: [task(1, -3)] });
    renderAt("/ops/callbacks");
    await rowOf("DH0001001");
    expect(document.body.textContent).not.toContain("0912");
    const dlg = await openDrawer("DH0001001");
    expect(document.body.textContent).not.toContain("0912");
    expect(fake.orderReads).toHaveLength(0);
    fireEvent.click(within(dlg).getByRole("button", { name: "Hiện số để gọi" }));
    const call = await within(dlg).findByRole("link", { name: "Gọi 0912 888 000" });
    expect(call.getAttribute("href")).toBe(`tel:${PHONE}`);
    expect(fake.orderReads).toHaveLength(1);
    // Việc chưa ai nhận: bấm Gọi tự nhận việc (HV20), gửi version đã xem.
    await waitFor(() => {
      expect(fake.writes).toHaveLength(1);
    });
    expect(fake.writes[0]?.path).toBe(`/api/v1/callback-tasks/${taskId(1)}/assign`);
    expect(fake.writes[0]?.body).toEqual({ assigneeId: ME, version: 1 });
  });

  it("việc đã có người nhận: bấm Gọi không nhận lại", async () => {
    const fake = installFake({ tasks: [task(1, -3, { assignee: { id: ME, name: "Tôi" } })] });
    renderAt("/ops/callbacks");
    const dlg = await openDrawer("DH0001001");
    fireEvent.click(within(dlg).getByRole("button", { name: "Hiện số để gọi" }));
    await within(dlg).findByRole("link", { name: "Gọi 0912 888 000" });
    expect(fake.writes).toHaveLength(0);
  });

  it("thiếu quyền xem đơn: nút hiện số khóa kèm lý do; thiếu quyền gọi lại: không có nút thao tác", async () => {
    installFake({ tasks: [task(1, -3)], grants: grantsOf("fulfillment.callbacks.work") });
    renderAt("/ops/callbacks");
    const dlg = await openDrawer("DH0001001");
    expect(within(dlg).getByRole<HTMLButtonElement>("button", { name: "Hiện số để gọi" }).disabled).toBe(true);
    expect(within(dlg).getByText(/Không có quyền xem số/)).toBeTruthy();
    cleanup();
    installFake({ tasks: [task(1, -3)], grants: grantsOf("fulfillment.read") });
    renderAt("/ops/callbacks");
    expect(within(await rowOf("DH0001001")).queryByRole("button")).toBeNull();
  });

  it("ghi 'Không nghe máy' hẹn 15:00 → gửi version và giờ; không còn việc kế thì khung đóng, dòng sang chip 'Đang xử lý' + dòng 'gọi lại 15:00'", async () => {
    const fake = installFake({ tasks: [task(1, -3)] });
    renderAt("/ops/callbacks");
    const dlg = await openDrawer("DH0001001");
    expect(saveBtn(dlg).disabled).toBe(true);
    expect(within(dlg).getByText("Chọn kết quả cuộc gọi")).toBeTruthy();
    fireEvent.click(within(dlg).getByLabelText("Không nghe máy"));
    typeDateTime(within(dlg).getByLabelText("Gọi lại lúc"), "2026-11-23T15:00");
    fireEvent.change(within(dlg).getByLabelText("Ghi chú"), { target: { value: "gọi lúc chiều" } });
    expect(saveBtn(dlg).disabled).toBe(false);
    fireEvent.click(saveBtn(dlg));
    await waitFor(() => {
      expect(fake.writes).toHaveLength(1);
    });
    const w = fake.writes[0];
    expect(w?.path).toBe(`/api/v1/callback-tasks/${taskId(1)}/outcomes`);
    expect(w?.key).toBeTruthy();
    expect(w?.body).toEqual({
      outcome: "no_answer",
      version: 1,
      note: "gọi lúc chiều",
      nextCallAt: "2026-11-23T08:00:00.000Z",
    });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    // Chip chỉ ghi "Đang xử lý"; giờ hẹn gọi lại ở dòng phụ dưới chip.
    await within(await rowOf("DH0001001")).findByText(/gọi lại 15:00/);
    expect(within(await rowOf("DH0001001")).getByText("Đang xử lý")).toBeTruthy();
  });

  it("'Lưu và sang đơn tiếp': lưu xong khung mở việc liền sau; việc cuối cùng thì nút là 'Lưu kết quả'", async () => {
    const fake = installFake({ tasks: [task(1, -3), task(2, -2)] });
    renderAt("/ops/callbacks");
    const dlg = await openDrawer("DH0001001");
    expect(within(dlg).getByText(/DH0001001 · Khách 1/)).toBeTruthy();
    fireEvent.click(within(dlg).getByLabelText("Khách nhận, giao lại"));
    fireEvent.click(saveBtn(dlg, "Lưu và sang đơn tiếp"));
    await waitFor(() => {
      expect(fake.writes).toHaveLength(1);
    });
    await screen.findByText(/DH0001002 · Khách 2/);
    expect(screen.getByRole("dialog").textContent).not.toContain("DH0001001");
    expect(saveBtn(screen.getByRole("dialog")).disabled).toBe(true);
    expect(fake.writes[0]?.body).toEqual({ outcome: "redeliver", version: 1 });
  });

  it("'Khách hẹn gọi lại' đòi giờ; 'Giao lại tới địa chỉ mới' đòi địa chỉ, tỉnh, xã", async () => {
    installFake({ tasks: [task(1, -3)] });
    renderAt("/ops/callbacks");
    const dlg = await openDrawer("DH0001001");
    fireEvent.click(within(dlg).getByLabelText("Khách hẹn gọi lại"));
    expect(within(dlg).getByText("Chọn giờ gọi lại")).toBeTruthy();
    expect(saveBtn(dlg).disabled).toBe(true);
    fireEvent.click(within(dlg).getByLabelText("Giao lại tới địa chỉ mới"));
    await waitFor(() => {
      expect(within(dlg).getByText("Nhập địa chỉ mới")).toBeTruthy();
    });
    expect(saveBtn(dlg).disabled).toBe(true);
  });

  it("409 version_conflict: giữ khung, hiện câu tiếng Việt, tải lại danh sách, lưu lại gửi version mới", async () => {
    const fake = installFake({ tasks: [task(1, -3)] });
    fake.replies.push({ status: 409, body: { error: "version_conflict", request_id: "t" } });
    renderAt("/ops/callbacks");
    const dlg = await openDrawer("DH0001001");
    const before = fake.listCalls.length;
    fireEvent.click(within(dlg).getByLabelText("Khách nhận, giao lại"));
    // Người khác vừa sửa việc này: máy chủ đã ở version 2 (Task 519).
    const t = fake.tasks[0];
    if (t === undefined) throw new Error("thiếu việc");
    t.version = 2;
    fireEvent.click(saveBtn(dlg));
    await within(dlg).findByText(/Người khác vừa sửa mục này/);
    await waitFor(() => {
      expect(fake.listCalls.length).toBeGreaterThan(before);
    });
    // Danh sách đã tải lại: khung còn mở gửi version mới, không 409 lặp lại.
    await waitFor(() => {
      const again = within(dlg).queryByRole<HTMLButtonElement>("button", { name: /^Lưu kết quả/ });
      if (again !== null && fake.writes.length < 2) fireEvent.click(again);
      expect(fake.writes).toHaveLength(2);
    });
    expect(fake.writes[0]?.body).toMatchObject({ version: 1 });
    expect(fake.writes[1]?.body).toMatchObject({ version: 2 });
  });

  it("'Giao lại tới địa chỉ mới': thân gửi newAddress gồm người nhận, SĐT của đơn, địa chỉ, tỉnh, xã (Task 519)", async () => {
    const fake = installFake({ tasks: [task(1, -3)] });
    renderAt("/ops/callbacks");
    const dlg = await openDrawer("DH0001001");
    fireEvent.click(within(dlg).getByLabelText("Giao lại tới địa chỉ mới"));
    fireEvent.change(await within(dlg).findByLabelText(/^Địa chỉ mới/), { target: { value: "Tầng 5, 89 Láng Hạ" } });
    const province = within(dlg).getByLabelText("Tỉnh *");
    await within(province).findByRole("option", { name: "Hà Nội" });
    fireEvent.change(province, { target: { value: "01" } });
    const ward = within(dlg).getByLabelText("Xã/phường *");
    fireEvent.focus(ward);
    fireEvent.change(ward, { target: { value: "Láng" } });
    fireEvent.click(await within(dlg).findByRole("option", { name: "Phường Láng Hạ" }));
    await waitFor(() => {
      expect(saveBtn(dlg).disabled).toBe(false);
    });
    fireEvent.click(saveBtn(dlg));
    await waitFor(() => {
      expect(fake.writes).toHaveLength(1);
    });
    expect(fake.writes[0]?.body).toEqual({
      outcome: "redeliver_new_address",
      version: 1,
      newAddress: {
        name: "Trần Thị Thu Hà",
        phone: fake.orderPhone,
        line: "Tầng 5, 89 Láng Hạ",
        provinceCode: "01",
        wardCode: "00163",
      },
    });
  });

  it("G3: 'Nhận việc' không còn trên dòng, nằm ở chân khung gọi (chỉ khi chưa ai nhận), giao cho chính mình kèm version; 'Giao cho…' chỉ hiện cho người quản lý nhân viên", async () => {
    const fake = installFake({ tasks: [task(1, -3), task(2, -2, { assignee: { id: AN, name: "Trần Minh An" } })] });
    renderAt("/ops/callbacks");
    const row = await rowOf("DH0001001");
    expect(within(row).queryByRole("button", { name: "Nhận việc" })).toBeNull();
    const taken = await openDrawer("DH0001002");
    expect(within(taken).queryByRole("button", { name: "Nhận việc" })).toBeNull();
    fireEvent.click(within(taken).getByRole("button", { name: "Đóng" }));
    const dlg = await openDrawer("DH0001001");
    fireEvent.click(within(dlg).getByRole("button", { name: "Nhận việc" }));
    await waitFor(() => {
      expect(fake.writes).toHaveLength(1);
    });
    expect(fake.writes[0]?.body).toEqual({ assigneeId: ME, version: 1 });
    await within(await rowOf("DH0001001")).findByText("Tôi (bạn)");
    expect(within(dlg).queryByRole("button", { name: "Giao cho…" })).toBeNull();
  });

  it("G2: bốn trạng thái nằm trong một ô chọn 'Trạng thái' (mặc định Đang mở), không còn hàng nút", async () => {
    installFake({ tasks: [task(1, 5)] });
    renderAt("/ops/callbacks");
    await rowOf("DH0001001");
    const select = screen.getByLabelText("Trạng thái");
    expect(
      within(select)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Đang mở", "Chưa xử lý", "Đang xử lý", "Đã xong"]);
    expect(screen.queryByRole("radio", { name: "Đang xử lý" })).toBeNull();
  });

  it("G1: không còn hàng thẻ chuyển danh sách; số việc mở và quá hạn nằm dưới tiêu đề", async () => {
    installFake({
      tasks: [task(1, 5)],
      counts: { review: 6, stuck: 4, callbacksOpen: 1, callbacksOverdue: 3, inDoubt: 0, carrierCancelled: 0 },
    });
    renderAt("/ops/callbacks");
    await rowOf("DH0001001");
    expect(screen.queryByRole("tablist")).toBeNull();
    await screen.findByText(/1 việc mở · 3 quá hạn/);
  });

  it("'Giao cho…' chỉ liệt kê nhân viên đang hoạt động có vai trò gọi lại khách", async () => {
    const fake = installFake({
      tasks: [task(1, -3, { assignee: { id: DUC, name: "Lê Văn Đức" } })],
      grants: grantsOf(...WORKER, "identity.users.manage"),
      roles: [role("sale", ["fulfillment.callbacks.work"]), role("warehouse", ["inventory.read"])],
      staff: [
        staff(AN, "Trần Minh An", "sale"),
        staff(DUC, "Lê Văn Đức", "warehouse"),
        staff("0195f3b2-0000-7000-8000-0000000000e4", "Đã khóa", "sale", "locked"),
      ],
    });
    renderAt("/ops/callbacks");
    const drawer = await openDrawer("DH0001001");
    fireEvent.click(within(drawer).getByRole("button", { name: "Giao cho…" }));
    const dlg = (await screen.findAllByRole("dialog")).find((d) => within(d).queryByText("Giao việc cho người khác"));
    if (dlg === undefined) throw new Error("không thấy hộp giao việc");
    const select = await within(dlg).findByLabelText(/^Người nhận việc/);
    const names = within(select)
      .getAllByRole("option")
      .map((o) => o.textContent);
    expect(names).toEqual(["Chọn nhân viên", "Trần Minh An"]);
    fireEvent.change(select, { target: { value: AN } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Giao" }));
    await waitFor(() => {
      expect(fake.writes).toHaveLength(1);
    });
    expect(fake.writes[0]?.body).toEqual({ assigneeId: AN, version: 1 });
  });

  it("lỗi 403 hiện câu lỗi, không vẽ như danh sách rỗng; danh sách rỗng có câu riêng", async () => {
    const fake = installFake({ tasks: [] });
    fake.failReads.push(/callback-tasks/);
    renderAt("/ops/callbacks");
    await screen.findByRole("alert");
    expect(screen.queryByText("Không có đơn cần gọi lại")).toBeNull();
    cleanup();
    installFake({ tasks: [] });
    renderAt("/ops/callbacks");
    await screen.findByText("Không có đơn cần gọi lại");
  });

  it("bộ lọc 'Chưa ai nhận' bỏ các việc đã có người; số dưới tiêu đề theo báo hiệu callback_task.changed", async () => {
    const fake = installFake({
      tasks: [task(1, 5), task(2, 6, { assignee: { id: AN, name: "Trần Minh An" } })],
      counts: { review: 6, stuck: 4, callbacksOpen: 1, callbacksOverdue: 0, inDoubt: 0, carrierCancelled: 0 },
    });
    const { qc } = renderAt("/ops/callbacks");
    await rowOf("DH0001001");
    fireEvent.click(screen.getByRole("radio", { name: "Chưa ai nhận" }));
    await waitFor(() => {
      expect(codes()).toEqual(["DH0001001"]);
    });
    fake.counts = { review: 6, stuck: 4, callbacksOpen: 12, callbacksOverdue: 3, inDoubt: 0, carrierCancelled: 0 };
    act(() => {
      onRealtimeChanged(qc, { topic: "callback_task.changed", entity: { type: "callback_task", id: "x" } });
    });
    await screen.findByText(/12 việc mở · 3 quá hạn/);
  });

  it("'Chưa ai nhận' khi 50 việc đầu đều có người nhận mà còn con trỏ: tự lấy trang kế, không báo rỗng", async () => {
    const mine = { id: AN, name: "Trần Minh An" };
    installFake({
      tasks: [...Array.from({ length: 50 }, (_, i) => task(i, i + 1, { assignee: mine })), task(60, 61)],
    });
    renderAt("/ops/callbacks");
    await rowOf("DH0001001");
    fireEvent.click(screen.getByRole("radio", { name: "Chưa ai nhận" }));
    await waitFor(() => {
      expect(codes()).toEqual(["DH0001060"]);
    });
    expect(screen.queryByText("Không có đơn cần gọi lại")).toBeNull();
  });
});
