// @vitest-environment jsdom
// Khối Tài khoản ngân hàng trong hồ sơ khách: xem dạng che, thêm, sửa theo quyền, ẩn khi hồ sơ không lưu được tài khoản.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { bodyOf, meReply, renderScreens, reply } from "../../app/screenTestkit";
import { screens } from "./route";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const READ = ["customer.read", "customer.detail"];
const PATH = "/api/v1/customers/c1/bank-account";
const ACCOUNT = {
  id: "b1",
  bankBin: "970436",
  bankName: "Vietcombank",
  bankLast4: "5678",
  accountHolder: "NGUYEN THI LAN",
  savedAt: "2027-01-01T03:00:00Z",
};
const customer = {
  id: "c1",
  code: "KH1",
  fullName: "Nguyễn Lan",
  version: 1,
  stats: { orderCount: 0, deliveredCount: 0, returnedCount: 0, totalSpent: 0, returnRateBp: 0 },
  identities: [],
  addresses: [],
};

/** slot là câu trả lời của máy chủ; lưu xong thì lần đọc sau trả tài khoản vừa lưu. */
function show(perms: string[], slot: { storable: boolean; bankAccount?: typeof ACCOUNT } | number) {
  let now = slot;
  const writes: { method: string; path: string; key: string | null; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (req: Request) => {
      const { pathname } = new URL(req.url);
      if (req.method !== "GET") {
        const body = await bodyOf(req);
        writes.push({ method: req.method, path: pathname, key: req.headers.get("Idempotency-Key"), body });
        now = { storable: true, bankAccount: ACCOUNT };
        return reply(ACCOUNT);
      }
      if (pathname === "/api/v1/me")
        return meReply(perms.map((p) => ({ permission: p, scope: { type: "all", id: "" } })));
      if (pathname === PATH) return typeof now === "number" ? reply({ error: "internal" }, now) : reply(now);
      if (pathname === "/api/v1/customers/counts")
        return reply({ total: 0, tabs: { buyMany: 0, buyOften: 0, buyLapsed: 0 } });
      if (pathname === "/api/v1/customers/c1") return reply(customer);
      return reply({ items: [] });
    }),
  );
  renderScreens(screens, "/khach?khach=c1");
  return writes;
}

it("khách chưa có tài khoản, không có khoản hoàn nào: thêm được ngay trong hồ sơ", async () => {
  const writes = show([...READ, "customer.write"], { storable: true });
  await screen.findByText("Chưa có tài khoản nhận tiền hoàn.");
  fireEvent.click(screen.getByRole("button", { name: "Thêm tài khoản" }));
  const box = await screen.findByRole("dialog", { name: "Thêm tài khoản nhận hoàn" });
  const bank = within(box).getByLabelText("Ngân hàng *");
  fireEvent.focus(bank);
  fireEvent.change(bank, { target: { value: "vietcom" } });
  fireEvent.click(await screen.findByText("Vietcombank"));
  fireEvent.change(within(box).getByLabelText("Số tài khoản *"), { target: { value: "1903 1234 5678" } });
  fireEvent.change(within(box).getByLabelText("Tên chủ tài khoản *"), { target: { value: "nguyen thi lan" } });
  fireEvent.click(within(box).getByRole("button", { name: "Lưu tài khoản" }));
  await screen.findByText("Vietcombank ••••5678");
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({
    method: "PUT",
    path: PATH,
    body: {
      bankBin: "970436",
      bankName: "Vietcombank",
      bankAccount: "190312345678",
      accountHolder: "NGUYEN THI LAN",
    },
  });
  expect(writes[0]?.key).toBeTruthy();
});

it("đã có tài khoản: hiện 4 số cuối, hộp Sửa không điền sẵn số cũ", async () => {
  show([...READ, "customer.write"], { storable: true, bankAccount: ACCOUNT });
  await screen.findByText("Vietcombank ••••5678");
  screen.getByText(/NGUYEN THI LAN · lưu ngày/u);
  fireEvent.click(screen.getByRole("button", { name: "Sửa tài khoản" }));
  const box = await screen.findByRole("dialog", { name: "Sửa tài khoản nhận hoàn" });
  expect(within(box).getByLabelText<HTMLInputElement>("Số tài khoản *").value).toBe("");
});

it("không có quyền sửa khách: chỉ xem", async () => {
  show(READ, { storable: true, bankAccount: ACCOUNT });
  await screen.findByText("Vietcombank ••••5678");
  expect(screen.queryByRole("button", { name: "Sửa tài khoản" })).toBeNull();
});

it("Khách lẻ (máy chủ báo không lưu được): không có khối", async () => {
  show([...READ, "customer.write"], { storable: false });
  await screen.findByRole("heading", { name: "Nguyễn Lan" });
  await waitFor(() => {
    expect(screen.queryByText("Tài khoản ngân hàng")).toBeNull();
  });
});

it("tải lỗi: báo lỗi, không vẽ như chưa có, không cho thêm", async () => {
  show([...READ, "customer.write"], 403);
  await screen.findByText("Bạn chưa được xem tài khoản ngân hàng");
  expect(screen.queryByText("Chưa có tài khoản nhận tiền hoàn.")).toBeNull();
  expect(screen.queryByRole("button", { name: "Thêm tài khoản" })).toBeNull();
});
