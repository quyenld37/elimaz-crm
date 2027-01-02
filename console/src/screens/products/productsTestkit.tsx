// Dữ liệu và cách dựng dùng chung cho test vitest của feature Sản phẩm (ProductList, ProductEdit). Chỉ test nhập tệp
// này; mã chạy thật không dùng.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { vi } from "vitest";
import type { Category, Me } from "../../api";
import { queryKey } from "../../app/queryClient";
import { meReply, reply } from "../../app/screenTestkit";

/** Tên mẫu 80 ký tự. */
export const NAME_80 = "Đầm suông công sở cổ vuông tay lỡ phối nút ngọc trai dáng dài qua gối màu be sữa";
export const VAY = "0195f3b2-0000-7000-8000-00000000c001";
export const CATS: Category[] = [
  { id: VAY, name: "Váy", slug: "vay", depth: 0, position: 1, status: "active", version: 1 },
];

/** Phần jsdom thiếu mà danh sách sản phẩm cần. */
export function stubBrowser() {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    },
  );
  Element.prototype.scrollTo = vi.fn();
}

/** Dựng ui dưới QueryClient (không thử lại, /api/v1/me có sẵn như khung) và data router (memory) ở path. */
export function renderAt(me: Me, path: string, ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(queryKey("identity.me"), me);
  // Data router: useUnsavedGuard (useBlocker) không chạy dưới MemoryRouter.
  const router = createMemoryRouter([{ path: "*", element: ui }], { initialEntries: [path] });
  return render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

/** Kết quả thành công của một hàm client sinh (dạng {data, request, response}) cho vi.mocked(...).mockImplementation. */
export const ok = <T,>(data: T, status = 200) =>
  Promise.resolve({ data, request: new Request("http://x"), response: new Response(null, { status }) });

/** Kết quả lỗi API (thân {"error", "request_id"}) của một hàm client sinh. */
export const fail = (status: number, error: string) =>
  Promise.resolve({
    data: undefined,
    error: { error, request_id: "r1" },
    request: new Request("http://x"),
    response: new Response(null, { status }),
  });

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
  unit: "Chiếc",
  barcode: "",
  createdAt: "2026-12-01T00:00:00Z",
  images: [{ id: "i1", fileId: "f1", position: 0 }],
  variants: [
    {
      id: "v1",
      sku: "EA27.001-01",
      barcode: "893",
      color: "Đen",
      size: "S",
      price: 199000,
      status: "active",
      version: 1,
    },
  ],
};

/** API giả của module Sản phẩm cho `fetch`: một sản phẩm "p1", một danh mục, một thuộc tính "Chất liệu". */
export const catalogApi = (permissions: readonly string[]) => (req: Request) => {
  const at = new URL(req.url).pathname.replace("/api/v1", "");
  const bodies: Record<string, unknown> = {
    "/catalog/products": { total: 1, items: [PRODUCT] },
    "/catalog/products/p1": PRODUCT,
    "/catalog/products/p1/classification": { productId: "p1", version: 1, attributeValueIds: [], tagIds: [] },
    "/catalog/categories": [
      { id: "c1", name: "Váy", slug: "vay", depth: 0, position: 1, status: "active", version: 1 },
    ],
    "/catalog/brands": [
      { id: "b1", name: "Elimaz", code: "ELZ", note: "", position: 0, status: "active", version: 1, productCount: 0 },
    ],
    "/catalog/attributes": [
      { id: "a1", name: "Chất liệu", code: "chat-lieu", position: 1, version: 1, productCount: 0, values: [] },
    ],
  };
  return Promise.resolve(
    at === "/me"
      ? meReply(permissions.map((permission) => ({ permission, scope: { type: "all" as const, id: "" } })))
      : reply(bodies[at] ?? []),
  );
};
