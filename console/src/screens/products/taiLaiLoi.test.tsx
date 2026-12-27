// @vitest-environment jsdom
// Trang tự tải lại mọi thứ mỗi 20 giây: lần tải lại hỏng không được gỡ form, chữ đang gõ phải còn. Thêm giá trị xong
// thì con trỏ ở lại ô để gõ tiếp.
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { onRealtimeResync } from "../../app/queryClient";
import { meReply, renderScreens, reply } from "../../app/screenTestkit";
import { AttributeList } from "./AttributeList";
import { ProductList } from "./ProductList";
import { stubBrowser } from "./productsTestkit";

const KEYS = ["catalog.read", "catalog.detail", "catalog.create", "catalog.update", "catalog.attribute_value.manage"];
const PRODUCT = {
  id: "p1",
  code: "EA27.001",
  name: "Khăn lụa",
  slug: "khan-lua",
  status: "active",
  description: "",
  article: [],
  articleHtml: "",
  version: 1,
  images: [],
  variants: [
    { id: "v1", sku: "EA27.001-01", barcode: "893", color: "Đen", size: "S", price: 1, status: "active", version: 1 },
  ],
};
const ATTRIBUTE = {
  id: "a1",
  name: "Chất liệu",
  code: "chat-lieu",
  position: 1,
  version: 1,
  productCount: 0,
  values: [],
};

let down = false;

beforeEach(() => {
  down = false;
  stubBrowser();
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal(
    "fetch",
    vi.fn((req: Request) => {
      const at = new URL(req.url).pathname.replace("/api/v1", "");
      if (at === "/me")
        return Promise.resolve(
          meReply(KEYS.map((permission) => ({ permission, scope: { type: "all" as const, id: "" } }))),
        );
      if (down) return Promise.resolve(reply({ error: "rate_limited", request_id: "t" }, 429));
      if (req.method === "POST")
        return Promise.resolve(reply({ id: "n1", value: "Lụa", position: 1, version: 1, productCount: 0 }, 201));
      if (at === "/catalog/products") return Promise.resolve(reply({ total: 1, items: [PRODUCT] }));
      if (at === "/catalog/products/p1") return Promise.resolve(reply(PRODUCT));
      if (at === "/catalog/products/p1/classification")
        return Promise.resolve(reply({ productId: "p1", version: 1, attributeValueIds: [], tagIds: [] }));
      if (at === "/catalog/attributes") return Promise.resolve(reply([ATTRIBUTE]));
      return Promise.resolve(reply([]));
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it.each(["/x?sua=p1", "/x?moi=1"])("%s: tải lại hỏng thì form và chữ đang gõ còn nguyên", async (path) => {
  const { qc } = renderScreens([], path, [{ path: "/x", element: <ProductList /> }]);
  const name = await screen.findByLabelText("Tên*");
  await screen.findByText("Sản phẩm con");
  fireEvent.change(name, { target: { value: "Tên đang gõ" } });
  down = true;
  act(() => {
    onRealtimeResync(qc);
  });
  await waitFor(() => {
    expect(qc.isFetching()).toBe(0);
    expect(qc.getQueryCache().findAll({ type: "active" }).some((q) => q.state.status === "error")).toBe(true);
  });
  expect(screen.getByLabelText<HTMLInputElement>("Tên*").value).toBe("Tên đang gõ");
  expect(screen.getByText("Sản phẩm con")).toBeTruthy();
});

it("thêm giá trị thuộc tính xong: con trỏ còn ở ô nhập", async () => {
  renderScreens([], "/x", [{ path: "/x", element: <AttributeList /> }]);
  fireEvent.click(await screen.findByRole("button", { name: "Chất liệu" }));
  const input = await screen.findByLabelText<HTMLInputElement>("Thêm chất liệu");
  input.focus();
  fireEvent.change(input, { target: { value: "Lụa" } });
  fireEvent.keyDown(input, { key: "Enter" });
  // Ô bị tắt thì trình duyệt bỏ con trỏ (jsdom không làm vậy): kiểm thẳng ô không tắt lúc đang lưu.
  expect(input.disabled).toBe(false);
  expect(input.readOnly).toBe(true);
  await waitFor(() => {
    expect(input.value).toBe("");
  });
  expect(input.readOnly).toBe(false);
  expect(document.activeElement).toBe(input);
});
