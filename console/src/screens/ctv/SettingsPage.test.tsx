// @vitest-environment jsdom
// Cài đặt CTV: lưu gửi toàn bộ cài đặt kèm version; thiếu điều kiện thì nêu danh sách; sổ lệch hiện Mở khóa.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { grantsOf, installFake, renderAt, settings, type Fake } from "./ctvTestkit";

let fake: Fake;
beforeEach(() => {
  fake = installFake();
  fake.grants = grantsOf("affiliate.settings.manage");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Cài đặt CTV", () => {
  it("chọn chế độ Thử rồi Lưu: gửi toàn bộ cài đặt và version", async () => {
    renderAt("/ctv/cai-dat");
    const radio = await screen.findByRole("radio", { name: /Thử/ });
    await waitFor(() => {
      expect((radio as HTMLInputElement).disabled).toBe(false);
    });
    fireEvent.click(radio);
    expect(await screen.findByText("Chưa đủ điều kiện để mở chương trình")).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Lưu" }));
    await waitFor(() => {
      expect(fake.writes.length).toBe(1);
    });
    expect(fake.writes[0]?.body).toMatchObject({
      mode: "pilot",
      version: 3,
      windowDays: 30,
      payoutThreshold: 200_000,
      tax: { rateBp: 1000 },
    });
  });

  it("lỗi policy_incomplete: nêu còn thiếu gì", async () => {
    fake.replies.push({ status: 422, body: { error: "policy_incomplete", request_id: "t" } });
    renderAt("/ctv/cai-dat");
    const radio = await screen.findByRole("radio", { name: /Mở/ });
    await waitFor(() => {
      expect((radio as HTMLInputElement).disabled).toBe(false);
    });
    fireEvent.click(radio);
    fireEvent.click(await screen.findByRole("button", { name: "Lưu" }));
    expect(await screen.findByText(/Còn thiếu: /)).toBeTruthy();
  });

  it("sổ lệch: Notice đỏ và nút Mở khóa gửi version của cài đặt", async () => {
    fake.settings = settings({ payoutsLocked: true });
    fake.reconcile = {
      payoutsLocked: true,
      items: [
        {
          id: "q1",
          ranAt: "2026-12-10T03:00:00Z",
          ok: false,
          findings: [{ check: "balance", refId: "LAN01", got: 100, want: 90 }],
        },
      ],
    };
    renderAt("/ctv/cai-dat");
    expect(await screen.findByText("Kỳ chi đang khóa vì sổ lệch")).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Mở khóa" })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole("button", { name: "Mở khóa" }));
    const dlg = await screen.findByRole("dialog");
    fireEvent.click(within(dlg).getByRole("button", { name: "Mở khóa" }));
    await waitFor(() => {
      expect(fake.writes.some((w) => w.path.endsWith("/unlock-payouts"))).toBe(true);
    });
    expect(fake.writes.find((w) => w.path.endsWith("/unlock-payouts"))?.body).toEqual({ version: 3 });
  });
});
