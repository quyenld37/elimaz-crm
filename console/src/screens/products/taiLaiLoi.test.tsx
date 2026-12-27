// @vitest-environment jsdom
// Trang tự tải lại mọi thứ mỗi 20 giây: lần tải lại hỏng không được gỡ form, chữ đang gõ phải còn. Thêm giá trị xong
// thì con trỏ ở lại ô để gõ tiếp.
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { onRealtimeResync } from "../../app/queryClient";
import { renderScreens, reply } from "../../app/screenTestkit";
import { AttributeList } from "./AttributeList";
import { ProductList } from "./ProductList";
import { catalogApi, stubBrowser } from "./productsTestkit";

const KEYS = ["catalog.read", "catalog.detail", "catalog.create", "catalog.update", "catalog.attribute_value.manage"];
let down = false;

beforeEach(() => {
  down = false;
  stubBrowser();
  Element.prototype.scrollIntoView = vi.fn();
  const api = catalogApi(KEYS);
  vi.stubGlobal(
    "fetch",
    vi.fn((req: Request) => {
      if (down && !req.url.endsWith("/me"))
        return Promise.resolve(reply({ error: "rate_limited", request_id: "t" }, 429));
      if (req.method === "POST")
        return Promise.resolve(reply({ id: "n1", value: "Lụa", position: 1, version: 1, productCount: 0 }, 201));
      return api(req);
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
    expect(
      qc
        .getQueryCache()
        .findAll({ type: "active" })
        .some((q) => q.state.status === "error"),
    ).toBe(true);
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
