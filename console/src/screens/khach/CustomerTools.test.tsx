// @vitest-environment jsdom
// Menu Công cụ của màn Khách (Task 724): mục theo quyền, ngưỡng nhóm gửi theo version, quy tắc nhãn kiểm giá trị,
// xuất chỉ gửi bộ lọc đã chọn và khóa khi khoảng ngày ngược.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { exportParams } from "./CustomerTools";
import { grantsOf, installFake, renderAt, TAGS, type Fake } from "./khachTestkit";

let fake: Fake;
beforeEach(() => {
  fake = installFake();
});
afterEach(() => {
  cleanup();
});

const press = (el: Element) => fireEvent.pointerDown(el, { button: 0, ctrlKey: false });

async function openTool(label: string) {
  press(await screen.findByRole("button", { name: "Công cụ" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: label }));
}

describe("Công cụ của danh sách khách", () => {
  it("không có quyền nào trong bốn thì không có nút; có quyền nào thì chỉ hiện mục đó", async () => {
    renderAt("/khach");
    await screen.findByRole("row", { name: /KH000231/ });
    expect(screen.queryByRole("button", { name: "Công cụ" })).toBeNull();
    cleanup();
    fake.grants = grantsOf("customer.import");
    renderAt("/khach");
    press(await screen.findByRole("button", { name: "Công cụ" }));
    await screen.findByRole("menuitem");
    expect(screen.getAllByRole("menuitem").map((m) => m.textContent)).toEqual(["Nhập khách từ Excel"]);
  });

  it("ngưỡng nhóm: số ngoài khoảng thì báo, không gửi; đúng thì gửi kèm version đang xem", async () => {
    fake.grants = grantsOf("order.settings.manage");
    renderAt("/khach");
    await openTool("Ngưỡng nhóm khách");
    const box = await screen.findByLabelText<HTMLInputElement>(/Mua thường xuyên/);
    await waitFor(() => {
      expect(box.value).toBe("3");
    });
    fireEvent.change(box, { target: { value: "5000" } });
    fireEvent.click(screen.getByRole("button", { name: "Lưu ngưỡng" }));
    expect(await screen.findByText("Nhập ngưỡng trong khoảng cho phép.")).toBeTruthy();
    expect(fake.writes).toHaveLength(0);
    fireEvent.change(box, { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Lưu ngưỡng" }));
    await waitFor(() => {
      expect(fake.writes[0]?.body).toEqual({
        frequentMinDelivered: 5,
        bigSpendMin: 5_000_000,
        lapsedDays: 90,
        version: 4,
      });
    });
    expect(fake.writes[0]?.key).toBeTruthy();
  });

  it("quy tắc nhãn: giá trị sai thì báo, không gửi; nhãn chưa có quy tắc gửi không version", async () => {
    fake.grants = grantsOf("customer.tags.manage");
    renderAt("/khach");
    await openTool("Nhãn khách và quy tắc");
    expect(await screen.findByText(TAGS[0]?.name ?? "")).toBeTruthy();
    const rule = await screen.findByRole("button", { name: "Quy tắc" });
    await waitFor(() => {
      expect(rule.hasAttribute("disabled")).toBe(false);
    });
    fireEvent.click(rule);
    fireEvent.change(screen.getByLabelText("Giá trị 1"), { target: { value: "abc" } });
    fireEvent.click(screen.getByRole("button", { name: "Lưu quy tắc" }));
    expect(await screen.findByText(/^Điều kiện 1:/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Giá trị 1"), { target: { value: "3" } });
    fake.replies.push({ status: 200, body: { tagId: TAGS[0]?.id, enabled: true, conditions: [], version: 1 } });
    fireEvent.click(screen.getByRole("button", { name: "Lưu quy tắc" }));
    await waitFor(() => {
      expect(fake.writes[0]?.body).toEqual({
        enabled: true,
        conditions: [{ field: "order_count", op: "gte", value: 3 }],
      });
    });
  });

  it("xuất: chỉ gửi trường đã chọn; số đơn sai thì bỏ", () => {
    const base = {
      tagIds: [],
      lifecycle: "",
      createdFrom: "",
      createdTo: "",
      lastOrderFrom: "",
      lastOrderTo: "",
      minOrders: "",
    };
    expect(exportParams(base)).toEqual({});
    expect(
      exportParams({ ...base, lifecycle: "lead", createdFrom: "2026-01-01", minOrders: "3", tagIds: ["t"] }),
    ).toEqual({ lifecycle: "lead", createdFrom: "2026-01-01", minOrders: 3, tagIds: ["t"] });
    expect(exportParams({ ...base, minOrders: "abc" })).toEqual({});
  });

  it("xuất: ngày bắt đầu sau ngày kết thúc thì báo và không gửi", async () => {
    fake.grants = grantsOf("customer.export");
    renderAt("/khach");
    await openTool("Xuất danh sách khách");
    fireEvent.change(await screen.findByLabelText("Tạo từ ngày"), { target: { value: "2026-12-01" } });
    fireEvent.change(screen.getByLabelText("Tạo đến ngày"), { target: { value: "2026-11-01" } });
    expect(await screen.findByText("Ngày bắt đầu sau ngày kết thúc.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Xuất" }));
    expect(fake.writes).toHaveLength(0);
  });
});
