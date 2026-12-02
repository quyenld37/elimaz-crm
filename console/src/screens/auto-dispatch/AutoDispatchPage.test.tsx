// @vitest-environment jsdom
// Màn Tự gửi hãng (Task 580): giá trị mặc định (TẮT, chạy bóng), ô sai khoảng khóa nút lưu, thân PUT đúng (tỷ lệ theo
// %, giờ chốt), khóa ô "chạy thử bóng" khi thiếu quyền Chủ, 409 tải lại, nhật ký đổi cài đặt (mô tả tiếng Việt, xem thêm).
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AutoDispatchChange } from "../../api";
import { DialogHost, clearDialogs } from "../../ui";
import { OWNER, grantsOf, installFake, renderAt, type Fake } from "./autoDispatchTestkit";

let fake: Fake;
beforeEach(() => {
  fake = installFake();
});
afterEach(() => {
  clearDialogs();
  cleanup();
});

const saveBtn = () => screen.getByRole("button", { name: "Lưu cài đặt" });
const firstWrite = async () => {
  await waitFor(() => {
    expect(fake.writes).toHaveLength(1);
  });
  const w = fake.writes[0];
  if (w === undefined) throw new Error("chưa có yêu cầu ghi");
  return w;
};
const input = (label: string) => screen.getByLabelText<HTMLInputElement>(label);

describe("tự gửi hãng", () => {
  it("G7: ba thẻ Cài đặt / Báo cáo chạy bóng (chỉ khi đang bóng) / Nhật ký; chuyển thẻ không mất thay đổi chưa lưu", async () => {
    renderAt("/settings/auto-dispatch");
    await screen.findByText("Tự gửi đang tắt.");
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "Cài đặt",
      "Báo cáo chạy bóng",
      "Nhật ký đổi cài đặt",
    ]);
    fireEvent.change(input("Giữ đơn trước khi tự gửi (phút)"), { target: { value: "50" } });
    fireEvent.click(screen.getByRole("tab", { name: "Nhật ký đổi cài đặt" }));
    await screen.findByText("Chưa có lần đổi nào.");
    fireEvent.click(screen.getByRole("tab", { name: "Cài đặt" }));
    expect(input("Giữ đơn trước khi tự gửi (phút)").value).toBe("50");
  });

  it("G8: lưu khi đã tắt chạy bóng của cài đặt đang lưu thì hỏi 'Bắt đầu gửi thật?' trước; Quay lại không lưu", async () => {
    fake.grants = grantsOf(...OWNER);
    render(<DialogHost />); // hộp xác nhận do khung dựng ở app thật
    renderAt("/settings/auto-dispatch");
    await screen.findByText("Tự gửi đang tắt.");
    fireEvent.click(screen.getByLabelText(/^Tự gửi toàn shop/));
    fireEvent.click(screen.getByLabelText(/Chạy thử bóng/));
    fireEvent.click(saveBtn());
    const dlg = await screen.findByRole("alertdialog", { name: "Bắt đầu gửi thật?" });
    fireEvent.click(within(dlg).getByRole("button", { name: "Quay lại" }));
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog", { name: "Bắt đầu gửi thật?" })).toBeNull();
    });
    expect(fake.writes).toHaveLength(0);
    fireEvent.click(saveBtn());
    fireEvent.click(
      within(await screen.findByRole("alertdialog", { name: "Bắt đầu gửi thật?" })).getByRole("button", {
        name: "Lưu và gửi thật",
      }),
    );
    const w = await firstWrite();
    expect(w.body).toMatchObject({ enabled: true, shadow: false });
  });

  it("mặc định: tắt, giá trị đang lưu, nút lưu khóa", async () => {
    renderAt("/settings/auto-dispatch");
    await screen.findByText("Tự gửi đang tắt.");
    expect(screen.getByText("Đang dùng mặc định (chưa lưu lần nào)")).toBeTruthy();
    expect(input("Giữ đơn trước khi tự gửi (phút)").value).toBe("45");
    expect(input("K1: Tỷ lệ hoàn từ (%)").value).toBe("25");
    expect(input("D1: Tiền thu hộ trên (đ)").value).toBe("1500000");
    expect(input("Thẻ chặn tự gửi").value).toBe("Bom hàng, Không gửi tự động");
    expect(saveBtn().hasAttribute("disabled")).toBe(true);
  });

  it("sửa ngưỡng và bật chạy bóng: thân PUT đủ, version gửi nguyên, giờ chốt theo phút", async () => {
    renderAt("/settings/auto-dispatch");
    await screen.findByText("Tự gửi đang tắt.");
    fireEvent.click(screen.getByLabelText(/^Tự gửi toàn shop/));
    fireEvent.change(input("D1: Tiền thu hộ trên (đ)"), { target: { value: "2000000" } });
    fireEvent.change(input("K1: Tỷ lệ hoàn từ (%)"), { target: { value: "12.5" } });
    fireEvent.click(screen.getByLabelText(/Có lô cuối/));
    fireEvent.change(input("Giờ chốt"), { target: { value: "14:00" } });
    fireEvent.change(input("Thẻ khách quen"), { target: { value: "Khách quen, VIP" } });
    fireEvent.click(saveBtn());
    const w = await firstWrite();
    expect([w.method, w.path]).toEqual(["PUT", "/api/v1/fulfillment-auto-dispatch/settings"]);
    expect(w.key).toEqual(expect.any(String));
    expect(w.body).toMatchObject({
      version: 0,
      enabled: true,
      shadow: true,
      cutoffMinute: 840,
      trustTags: ["Khách quen", "VIP"],
      blockTags: ["Bom hàng", "Không gửi tự động"],
      holdMinutes: 45,
      workStartMinute: 480,
      workEndMinute: 1200,
      rules: {
        D1: { enabled: true, params: { codAmount: 2000000 } },
        K1: { enabled: true, params: { rateBp: 1250, minFinished: 2 } },
      },
    });
    expect(await screen.findByText("Đã lưu cài đặt.")).toBeTruthy();
  });

  it("ngoài khoảng: lỗi tại ô, khóa nút, không gửi", async () => {
    renderAt("/settings/auto-dispatch");
    await screen.findByText("Tự gửi đang tắt.");
    fireEvent.change(input("Giữ đơn trước khi tự gửi (phút)"), { target: { value: "61" } });
    expect(input("Giữ đơn trước khi tự gửi (phút)").getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("Nhập từ 30 đến 60 phút")).toBeTruthy();
    fireEvent.change(input("K1: Tỷ lệ hoàn từ (%)"), { target: { value: "0" } });
    expect(screen.getByText("Nhập từ 0.01% đến 100%")).toBeTruthy();
    fireEvent.change(input("Thẻ khách quen"), { target: { value: "bom hàng" } });
    expect(screen.getByText("Một thẻ không thể vừa chặn vừa ưu tiên")).toBeTruthy();
    expect(saveBtn().hasAttribute("disabled")).toBe(true);
    expect(fake.writes).toHaveLength(0);
  });

  it("giờ kết thúc không sau giờ bắt đầu → lỗi; giờ chốt ngoài khung → lỗi", async () => {
    renderAt("/settings/auto-dispatch");
    await screen.findByText("Tự gửi đang tắt.");
    fireEvent.change(input("Ngừng gửi lúc"), { target: { value: "07:00" } });
    expect(screen.getByText("Giờ kết thúc phải sau giờ bắt đầu")).toBeTruthy();
    fireEvent.change(input("Ngừng gửi lúc"), { target: { value: "20:00" } });
    fireEvent.click(screen.getByLabelText(/Có lô cuối/));
    fireEvent.change(input("Giờ chốt"), { target: { value: "21:00" } });
    expect(screen.getByText("Giờ chốt phải nằm trong khung giờ làm")).toBeTruthy();
    expect(saveBtn().hasAttribute("disabled")).toBe(true);
  });

  it("Quản lý (không go_live): ô chạy thử bóng khóa khi đang bóng; Chủ thì bỏ được", async () => {
    const { unmount } = renderAt("/settings/auto-dispatch");
    await screen.findByText("Tự gửi đang tắt.");
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLInputElement>(/Chạy thử bóng/).disabled).toBe(true);
    });
    expect(screen.getByText(/Chỉ Chủ được bật gửi thật/)).toBeTruthy();
    unmount();
    cleanup();
    fake.grants = grantsOf(...OWNER);
    renderAt("/settings/auto-dispatch");
    await screen.findByText("Tự gửi đang tắt.");
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLInputElement>(/Chạy thử bóng/).disabled).toBe(false);
    });
    fireEvent.click(screen.getByLabelText(/^Tự gửi toàn shop/));
    fireEvent.click(screen.getByLabelText(/Chạy thử bóng/));
    expect(screen.getByText("Đang tự gửi thật.")).toBeTruthy();
  });

  it("409 version_conflict → câu tải lại", async () => {
    fake.replies.push({ status: 409, body: { error: "version_conflict", request_id: "t" } });
    renderAt("/settings/auto-dispatch");
    await screen.findByText("Tự gửi đang tắt.");
    fireEvent.click(screen.getByLabelText(/^Tự gửi toàn shop/));
    fireEvent.click(saveBtn());
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByRole("button", { name: "Tải lại" })).toBeTruthy();
    expect(alert.textContent).toMatch(/Cài đặt vừa được người khác sửa/);
  });

  it("nhật ký: mô tả tiếng Việt, tên người, xem thêm trang sau", async () => {
    const row = (v: number, changes: AutoDispatchChange["changes"]): AutoDispatchChange => ({
      id: `0195f3b2-0000-7000-8000-00000000000${String(v)}`,
      versionBefore: v - 1,
      versionAfter: v,
      changedAt: "2026-11-29T03:00:00Z",
      changedByName: "Lan",
      changes,
    });
    fake.changes = [
      row(2, [
        { field: "rules.D1.params.codAmount", old: "1500000", new: "2000000" },
        { field: "cutoffMinute", old: "null", new: "840" },
        { field: "enabled", old: "false", new: "true" },
      ]),
      row(1, [{ field: "holdMinutes", old: "45", new: "40" }]),
    ];
    renderAt("/settings/auto-dispatch");
    fireEvent.click(await screen.findByRole("tab", { name: "Nhật ký đổi cài đặt" }));
    expect(await screen.findByText("Luật D1 — Tiền thu hộ trên: 1.500.000 đ → 2.000.000 đ")).toBeTruthy();
    expect(screen.getByText("Giờ chốt: tắt → 14:00")).toBeTruthy();
    expect(screen.getByText("Tự gửi toàn shop: tắt → bật")).toBeTruthy();
    expect(screen.getAllByText(/Lan/)).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Xem thêm" }));
    expect(await screen.findByText("Thời gian giữ đơn (phút): 45 → 40")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Xem thêm" })).toBeNull();
  });
});
