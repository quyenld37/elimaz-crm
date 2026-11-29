// @vitest-environment jsdom
// Thẻ "Trạng thái từng hãng" của màn Tự gửi hãng (Task 602): cầu dao đóng/mở/nửa mở theo máy chủ, lý do, lúc mở, nút
// "Mở lại" chỉ cho Chủ (quyền go_live) kèm hỏi xác nhận, lỗi tải có trạng thái riêng, hãng tắt tay hiện riêng.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DialogHost, clearDialogs } from "../../ui";
import { OWNER, grantsOf, installFake, renderAt, type Fake } from "./autoDispatchTestkit";

let fake: Fake;
beforeEach(() => {
  fake = installFake();
  render(<DialogHost />); // hộp xác nhận do khung dựng ở app thật
});
afterEach(() => {
  clearDialogs();
  cleanup();
});

const openBreaker = {
  carrierKey: "viettelpost",
  status: "open" as const,
  failures: 3,
  openedAt: "2026-11-30T03:00:00Z",
  openUntil: "2026-11-30T03:10:00Z",
  lastFailure: "timeout",
};
const card = async () => within(await screen.findByRole("region", { name: "Trạng thái từng hãng" }));

describe("trạng thái cầu dao theo hãng", () => {
  it("chưa có dòng cầu dao: hãng trong cài đặt hiện Đang chạy, không có nút Mở lại", async () => {
    renderAt("/settings/auto-dispatch");
    const c = await card();
    expect(await c.findByText("Viettel Post")).toBeTruthy();
    expect(c.getByText("Đang chạy")).toBeTruthy();
    expect(c.queryByRole("button", { name: /Mở lại/ })).toBeNull();
  });

  it("cầu dao đang mở: chip Đang dừng, lý do tiếng Việt, số lỗi; Quản lý thấy nhưng không có nút", async () => {
    fake.breakers = { items: [openBreaker], threshold: 3, openForMinutes: 10 };
    renderAt("/settings/auto-dispatch");
    const c = await card();
    expect(await c.findByText("Đang dừng")).toBeTruthy();
    expect(c.getByText(/3 lỗi liên tiếp/)).toBeTruthy();
    expect(c.getByText(/hãng trả lời quá chậm/)).toBeTruthy();
    expect(c.queryByRole("button", { name: /Mở lại/ })).toBeNull();
    expect(c.getByText(/Chỉ Chủ được mở lại/)).toBeTruthy();
  });

  it("nửa mở: chip Đang thử lại", async () => {
    fake.breakers = { items: [{ ...openBreaker, status: "half_open" }], threshold: 3, openForMinutes: 10 };
    renderAt("/settings/auto-dispatch");
    expect(await (await card()).findByText("Đang thử lại")).toBeTruthy();
  });

  it("Chủ mở lại: hỏi xác nhận, POST đúng đường dẫn kèm khóa chống trùng, hãng về Đang chạy", async () => {
    fake.grants = grantsOf(...OWNER);
    fake.breakers = { items: [openBreaker], threshold: 3, openForMinutes: 10 };
    renderAt("/settings/auto-dispatch");
    const c = await card();
    fireEvent.click(await c.findByRole("button", { name: "Mở lại Viettel Post" }));
    const dlg = within(await screen.findByRole("alertdialog", { name: "Mở lại Viettel Post?" }));
    expect(fake.writes).toHaveLength(0);
    fireEvent.click(dlg.getByRole("button", { name: "Mở lại hãng" }));
    await waitFor(() => {
      expect(fake.writes).toHaveLength(1);
    });
    expect([fake.writes[0]?.method, fake.writes[0]?.path]).toEqual([
      "POST",
      "/api/v1/fulfillment-auto-dispatch/breakers/viettelpost/reset",
    ]);
    expect(fake.writes[0]?.key).toEqual(expect.any(String));
    expect(await c.findByText("Đang chạy")).toBeTruthy();
    expect(c.queryByRole("button", { name: /Mở lại/ })).toBeNull();
  });

  it("bấm Quay lại ở hộp xác nhận: không gửi yêu cầu", async () => {
    fake.grants = grantsOf(...OWNER);
    fake.breakers = { items: [openBreaker], threshold: 3, openForMinutes: 10 };
    renderAt("/settings/auto-dispatch");
    fireEvent.click(await (await card()).findByRole("button", { name: "Mở lại Viettel Post" }));
    const dlg = within(await screen.findByRole("alertdialog", { name: "Mở lại Viettel Post?" }));
    fireEvent.click(dlg.getByRole("button", { name: "Quay lại" }));
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });
    expect(fake.writes).toHaveLength(0);
  });

  it("mở lại bị từ chối: hiện lỗi, hãng vẫn Đang dừng", async () => {
    fake.grants = grantsOf(...OWNER);
    fake.breakers = { items: [openBreaker], threshold: 3, openForMinutes: 10 };
    fake.replies.push({ status: 404, body: { error: "not_found", request_id: "t" } });
    renderAt("/settings/auto-dispatch");
    const c = await card();
    fireEvent.click(await c.findByRole("button", { name: "Mở lại Viettel Post" }));
    fireEvent.click(
      within(await screen.findByRole("alertdialog", { name: "Mở lại Viettel Post?" })).getByRole("button", {
        name: "Mở lại hãng",
      }),
    );
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(c.getByText("Đang dừng")).toBeTruthy();
  });

  it("hãng tắt tay trong cài đặt: chip Tắt tay, không lẫn với cầu dao", async () => {
    fake.settings = { ...fake.settings, carriers: { viettelpost: false } };
    renderAt("/settings/auto-dispatch");
    expect(await (await card()).findByText("Tắt tay")).toBeTruthy();
  });

  it("không tải được cầu dao: trạng thái lỗi riêng, phần còn lại của màn vẫn dùng được", async () => {
    fake.breakersStatus = 500;
    renderAt("/settings/auto-dispatch");
    const c = await card();
    expect(await c.findByRole("button", { name: /Thử lại/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Lưu cài đặt" })).toBeTruthy();
  });
});
