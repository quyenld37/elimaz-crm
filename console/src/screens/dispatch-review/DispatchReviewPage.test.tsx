// @vitest-environment jsdom
// Màn Cần duyệt trước khi gửi (Task 583): lý do (chặn trước cảnh báo), số đếm, lọc nhóm/mã/"đã đổi" đi lên máy chủ,
// rỗng/lỗi/xem thêm, quyền (ẩn Gửi, Hủy), H1 khóa Gửi kèm lý do, Gửi (tài khoản mặc định theo hãng dự kiến, createShipment),
// Hủy (version đang xem), banner chạy bóng chỉ khi có quyền cài đặt.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { sendBlockedReason, waitText } from "./dispatchReviewData";
import { STAFF, grantsOf, installFake, item, renderAt, type Fake } from "./dispatchReviewTestkit";

let fake: Fake;
beforeEach(() => {
  fake = installFake();
});
afterEach(() => {
  cleanup();
});

const PATH = "/ops/dispatch-review";
const lastQuery = () => fake.listQueries[fake.listQueries.length - 1];

describe("Cần duyệt trước khi gửi", () => {
  it("hiện đơn, mọi lý do (cảnh báo có chú thích), số đếm trên thẻ nhóm", async () => {
    fake.counts = { total: 14, customer: 6, order: 7, address: 2, stock: 1, changed: 2 };
    renderAt(PATH);
    await screen.findByText("WEB-20481");
    expect(screen.getByText("Website")).toBeTruthy();
    const why = screen.getByRole("list", { name: "Lý do của đơn WEB-20481" });
    expect(within(why).getByText("D1")).toBeTruthy();
    expect(within(why).getByText("COD 2.100.000đ vượt 1.500.000đ")).toBeTruthy();
    expect(within(why).getByText("Địa chỉ này có khách khác từng hoàn")).toBeTruthy();
    expect(within(why).getByText("(cảnh báo)")).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Tất cả/ }).textContent).toContain("14");
    expect(screen.getByRole("tab", { name: /Khách/ }).textContent).toContain("6");
    expect(screen.getByRole("tab", { name: /Kho/ }).textContent).toContain("1");
  });

  it("đơn đã đổi sau khi chấm có nhãn riêng", async () => {
    fake.items = [item(1, { changed: true })];
    renderAt(PATH);
    await screen.findByText("Đơn đã đổi, chờ chấm lại");
  });

  it("lọc: nhóm, mã đơn, đơn đã đổi đều đi lên máy chủ; bỏ từng bộ lọc thì không gửi nữa", async () => {
    renderAt(PATH);
    await screen.findByText("WEB-20481");
    expect(lastQuery()?.has("group")).toBe(false);
    fireEvent.click(screen.getByRole("tab", { name: /Khách/ }));
    await waitFor(() => {
      expect(lastQuery()?.get("group")).toBe("customer");
    });
    fireEvent.change(screen.getByRole("searchbox", { name: "Tìm mã đơn" }), { target: { value: "WEB-2048" } });
    fireEvent.keyDown(screen.getByRole("searchbox", { name: "Tìm mã đơn" }), { key: "Enter" });
    await waitFor(() => {
      expect(lastQuery()?.get("code")).toBe("WEB-2048");
    });
    fireEvent.click(screen.getByRole("button", { name: "Lọc" }));
    fireEvent.click(screen.getByLabelText(/Đơn đã đổi sau khi chấm/));
    await waitFor(() => {
      expect(lastQuery()?.get("changed")).toBe("true");
    });
    fireEvent.click(screen.getByRole("button", { name: `Bỏ lọc Đơn đã đổi sau khi chấm` }));
    fireEvent.click(screen.getByRole("tab", { name: /Tất cả/ }));
    await waitFor(() => {
      const q = lastQuery();
      expect(q?.has("group")).toBe(false);
      expect(q?.has("changed")).toBe(false);
      expect(q?.get("code")).toBe("WEB-2048");
    });
  });

  it("rỗng thật: câu hướng dẫn; lỗi máy chủ không vẽ như rỗng", async () => {
    fake.items = [];
    fake.counts = { total: 0, customer: 0, order: 0, address: 0, stock: 0, changed: 0 };
    renderAt(PATH);
    await screen.findByText("Không có đơn nào cần duyệt");
    cleanup();
    fake.listStatus = 500;
    renderAt(PATH);
    await screen.findByText("Không tải được danh sách");
    expect(screen.queryByText("Không có đơn nào cần duyệt")).toBeNull();
  });

  it("còn trang sau thì có nút Tải thêm và nối tiếp, không trùng", async () => {
    fake.items = [item(1), item(2), item(3)];
    fake.pageSize = 2;
    renderAt(PATH);
    await screen.findByText("WEB-20482");
    expect(screen.queryByText("WEB-20483")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Tải thêm/ }));
    await screen.findByText("WEB-20483");
    expect(screen.getAllByText(/^WEB-2048/)).toHaveLength(3);
  });

  it("thiếu quyền ship / order.cancel thì ẩn Gửi, Hủy; Mở đơn luôn có", async () => {
    fake.grants = grantsOf("fulfillment.read");
    renderAt(PATH);
    await screen.findByText("WEB-20481");
    expect(screen.queryByRole("button", { name: "Gửi…" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Hủy đơn" })).toBeNull();
    expect(screen.getByRole("link", { name: "Mở đơn" }).getAttribute("href")).toBe("/don/o-1");
  });

  it("H1 (thiếu hàng giữ) khóa nút Gửi và nói lý do", async () => {
    fake.items = [item(1, { reasons: [{ code: "H1", status: "block", reason: "Thiếu 1 hàng giữ" }] })];
    renderAt(PATH);
    await screen.findByText("WEB-20481");
    const send = screen.getByRole("button", { name: "Gửi…" });
    expect(send.hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("Hàng giữ cho đơn không còn đủ ở kho")).toBeTruthy();
  });

  it("Gửi: chọn sẵn tài khoản của hãng dự kiến, bỏ tài khoản tắt, createShipment kèm khóa chống trùng", async () => {
    renderAt(PATH);
    await screen.findByText("WEB-20481");
    fireEvent.click(screen.getByRole("button", { name: "Gửi…" }));
    const dlg = await screen.findByRole("dialog", { name: /Gửi đơn WEB-20481/ });
    expect(within(dlg).getByText(/D1: COD 2.100.000đ vượt/)).toBeTruthy();
    expect(within(dlg).queryByText(/K8:/)).toBeNull(); // cảnh báo không nhắc như lý do chặn
    const select = await within(dlg).findByLabelText<HTMLSelectElement>("Tài khoản hãng");
    await waitFor(() => {
      expect(select.value).toBe("a-2");
    });
    expect(within(select).queryByText("Tài khoản tạm dừng")).toBeNull();
    fireEvent.click(within(dlg).getByRole("button", { name: "Gửi hãng" }));
    await waitFor(() => {
      expect(fake.writes).toHaveLength(1);
    });
    const w = fake.writes[0];
    expect(w?.method).toBe("POST");
    expect(w?.path).toBe("/api/v1/orders/o-1/shipments");
    expect(w?.body).toEqual({ carrierAccountId: "a-2" });
    expect(w?.key).toBeTruthy();
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: /Gửi đơn/ })).toBeNull();
    });
  });

  it("Gửi bị từ chối (409): giữ hộp, hiện câu báo, không đóng", async () => {
    fake.replies = [{ status: 409, body: { error: "shipment_exists", request_id: "t" } }];
    renderAt(PATH);
    await screen.findByText("WEB-20481");
    fireEvent.click(screen.getByRole("button", { name: "Gửi…" }));
    const dlg = await screen.findByRole("dialog", { name: /Gửi đơn/ });
    await within(dlg).findByLabelText("Tài khoản hãng");
    fireEvent.click(within(dlg).getByRole("button", { name: "Gửi hãng" }));
    await within(dlg).findByRole("alert");
    expect(screen.getByRole("dialog", { name: /Gửi đơn/ })).toBeTruthy();
  });

  it("Hủy đơn: gửi đúng version đang xem và lý do", async () => {
    renderAt(PATH);
    await screen.findByText("WEB-20481");
    fireEvent.click(screen.getByRole("button", { name: "Hủy đơn" }));
    const dlg = await screen.findByRole("dialog", { name: "Hủy đơn WEB-20481?" });
    fireEvent.change(within(dlg).getByLabelText("Lý do hủy"), { target: { value: "unreachable" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Hủy đơn" }));
    await waitFor(() => {
      expect(fake.writes).toHaveLength(1);
    });
    const w = fake.writes[0];
    expect(w?.path).toBe("/api/v1/orders/o-1/cancel");
    expect(w?.body).toEqual({ version: 3, reason: "unreachable" });
    expect(w?.key).toBeTruthy();
  });

  it("banner chạy bóng chỉ hiện khi người xem có quyền cài đặt tự gửi", async () => {
    renderAt(PATH);
    await screen.findByText("WEB-20481");
    expect(screen.queryByText(/Chạy thử bóng đang bật/)).toBeNull();
    cleanup();
    fake.grants = grantsOf(...STAFF, "fulfillment.auto_dispatch.manage");
    renderAt(PATH);
    await screen.findByText(/Chạy thử bóng đang bật/);
  });
});

describe("dispatchReviewData", () => {
  it("waitText: phút, giờ, ngày", () => {
    const t0 = Date.parse("2026-11-29T01:00:00Z");
    const at = (min: number) => t0 + min * 60_000;
    expect(waitText("2026-11-29T01:00:00Z", at(0))).toBe("vừa xong");
    expect(waitText("2026-11-29T01:00:00Z", at(42))).toBe("42 phút");
    expect(waitText("2026-11-29T01:00:00Z", at(120))).toBe("2 giờ");
    expect(waitText("2026-11-29T01:00:00Z", at(125))).toBe("2 giờ 5 phút");
    expect(waitText("2026-11-29T01:00:00Z", at(3 * 24 * 60))).toBe("3 ngày");
    expect(waitText("hỏng", at(1))).toBe("");
  });

  it("sendBlockedReason: chỉ H1 chặn (cảnh báo H1 thì không)", () => {
    const h = (status: "block" | "missing" | "warn") => item(1, { reasons: [{ code: "H1", status, reason: "x" }] });
    expect(sendBlockedReason(h("block"))).toBeTruthy();
    expect(sendBlockedReason(h("missing"))).toBeTruthy();
    expect(sendBlockedReason(h("warn"))).toBeUndefined();
    expect(sendBlockedReason(item(1))).toBeUndefined();
  });
});
