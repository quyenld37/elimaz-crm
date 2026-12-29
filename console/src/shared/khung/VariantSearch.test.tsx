// @vitest-environment jsdom
// Gõ tiếp rồi Enter ngay: không được chọn sản phẩm của chữ gõ trước đó.
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { meReply, renderScreens, reply } from "../../app/screenTestkit";
import { VariantSearch } from "./VariantSearch";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const hit = (name: string) => ({
  variantId: name,
  productId: name,
  productName: name,
  color: "",
  size: "",
  sku: `MA-${name}`,
  price: 1,
  sellable: true,
});

it("Enter khi kết quả còn của chữ trước: không chọn; có kết quả mới thì chọn dòng đầu", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn((req: Request) => {
      const url = new URL(req.url);
      if (url.pathname === "/api/v1/me") return Promise.resolve(meReply([]));
      return Promise.resolve(reply([hit(url.searchParams.get("q") === "ao" ? "Áo sơ mi" : "Áo dài")]));
    }),
  );
  const onPick = vi.fn();
  renderScreens([], "/x", [{ path: "/x", element: <VariantSearch placeholder="Tìm" onPick={onPick} /> }]);
  const box = await screen.findByPlaceholderText("Tìm");
  fireEvent.focus(box);
  fireEvent.change(box, { target: { value: "ao" } });
  await screen.findByText("Áo sơ mi", {}, { timeout: 3000 });
  fireEvent.change(box, { target: { value: "ao dai" } });
  fireEvent.keyDown(box, { key: "Enter" });
  expect(onPick).not.toHaveBeenCalled();
  await screen.findByText("Áo dài", {}, { timeout: 3000 });
  fireEvent.keyDown(box, { key: "Enter" });
  expect(onPick).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ variantId: "Áo dài" }));
});

it("keep: món không thỏa điều kiện thì không hiện", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn((req: Request) => {
      if (new URL(req.url).pathname === "/api/v1/me") return Promise.resolve(meReply([]));
      return Promise.resolve(reply([{ ...hit("Áo ngừng bán"), sellable: false }, hit("Áo đang bán")]));
    }),
  );
  renderScreens([], "/x", [
    { path: "/x", element: <VariantSearch placeholder="Tìm" onPick={vi.fn()} keep={(v) => v.sellable} /> },
  ]);
  const box = await screen.findByPlaceholderText("Tìm");
  fireEvent.focus(box);
  fireEvent.change(box, { target: { value: "ao" } });
  await screen.findByText("Áo đang bán", {}, { timeout: 3000 });
  expect(screen.queryByText("Áo ngừng bán")).toBeNull();
});
