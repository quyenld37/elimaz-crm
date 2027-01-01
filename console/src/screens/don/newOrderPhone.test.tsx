// @vitest-environment jsdom
// SĐT che trên đơn mới: số đang hiện phải đúng là số máy chủ sẽ lấy, sai là giao nhầm người.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Order } from "../../api";
import { bodyOf, meReply, renderScreens, reply } from "../../app/screenTestkit";
import { rememberSeed, seedOfCustomer, seedOfOrder } from "../../shared/newOrder";
import { copyDraft } from "./formRules";
import { usePerms } from "../../shared/khung";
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

function api(
  perms = ["order.read", "order.create", "order.copy", "customer.read"],
  seen: string[] = [],
  customers: () => Response = () => reply({ items: [] }),
) {
  const posts: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (req: Request) => {
      const { pathname } = new URL(req.url);
      seen.push(pathname);
      // Phí ship gợi ý: form hỏi trước khi cho lưu, không phải lệnh tạo đơn đang kiểm.
      if (pathname === "/api/v1/orders/shipping-fee") return reply({ fee: 30_000 });
      if (pathname === "/api/v1/orders/campaign-prices") return reply({ items: [] });
      if (req.method === "POST") {
        posts.push(await bodyOf(req));
        return reply({ id: "o2", code: "DH2", version: 1, items: [] }, 201);
      }
      if (pathname === "/api/v1/me")
        return meReply(
          perms.map((permission) => ({
            permission,
            scope: { type: "all", id: "" },
          })),
        );
      if (pathname.includes("variants")) return reply([hit]);
      if (pathname === "/api/v1/customers") return customers();
      return reply({ items: [] });
    }),
  );
  return posts;
}

const open = (element: React.ReactNode) => renderScreens([], "/x", [{ path: "/x", element }]);
const phoneBox = () => screen.getByLabelText("Số điện thoại");
const save = async () => {
  // Đang hỏi giá chiến dịch hay tính phí ship thì form chưa cho lưu.
  await waitFor(() => {
    expect(screen.queryByText("Đang hỏi giá chiến dịch…")).toBeNull();
    expect(screen.queryByText("Đang tính phí ship…")).toBeNull();
  });
  fireEvent.click(screen.getByRole("button", { name: "Lưu" }));
};

const addAndSave = async () => {
  const product = screen.getByPlaceholderText("Tìm sản phẩm theo mã hoặc tên");
  fireEvent.focus(product);
  fireEvent.change(product, { target: { value: "ao" } });
  fireEvent.click(await screen.findByRole("option", {}, { timeout: 3000 }));
  await save();
};

it("tạo đơn từ một dòng đơn có người nhận khác khách: gửi phoneFromOrderId của đúng đơn đó", async () => {
  const posts = api();
  rememberSeed(
    seedOfOrder({ id: "o1", customerId: "c1", customerName: "Lan", shipPhone: "******2222", shipAddress: recipient }),
  );
  open(<NewOrder customerId="c1" onClose={() => undefined} onSaved={() => undefined} />);
  expect(phoneBox()).toHaveProperty("value", "******2222");
  await addAndSave();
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
  await save();
  await waitFor(() => {
    expect(posts).toHaveLength(1);
  });
  expect(posts[0]).toHaveProperty("shipAddress.phone", "0900000009");
  expect(posts[0]).not.toHaveProperty("copiedFromOrderId");
  expect(posts[0]).not.toHaveProperty("phoneFromOrderId");
});

it.each([
  ["có Danh sách khách hàng thì gợi ý khách cũ", ["order.read", "order.create", "customer.read"], true],
  ["không có thì chỉ gõ, không hỏi máy chủ", ["order.read", "order.create"], false],
])("gõ SĐT khi lên đơn: %s", async (_, perms, asks) => {
  const seen: string[] = [];
  api(perms, seen);
  open(<NewOrder customerId={undefined} onClose={() => undefined} onSaved={() => undefined} />);
  await screen.findByPlaceholderText(asks ? "Nhập SĐT để tìm khách cũ" : "Nhập SĐT của khách");
  fireEvent.change(phoneBox(), { target: { value: "0900000009" } });
  const product = screen.getByPlaceholderText("Tìm sản phẩm theo mã hoặc tên");
  fireEvent.focus(product);
  fireEvent.change(product, { target: { value: "ao" } });
  // Gợi ý sản phẩm gõ sau mà đã hiện thì lượt tìm khách, nếu có, cũng đã gửi.
  await screen.findByRole("option", {}, { timeout: 3000 });
  expect(seen.includes("/api/v1/customers")).toBe(asks);
});

it("gõ một phần SĐT mà máy chủ từ chối (không được xem SĐT): chỉ cách tìm", async () => {
  api(undefined, [], () => reply({ error: "query_too_short" }, 422));
  open(<NewOrder customerId={undefined} onClose={() => undefined} onSaved={() => undefined} />);
  await screen.findByPlaceholderText("Nhập SĐT để tìm khách cũ");
  fireEvent.focus(phoneBox());
  fireEvent.change(phoneBox(), { target: { value: "090000" } });
  await screen.findByText("Gõ đủ số hoặc 4 số cuối để tìm khách cũ", {}, { timeout: 3000 });
});

it.each([
  ["có Thêm nguồn đơn", "order.source.manage", true],
  ["chỉ có Cài đặt đơn", "order.settings.manage", false],
])("nút Thêm nguồn trên form đơn: %s", async (_, key, shown) => {
  api(["order.read", "order.create", "customer.read", key]);
  open(<NewOrder customerId={undefined} onClose={() => undefined} onSaved={() => undefined} />);
  // Chữ gợi ý này chỉ hiện khi quyền đã tải xong.
  await screen.findByPlaceholderText("Nhập SĐT để tìm khách cũ");
  expect(screen.queryByRole("button", { name: "Thêm nguồn" }) !== null).toBe(shown);
});

it.each([
  ["thiếu quyền xem SĐT", [], "Gõ đủ số điện thoại của khách"],
  ["đủ quyền", ["customer.phone.read"], "Nhập số điện thoại"],
])("khách 2 số, không địa chỉ, người %s: câu báo ở ô SĐT", async (_, extra, text) => {
  api(["order.read", "order.create", ...extra]);
  rememberSeed(seedOfCustomer({ id: "c1", fullName: "Lan", phones: ["******1111", "******2222"] }));
  open(<NewOrder customerId="c1" onClose={() => undefined} onSaved={() => undefined} />);
  expect(phoneBox()).toHaveProperty("value", "");
  await addAndSave();
  await screen.findByText(text);
});

// Như ứng dụng thật: biết người đăng nhập rồi mới dựng màn (App.tsx).
function SignedIn({ children }: { children: React.ReactNode }) {
  return usePerms().loaded ? children : null;
}

it("không chọn nhân viên bán hàng: đơn ghi người đang tạo", async () => {
  const posts = api();
  rememberSeed(
    seedOfOrder({ id: "o1", customerId: "c1", customerName: "Lan", shipPhone: "******2222", shipAddress: recipient }),
  );
  open(
    <SignedIn>
      <NewOrder customerId="c1" onClose={() => undefined} onSaved={() => undefined} />
    </SignedIn>,
  );
  await screen.findByLabelText("Số điện thoại");
  await addAndSave();
  await waitFor(() => {
    expect(posts).toHaveLength(1);
  });
  expect(posts[0]).toMatchObject({ careBy: "me" });
});
