// @vitest-environment jsdom
// Màn Khách (Task 724, mẫu src/mau1812/CustomerScreen.tsx): bảng che SĐT, tìm thì không gửi nhóm/cách xếp, hồ sơ ở khung
// phải hiện đủ SĐT, thêm khách ở ?mo=moi (SĐT trùng → mở hồ sơ chủ), gộp phải chọn hồ sơ đại diện, đường cũ chuyển ?mo=,
// thiếu quyền ghi thì không có nút ghi, 403 vẽ khung thiếu quyền.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { grantsOf, installFake, K1, K2, LONG, renderAt, type Fake } from "./khachTestkit";

let fake: Fake;
beforeEach(() => {
  fake = installFake();
});
afterEach(() => {
  cleanup();
});

const where = () => screen.getByTestId("where").textContent;

describe("Danh sách khách", () => {
  it("bảng hiện tên dài, SĐT che giữa, số khách; xếp theo mới tạo", async () => {
    renderAt("/khach");
    const row = await screen.findByRole("row", { name: /KH000231/ });
    expect(within(row).getByText(LONG)).toBeTruthy();
    expect(within(row).queryByText("0912345678")).toBeNull();
    expect(within(row).getByText("+1")).toBeTruthy();
    expect(fake.listCalls[0]?.get("sort")).toBe("created");
  });

  it("gõ tìm: gửi q, không gửi sort, segment; gõ 3 số thì chưa gửi và nhắc gõ thêm", async () => {
    renderAt("/khach?nhom=frequent");
    await screen.findByRole("row", { name: /KH000231/ });
    fireEvent.change(screen.getAllByLabelText<HTMLInputElement>("Tìm khách")[0] ?? document.body, {
      target: { value: "567" },
    });
    expect(await screen.findByText("Gõ đủ SĐT hoặc ít nhất 4 số cuối")).toBeTruthy();
    const before = fake.listCalls.length;
    fireEvent.change(screen.getAllByLabelText<HTMLInputElement>("Tìm khách")[0] ?? document.body, {
      target: { value: "5678" },
    });
    await waitFor(() => {
      expect(fake.listCalls.some((q) => q.get("q") === "5678")).toBe(true);
    });
    const last = fake.listCalls.at(-1);
    expect(fake.listCalls.slice(before).every((q) => q.get("q") !== "567")).toBe(true);
    expect(last?.get("sort")).toBeNull();
    expect(last?.get("segment")).toBeNull();
  });

  it("máy chủ trả 403 khi đọc danh sách: khung thiếu quyền, không vẽ bảng rỗng", async () => {
    fake.listStatus = 403;
    renderAt("/khach");
    expect(await screen.findByText(/chưa có quyền xem/)).toBeTruthy();
    expect(screen.queryByText("Chưa có khách nào")).toBeNull();
  });

  it("đường cũ /khach/:id/gop chuyển sang ?mo=id", async () => {
    renderAt(`/khach/${K2}/gop`);
    await waitFor(() => {
      expect(where()).toBe(`/khach?mo=${K2}`);
    });
  });
});

describe("Hồ sơ khách", () => {
  it("bấm một khách: hồ sơ ở khung phải, SĐT đủ, Tạo đơn trỏ Lên đơn có khách", async () => {
    renderAt("/khach");
    fireEvent.click(await screen.findByRole("row", { name: /KH004410/ }));
    await waitFor(() => {
      expect(where()).toBe(`/khach?mo=${K2}`);
    });
    expect(await screen.findByText("0912345678")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Tạo đơn/ }).getAttribute("href")).toBe(`/don?mo=moi&khach=${K2}`);
  });

  it("chỉ có customer.read: không nút Tạo đơn, Thêm khách, menu thao tác, ô thêm liên hệ", async () => {
    fake.grants = grantsOf();
    renderAt(`/khach?mo=${K1}`);
    await screen.findByText("0912345678");
    expect(screen.queryByRole("link", { name: /Tạo đơn/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Thêm khách/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Thêm thao tác" })).toBeNull();
    expect(screen.queryByLabelText("Liên hệ mới")).toBeNull();
  });

  it("thêm ghi chú: gửi body đã bỏ khoảng trắng, có Idempotency-Key", async () => {
    renderAt(`/khach?mo=${K1}`);
    await screen.findByText("0912345678");
    fireEvent.mouseDown(screen.getByRole("tab", { name: /Ghi chú/ }));
    fireEvent.click(screen.getByRole("tab", { name: /Ghi chú/ }));
    fireEvent.change(await screen.findByLabelText("Ghi chú mới"), { target: { value: "  khách thích màu be  " } });
    fireEvent.click(screen.getByRole("button", { name: "Thêm ghi chú" }));
    await waitFor(() => {
      expect(fake.writes).toHaveLength(1);
    });
    expect(fake.writes[0]).toMatchObject({
      method: "POST",
      path: `/api/v1/customers/${K1}/notes`,
      body: { body: "khách thích màu be" },
    });
    expect(fake.writes[0]?.key).toBeTruthy();
  });
});

describe("Gộp khách", () => {
  it("gợi ý trùng SĐT → so sánh: chưa chọn hồ sơ giữ thì không gộp được; chọn rồi gửi merge lên hồ sơ giữ, matchedBy phone", async () => {
    const k2 = fake.customers.get(K2);
    if (k2 === undefined) throw new Error("thiếu K2");
    fake.candidates = [
      { rootId: K2, code: k2.code, fullName: k2.fullName, matchedPhones: ["0912345678"], stats: k2.stats },
    ];
    renderAt(`/khach?mo=${K1}`);
    fireEvent.click(await screen.findByRole("button", { name: "So sánh và gộp" }));
    const go = await screen.findByRole("button", { name: "Chọn hồ sơ giữ lại" });
    expect(go.hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getAllByRole("radio")[1] ?? document.body);
    fireEvent.click(await screen.findByRole("button", { name: "Gộp vào KH004410…" }));
    fireEvent.click(await screen.findByRole("button", { name: "Gộp" }));
    await waitFor(() => {
      expect(fake.writes).toHaveLength(1);
    });
    expect(fake.writes[0]).toMatchObject({
      path: `/api/v1/customers/${K2}/merge`,
      body: { mergedId: K1, matchedBy: "phone" },
    });
    await waitFor(() => {
      expect(where()).toBe(`/khach?mo=${K2}`);
    });
  });
});

describe("Thêm khách", () => {
  it("họ tên chỉ có khoảng trắng: báo lỗi, không gửi", async () => {
    renderAt("/khach?mo=moi");
    fireEvent.change(await screen.findByLabelText(/Họ tên/), { target: { value: "   " } });
    fireEvent.click(await screen.findByRole("button", { name: /Lưu/ }));
    expect((await screen.findAllByText("Nhập họ tên")).length).toBeGreaterThan(0);
    expect(fake.writes).toHaveLength(0);
  });

  it("SĐT đã thuộc khách khác (409 identity_taken): báo, bấm mở hồ sơ chủ số đó", async () => {
    fake.replies = [{ status: 409, body: { error: "identity_taken", request_id: "t", ownerId: K2 } }];
    renderAt("/khach?mo=moi");
    fireEvent.change(await screen.findByLabelText(/Họ tên/), { target: { value: "Khách Mới" } });
    fireEvent.change(screen.getByLabelText("SĐT"), { target: { value: "0912 345.678" } });
    fireEvent.click(screen.getByRole("button", { name: /Lưu/ }));
    await waitFor(() => {
      expect(fake.writes).toHaveLength(1);
    });
    expect(fake.writes[0]?.body).toEqual({ fullName: "Khách Mới", phone: "0912345678" });
    fireEvent.click(await screen.findByRole("button", { name: "Mở hồ sơ khách đó" }));
    await waitFor(() => {
      expect(where()).toBe(`/khach?mo=${K2}`);
    });
  });
});
