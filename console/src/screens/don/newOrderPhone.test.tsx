// @vitest-environment jsdom
// SĐT che trên đơn mới: số đang hiện phải đúng là số máy chủ sẽ lấy, sai là giao nhầm người.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Order } from "../../api";
import { bodyOf, meReply, renderScreens, reply } from "../../app/screenTestkit";
import { rememberSeed, seedOfOrder } from "../../shared/newOrder";
import { copyDraft } from "./formRules";
import { NewOrder } from "./OrderForm";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  rememberSeed(undefined);
});

const recipient = {
  name: "Người Nhận",
  phone: "******2222",
  line: "5 Hàng Bông",
  provinceCode: "01",
  wardCode: "001",
};
const hit = { variantId: "v1", sku: "A-1", productName: "Áo", color: "Be", size: "M", price: 100_000, sellable: true };

function api() {
  const posts: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (req: Request) => {
      const { pathname } = new URL(req.url);
      if (req.method === "POST") {
        posts.push(await bodyOf(req));
        return reply({ id: "o2", code: "DH2", version: 1, items: [] }, 201);
      }
      if (pathname === "/api/v1/me")
        return meReply(
          ["order.read", "order.create", "order.copy", "customer.read"].map((permission) => ({
            permission,
            scope: { type: "all", id: "" },
          })),
        );
      if (pathname.includes("variants")) return reply([hit]);
      return reply({ items: [] });
    }),
  );
  return posts;
}

const open = (element: React.ReactNode) => renderScreens([], "/x", [{ path: "/x", element }]);
const phoneBox = () => screen.getByLabelText("Số điện thoại");
const save = () => {
  fireEvent.click(screen.getByRole("button", { name: "Lưu" }));
};

it("tạo đơn từ một dòng đơn có người nhận khác khách: gửi phoneFromOrderId của đúng đơn đó", async () => {
  const posts = api();
  rememberSeed(
    seedOfOrder({ id: "o1", customerId: "c1", customerName: "Lan", shipPhone: "******2222", shipAddress: recipient }),
  );
  open(<NewOrder customerId="c1" onClose={() => undefined} onSaved={() => undefined} />);
  expect(phoneBox()).toHaveProperty("value", "******2222");
  const product = screen.getByPlaceholderText("Tìm sản phẩm theo mã hoặc tên");
  fireEvent.focus(product);
  fireEvent.change(product, { target: { value: "ao" } });
  fireEvent.click(await screen.findByRole("option", {}, { timeout: 3000 }));
  save();
  await waitFor(() => {
    expect(posts).toHaveLength(1);
  });
  expect(posts[0]).toMatchObject({ customerId: "c1", phoneFromOrderId: "o1" });
  expect(posts[0]).not.toHaveProperty("shipAddress.phone");
});

it("đổi khách sau khi copy: xóa số che, không gửi copiedFromOrderId hay phoneFromOrderId", async () => {
  const posts = api();
  const draft = copyDraft({
    id: "o1",
    code: "DH1",
    customerId: "c1",
    shipAddress: recipient,
    items: [{ id: "i1", variantId: "v1", sku: "A-1", name: "Áo", unitPrice: 100_000, qty: 1 }],
  } as unknown as Order);
  open(<NewOrder customerId={undefined} draft={draft} onClose={() => undefined} onSaved={() => undefined} />);
  expect(phoneBox()).toHaveProperty("value", "******2222");
  fireEvent.click(screen.getByRole("button", { name: "Đổi khách" }));
  expect(phoneBox()).toHaveProperty("value", "");
  fireEvent.change(phoneBox(), { target: { value: "0900000009" } });
  save();
  await waitFor(() => {
    expect(posts).toHaveLength(1);
  });
  expect(posts[0]).toHaveProperty("shipAddress.phone", "0900000009");
  expect(posts[0]).not.toHaveProperty("copiedFromOrderId");
  expect(posts[0]).not.toHaveProperty("phoneFromOrderId");
});
