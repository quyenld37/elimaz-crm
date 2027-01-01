// @vitest-environment jsdom
// Tab Tạo đơn với form thật của màn Đơn: đơn của hội thoại nào ở lại hội thoại đó, và không bao giờ tạo hai lần.
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { toast } from "sonner";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { bodyOf, meReply, renderScreens, reply } from "../../../app/screenTestkit";
import "../../don/route";
import { P1, account, all, conv, convId } from "../inboxTestkit";
import { orderDrafts } from "./orderDrafts";
import { OrderTab } from "./OrderTab";

const A = convId(1);
const B = convId(2);
const hit = { variantId: "v1", sku: "A-1", productName: "Áo", color: "Be", size: "M", price: 100_000, sellable: true };
const customerOf = (id: string) => (id === A ? conv(1) : conv(2)).customer;

interface Post {
  key: string | null;
  body: Record<string, unknown>;
}
let posts: Post[];
let extra: string[];
/** SĐT ở thẻ khách; hồ sơ khách của A, undefined: không được xem. */
let cardPhones: ((id: string) => string[]) | undefined;
let profile: object | undefined;
/** Đơn cũ của khách, mới trước. */
let orders: object[];
/** Trả lời lần tạo đơn thứ n; mặc định tạo được. */
let answer: (p: Post, n: number) => Response | Promise<Response>;
let context: (id: string) => Promise<void>;
const created = () => reply({ id: "o1", code: "DH1", version: 1, items: [] }, 201);

beforeEach(() => {
  posts = [];
  extra = [];
  cardPhones = undefined;
  profile = undefined;
  orders = [];
  answer = created;
  context = () => Promise.resolve();
  orderDrafts.setOwner(crypto.randomUUID());
  vi.stubGlobal(
    "fetch",
    vi.fn(async (req: Request) => {
      const path = new URL(req.url).pathname.replace("/api/v1", "");
      if (path === "/orders/shipping-fee") return reply({ fee: 30_000 });
      if (req.method === "GET" && path === "/orders") return reply({ items: orders });
      if (req.method === "POST" && path === "/orders") {
        const p = { key: req.headers.get("Idempotency-Key"), body: await bodyOf(req) };
        posts.push(p);
        return answer(p, posts.length);
      }
      if (path === "/me")
        return meReply(
          ["order.create", "order.read", "fulfillment.print", "customer.read", "conversation.read", ...extra].map((x) =>
            all(x),
          ),
        );
      if (path.includes("variants")) return reply([hit]);
      const [, kind, id = "", sub] = path.split("/");
      if (kind === "conversations") {
        if (sub === "order-context") {
          await context(id);
          return reply({ channelAccountId: P1, conversationId: id, customerId: customerOf(id).id, sellerId: "s" });
        }
        if (sub === "customer-card")
          return reply({
            customer: {
              ...customerOf(id),
              phones: cardPhones?.(id) ?? [id === A ? "0900000001" : "0900000002"],
              tags: [],
            },
            recentOrders: [],
          });
        return reply({ conversation: id === A ? conv(1) : conv(2), page: account(P1, "Trang") });
      }
      if (kind === "customers" && profile !== undefined && id === customerOf(A).id) return reply(profile);
      if (kind === "customers") return reply({ error: "forbidden", request_id: "t" }, 403);
      return reply({ items: [] });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function Two() {
  const [id, setId] = useState(A);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setId(A);
        }}
      >
        sang A
      </button>
      <button
        type="button"
        onClick={() => {
          setId(B);
        }}
      >
        sang B
      </button>
      <OrderTab key={id} conversationId={id} />
    </>
  );
}
const open = () => renderScreens([], "/x", [{ path: "/x", element: <Two /> }]);
const go = (name: string) => fireEvent.click(screen.getByText(name));
const line = () => screen.findByPlaceholderText("Số nhà, tên đường");
const value = async () => (await line()).getAttribute("value");
async function pickNew() {
  const product = await screen.findByPlaceholderText("Tìm sản phẩm theo mã hoặc tên");
  fireEvent.focus(product);
  fireEvent.change(product, { target: { value: "ao" } });
  fireEvent.click(await screen.findByRole("option", {}, { timeout: 3000 }));
}
async function save() {
  await waitFor(() => {
    expect(screen.queryByText("Đang tính phí ship…")).toBeNull();
  });
  fireEvent.click(screen.getByRole("button", { name: "Lưu" }));
}

it("đổi hội thoại lúc đang gõ: B sạch, có khách của B; về A thì chữ còn nguyên", async () => {
  open();
  fireEvent.change(await line(), { target: { value: "12 phố A" } });
  expect(orderDrafts.drafting(A)).toBe(true);
  go("sang B");
  expect(await value()).toBe("");
  expect(screen.getByText(/0900 000 002/)).toBeTruthy();
  expect(orderDrafts.drafting(B)).toBe(false);
  go("sang A");
  expect(await value()).toBe("12 phố A");
  expect(screen.getByText(/0900 000 001/)).toBeTruthy();
});

it("nền đơn của A về chậm, đã sang B: đơn lưu ra là của B", async () => {
  let late: () => void = () => undefined;
  context = (id) => (id === A ? new Promise((r) => (late = r)) : Promise.resolve());
  open();
  await waitFor(() => {
    expect(vi.mocked(fetch).mock.calls.some(([r]) => r instanceof Request && r.url.includes("order-context"))).toBe(
      true,
    );
  });
  go("sang B");
  await line();
  act(() => {
    late();
  });
  await pickNew();
  await save();
  await waitFor(() => {
    expect(posts).toHaveLength(1);
  });
  expect(posts[0]?.body).toMatchObject({ conversationId: B, customerId: customerOf(B).id });
});

it("đang lưu A thì sang B gõ: A xong chỉ xóa đơn dở của A, bấm lại lúc đang lưu không gửi thêm", async () => {
  let done: () => void = () => undefined;
  answer = () =>
    new Promise(
      (r) =>
        (done = () => {
          r(created());
        }),
    );
  open();
  await pickNew();
  await save();
  await waitFor(() => {
    expect(posts).toHaveLength(1);
  });
  go("sang B");
  fireEvent.change(await line(), { target: { value: "7 phố B" } });
  go("sang A");
  await line();
  expect(screen.getByRole("button", { name: /Lưu$/ })).toHaveProperty("disabled", true);
  go("sang B");
  await line();
  done();
  await waitFor(() => {
    expect(orderDrafts.get(A).saved).toEqual({ id: "o1", code: "DH1" });
  });
  expect(orderDrafts.drafting(A)).toBe(false);
  expect(orderDrafts.get(B).saved).toBeUndefined();
  expect(await value()).toBe("7 phố B");
  expect(posts).toHaveLength(1);
  expect(posts[0]?.body).toMatchObject({ conversationId: A, customerId: customerOf(A).id });
});

it("chưa rõ kết quả, sang B rồi về A sửa thêm, bấm lại: vẫn khóa cũ, nhận lại đơn đã lưu", async () => {
  // Lần đầu máy chủ đã lưu nhưng trả lỗi 500; thân khác cùng khóa bị từ chối; đúng thân cũ thì trả lại đơn.
  answer = (p, n) =>
    n === 1
      ? reply({ error: "internal", request_id: "t" }, 500)
      : JSON.stringify(p.body) === JSON.stringify(posts[0]?.body)
        ? created()
        : reply({ error: "idempotency_key_reused", request_id: "t" }, 422);
  open();
  await pickNew();
  await save();
  await waitFor(() => {
    expect(orderDrafts.get(A).failed).not.toBeNull();
  });
  go("sang B");
  await line();
  go("sang A");
  await line();
  fireEvent.click(screen.getByRole("button", { name: "Ghi chú in phiếu" }));
  fireEvent.change(screen.getByLabelText("Ghi chú khách hàng (để in)"), { target: { value: "gọi trước" } });
  await save();
  await waitFor(() => {
    expect(orderDrafts.get(A).saved?.code).toBe("DH1");
  });
  expect(posts).toHaveLength(3);
  expect(new Set(posts.map((p) => p.key)).size).toBe(1);
  expect(posts[2]?.body).toEqual(posts[0]?.body);
});

it("Lưu xong khi form còn mở: chỉ dải xanh, không toast che tab; rời lúc đang Lưu và in: báo chưa in", async () => {
  const good = vi.spyOn(toast, "success");
  const warn = vi.spyOn(toast, "warning");
  open();
  await pickNew();
  await save();
  expect(await screen.findByText(/^Đã lưu đơn/)).toBeTruthy();
  expect(good).not.toHaveBeenCalled();

  let done: () => void = () => undefined;
  answer = () =>
    new Promise(
      (r) =>
        (done = () => {
          r(created());
        }),
    );
  await pickNew();
  await waitFor(() => {
    expect(screen.queryByText("Đang tính phí ship…")).toBeNull();
  });
  fireEvent.click(screen.getByRole("button", { name: "Lưu và in" }));
  await waitFor(() => {
    expect(posts).toHaveLength(2);
  });
  go("sang B");
  await line();
  done();
  await waitFor(() => {
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("Đã lưu đơn DH1"),
      expect.objectContaining({ description: "Chưa in, mở đơn để in." }),
    );
  });
});

it("bản gọn: thiếu quyền sửa giá thì chỉ hiện số tiền, có quyền thì bấm vào tiền mới mở ô", async () => {
  open();
  await pickNew();
  expect(screen.queryByRole("button", { name: /^Sửa giá, chiết khấu/ })).toBeNull();
  cleanup();
  orderDrafts.setOwner(crypto.randomUUID());
  extra = ["order.price", "order.discount"];
  open();
  await pickNew();
  expect(screen.queryByLabelText(/^Giá bán/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /^Sửa giá, chiết khấu/ }));
  fireEvent.change(screen.getByLabelText(/^Giá bán/), { target: { value: "" } });
  fireEvent.change(screen.getByLabelText(/^Giá bán/), { target: { value: "90.000" } });
  expect(screen.getByLabelText(/^Giá bán/)).toBeTruthy();
  await save();
  await waitFor(() => {
    expect(posts).toHaveLength(1);
  });
  expect(posts[0]?.body).toMatchObject({ items: [{ variantId: "v1", qty: 1, unitPrice: 90_000 }] });
});

it("bản gọn: ghi chú đã gõ vẫn mở khi quay lại hội thoại; ô trống thì gom về nút", async () => {
  open();
  await line();
  fireEvent.click(screen.getByRole("button", { name: "Ghi chú in phiếu" }));
  const note = screen.getByLabelText("Ghi chú khách hàng (để in)");
  fireEvent.input(note, { target: { value: "gọi trước" } });
  fireEvent.input(note, { target: { value: "" } });
  expect(screen.getByLabelText("Ghi chú khách hàng (để in)")).toBeTruthy();
  fireEvent.input(note, { target: { value: "gọi trước" } });
  go("sang B");
  await line();
  expect(screen.queryByLabelText("Ghi chú khách hàng (để in)")).toBeNull();
  go("sang A");
  await line();
  expect(screen.getByLabelText("Ghi chú khách hàng (để in)")).toHaveProperty("value", "gọi trước");
});

it("bản gọn: kích thước sai thì khối Vận chuyển không thu lại được và đơn không gửi", async () => {
  open();
  await pickNew();
  fireEvent.click(screen.getByRole("button", { name: "Sửa vận chuyển" }));
  fireEvent.change(screen.getByLabelText("Chiều dài"), { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Thu gọn vận chuyển" }));
  expect(screen.getByText(/^Kích thước: điền đủ/)).toBeTruthy();
  await save();
  expect(posts).toHaveLength(0);
  fireEvent.change(screen.getByLabelText("Chiều dài"), { target: { value: "25" } });
  fireEvent.click(screen.getByRole("button", { name: "Thu gọn vận chuyển" }));
  expect(screen.getByText(/^25 x 20 x 10 cm/)).toBeTruthy();
});

/** Thêm món, lưu: thân gửi có địa chỉ của khách A, không có trường phone hay dấu *. */
async function savedWithoutPhone() {
  await pickNew();
  await save();
  await waitFor(() => {
    expect(posts).toHaveLength(1);
  });
  const body = posts[0]?.body;
  expect(body).toMatchObject({
    customerId: customerOf(A).id,
    conversationId: A,
    shipAddress: { line: "5 Hàng Bông" },
  });
  expect(body).not.toHaveProperty("shipAddress.phone");
  expect(JSON.stringify(body)).not.toContain("*");
}

it("SĐT đang che, xem được hồ sơ: lên đơn không gửi phone, địa chỉ vẫn gửi đủ", async () => {
  extra = ["customer.detail"];
  cardPhones = () => ["******0001"];
  const id = customerOf(A).id;
  const address = {
    name: "Khách A",
    phone: "******2222",
    line: "5 Hàng Bông",
    provinceCode: "01",
    wardCode: "001",
  };
  profile = {
    id,
    fullName: "Khách A",
    identities: [{ id: "i1", kind: "phone", value: "******0001" }],
    addresses: [{ id: "a1", customerId: id, isDefault: true, version: 1, address }],
    stats: { deliveredCount: 0, returnedCount: 0 },
  };
  open();
  expect(await screen.findByText(/\*{6}2222/)).toBeTruthy();
  await savedWithoutPhone();
});

it("SĐT đang che, không xem được hồ sơ: vẫn lên được đơn có địa chỉ, không gửi phone", async () => {
  cardPhones = () => ["******0001"];
  open();
  fireEvent.change(await line(), { target: { value: "5 Hàng Bông" } });
  expect(screen.getByText(/\*{6}0001/)).toBeTruthy();
  await savedWithoutPhone();
});

it("khách mới lên đơn đầu xong: đơn kế tiếp tự điền SĐT, địa chỉ vừa ghi vào hồ sơ", async () => {
  extra = ["customer.detail"];
  cardPhones = () => [];
  const id = customerOf(A).id;
  const stats = { deliveredCount: 0, returnedCount: 0 };
  profile = { id, fullName: "Khách A", identities: [], addresses: [], stats };
  answer = () => {
    const address = { name: "Khách A", phone: "0900000789", line: "8 Lê Lợi", provinceCode: "01", wardCode: "001" };
    profile = {
      id,
      fullName: "Khách A",
      identities: [{ id: "i1", kind: "phone", value: "+84900000789" }],
      addresses: [{ id: "a1", customerId: id, isDefault: true, version: 1, address }],
      stats,
    };
    return created();
  };
  open();
  await line();
  await pickNew();
  await save();
  expect(await screen.findByText(/8 Lê Lợi/)).toBeTruthy();
  expect(screen.getByText(/0900 000 789/)).toBeTruthy();
});

const pastOrder = (id: string, line: string, extraFields: object = {}) => ({
  id,
  code: id,
  label: "confirmed",
  status: "confirmed",
  customerId: customerOf(A).id,
  customerName: "Khách A",
  grandTotal: 1,
  codAmount: 1,
  itemCount: 1,
  createdAt: "2027-01-01T00:00:00Z",
  duplicateSuspect: false,
  shipAddress: { name: "Người Nhận", phone: "0900000555", line, provinceCode: "01", wardCode: "001" },
  ...extraFields,
});
const oldProfile = () => {
  extra = ["customer.detail"];
  const id = customerOf(A).id;
  const address = { name: "Khách A", phone: "0900000001", line: "12 Duy Tân", provinceCode: "01", wardCode: "001" };
  profile = {
    id,
    fullName: "Khách A",
    identities: [{ id: "i1", kind: "phone", value: "0900000001" }],
    addresses: [{ id: "a1", customerId: id, isDefault: true, version: 1, address }],
    stats: { deliveredCount: 0, returnedCount: 0 },
  };
};

it("khách đã có đơn: điền địa chỉ của đơn gần nhất còn hiệu lực, không lấy địa chỉ mặc định cũ", async () => {
  oldProfile();
  orders = [
    pastOrder("huy", "1 Đơn Hủy", { label: "cancelled" }),
    pastOrder("tra", "2 Đơn Trả", { kind: "customer_return" }),
    pastOrder("quay", "", { shipAddress: undefined }),
    pastOrder("moi", "18 Trần Duy Hưng"),
    pastOrder("cu", "3 Đơn Cũ"),
  ];
  open();
  expect(await screen.findByText(/18 Trần Duy Hưng/)).toBeTruthy();
  expect(screen.getByText(/0900 000 555/)).toBeTruthy();
  expect(screen.queryByText(/12 Duy Tân/)).toBeNull();
});

it("lưu đơn giao nơi khác xong: đơn kế tiếp lấy địa chỉ vừa giao", async () => {
  oldProfile();
  orders = [pastOrder("cu", "3 Đơn Cũ")];
  answer = () => {
    orders = [pastOrder("moi", "18 Trần Duy Hưng"), ...orders];
    return created();
  };
  open();
  expect(await screen.findByText(/3 Đơn Cũ/)).toBeTruthy();
  await pickNew();
  await save();
  expect(await screen.findByText(/18 Trần Duy Hưng/)).toBeTruthy();
});

it("SĐT người nhận của đơn gần nhất đang che: gửi mã đơn để máy chủ lấy đúng số", async () => {
  oldProfile();
  const address = { name: "Người Nhận", phone: "******2222", line: "5 Hàng Bông", provinceCode: "01", wardCode: "001" };
  orders = [pastOrder("o-cu", "", { shipAddress: address })];
  open();
  expect(await screen.findByText(/5 Hàng Bông/)).toBeTruthy();
  await pickNew();
  await save();
  await waitFor(() => {
    expect(posts).toHaveLength(1);
  });
  expect(posts[0]?.body).toMatchObject({ phoneFromOrderId: "o-cu", shipAddress: { line: "5 Hàng Bông" } });
  expect(posts[0]?.body).not.toHaveProperty("shipAddress.phone");
});

it("SĐT che của đơn gần nhất, sang hội thoại khác rồi quay lại: vẫn gửi mã đơn đó", async () => {
  oldProfile();
  const address = { name: "Người Nhận", phone: "******2222", line: "5 Hàng Bông", provinceCode: "01", wardCode: "001" };
  orders = [pastOrder("o-cu", "", { shipAddress: address })];
  open();
  expect(await screen.findByText(/5 Hàng Bông/)).toBeTruthy();
  await pickNew();
  go("sang B");
  await line();
  go("sang A");
  expect(await screen.findByText(/5 Hàng Bông/)).toBeTruthy();
  await save();
  await waitFor(() => {
    expect(posts).toHaveLength(1);
  });
  expect(posts[0]?.body).toMatchObject({ phoneFromOrderId: "o-cu" });
});

it("chưa có đơn nào dùng được: vẫn điền địa chỉ mặc định", async () => {
  oldProfile();
  orders = [pastOrder("huy", "1 Đơn Hủy", { label: "cancelled" })];
  open();
  expect(await screen.findByText(/12 Duy Tân/)).toBeTruthy();
});
