// @vitest-environment jsdom
// Danh sách "Cần hoàn khách": tài khoản nhận hoàn theo quyền, thêm và xem số tài khoản, ghi đã trả nhiều khoản.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useLocation } from "react-router";
import { toast } from "sonner";
import { afterEach, expect, it, vi } from "vitest";
import type { RefundObligation } from "../../api";
import { emptyWrites, meReply, renderScreens, reply, stubApi, type WriteQueue } from "../../app/screenTestkit";
import { RefundList } from "./RefundList";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const CUSTOMER = "0195f3b2-0001-7000-8000-00000000000c";
const ACCOUNT = {
  id: "0195f3b2-0002-7000-8000-0000000000a1",
  bankBin: "970436",
  bankName: "Vietcombank",
  bankLast4: "5678",
  accountHolder: "NGUYEN THI LAN",
  savedAt: "2026-12-30T03:00:00Z",
};
const row = (n: number, patch: Partial<RefundObligation> = {}): RefundObligation => ({
  id: `d${String(n)}`,
  orderId: `o${String(n)}`,
  orderCode: `DH${String(n)}`,
  source: "order_cancel",
  amount: 100_000 * n,
  paidAmount: 0,
  status: "open",
  createdAt: "2026-12-28T02:00:00Z",
  version: 1,
  customerId: CUSTOMER,
  ...patch,
});

let view: ReturnType<typeof renderScreens>;
function show(perms: readonly string[], rows: readonly RefundObligation[], queue: Partial<WriteQueue> = {}) {
  const fake = stubApi(
    { ...emptyWrites(), ...queue },
    (_, p) => {
      if (p === "/api/v1/me")
        return meReply(perms.map((permission) => ({ permission, scope: { type: "all", id: "" } })));
      if (p.endsWith("/counts"))
        return reply({ total: rows.length, open: rows.length, paid: 0, waived: 0, openRemaining: 0 });
      return reply({ items: rows });
    },
    (_, p) =>
      p.endsWith("/reveal")
        ? reply({ ...ACCOUNT, bankAccount: "190312345678" })
        : p.endsWith("/bank-account")
          ? reply(ACCOUNT)
          : reply(row(1, { status: "paid", paidAmount: 100_000 })),
  );
  view = renderScreens([], "/x", [
    { path: "/x", element: <RefundList /> },
    { path: "/inbox/:id", element: <Inbox /> },
  ]);
  return fake;
}
/** Hộp chat giả: hiện đường đang mở và lời nhắn soạn sẵn nhận được. */
function Inbox() {
  const at = useLocation();
  const state: unknown = at.state;
  return <p>{JSON.stringify([at.pathname, state])}</p>;
}
const READ = "cash.cod.read";
const RECORD = "cash.refunds.record";
const WRITE = "customer.write";
const button = (name: RegExp | string) => screen.findByRole<HTMLButtonElement>("button", { name });
const CHAT = "0195f3b2-0003-7000-8000-0000000000c1";
const CHAT_READ = "conversation.read";

it("khoản có tài khoản: hiện ngân hàng, 4 số cuối, chủ tài khoản, ngày lưu; không hiện số đầy đủ", async () => {
  show([READ], [row(1, { bankAccount: ACCOUNT })]);
  await screen.findByText("Vietcombank ••••5678");
  screen.getByText("NGUYEN THI LAN · lưu ngày 30/12/2026");
  // Chỉ xem: không tích, không sửa, không xem số.
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(screen.queryByRole("button", { name: /Sửa|Thêm tài khoản|Xem số tài khoản/ })).toBeNull();
});

it("khoản chưa có tài khoản: người sửa hồ sơ khách thêm được qua đường của khách, không có nút xem số", async () => {
  const fake = show([READ, WRITE], [row(1)]);
  await screen.findByText("Chưa có tài khoản nhận hoàn");
  expect(screen.queryByRole("button", { name: "Xem số tài khoản" })).toBeNull();
  fireEvent.click(await button("Thêm tài khoản"));
  const box = await screen.findByRole("dialog", { name: "Thêm tài khoản nhận hoàn" });
  // Chưa điền: báo lỗi từng ô, không gửi.
  fireEvent.click(within(box).getByRole("button", { name: "Lưu tài khoản" }));
  within(box).getByText("Chọn một ngân hàng trong danh sách");
  within(box).getByText("Số tài khoản từ 6 đến 19 số, không có chữ");
  within(box).getByText("Nhập tên chủ tài khoản");
  expect(fake.writes).toEqual([]);
  const bank = within(box).getByLabelText("Ngân hàng *");
  fireEvent.focus(bank);
  fireEvent.change(bank, { target: { value: "vietcom" } });
  fireEvent.click(await screen.findByText("Vietcombank"));
  fireEvent.change(within(box).getByLabelText("Số tài khoản *"), { target: { value: "1903 1234 5678" } });
  fireEvent.change(within(box).getByLabelText("Tên chủ tài khoản *"), { target: { value: "nguyen thi lan" } });
  fireEvent.click(within(box).getByRole("button", { name: "Lưu tài khoản" }));
  const sent = {
    bankBin: "970436",
    bankName: "Vietcombank",
    bankAccount: "190312345678",
    accountHolder: "NGUYEN THI LAN",
  };
  await waitFor(() => {
    expect(fake.writes.map((w) => [w.method, w.path, w.body])).toEqual([
      ["PUT", `/api/v1/customers/${CUSTOMER}/bank-account`, sent],
    ]);
  });
  expect(fake.writes[0]?.key).toBeTruthy();
});

it("người ghi hoàn tiền (không sửa hồ sơ khách): sửa qua đường của hoàn tiền, xem số đầy đủ có nút sao chép", async () => {
  const fake = show([READ, RECORD], [row(1, { bankAccount: ACCOUNT })]);
  fireEvent.click(await button("Xem số tài khoản"));
  const box = await screen.findByRole("dialog");
  expect(within(box).queryByText("190312345678")).toBeNull();
  fireEvent.click(within(box).getByRole("button", { name: "Xem số tài khoản" }));
  await within(box).findByText("190312345678");
  within(box).getByRole("button", { name: "Sao chép số tài khoản" });
  expect(fake.writes[0]).toMatchObject({ method: "POST", path: "/api/v1/refund-obligations/d1/bank-account/reveal" });
  fireEvent.click(within(box).getByRole("button", { name: "Đóng" }));
  await waitFor(() => {
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  expect(screen.queryByText("190312345678")).toBeNull();

  fireEvent.click(await button("Sửa"));
  const form = await screen.findByRole("dialog", { name: "Sửa tài khoản nhận hoàn" });
  // Sửa: số cũ không điền sẵn.
  expect(within(form).getByLabelText<HTMLInputElement>("Số tài khoản *").value).toBe("");
  fireEvent.change(within(form).getByLabelText("Số tài khoản *"), { target: { value: "000111222" } });
  fireEvent.click(within(form).getByRole("button", { name: "Lưu tài khoản" }));
  await waitFor(() => {
    expect(fake.writes).toHaveLength(2);
  });
  expect(fake.writes[1]?.path).toBe("/api/v1/refund-obligations/d1/bank-account");
});

it("khoản của khách lẻ (máy chủ không trả customerId): không có chỗ thêm tài khoản", async () => {
  show([READ, RECORD, WRITE], [row(1, { customerId: undefined })]);
  await screen.findByText("DH1");
  expect(screen.queryByText("Chưa có tài khoản nhận hoàn")).toBeNull();
  expect(screen.queryByRole("button", { name: "Thêm tài khoản" })).toBeNull();
});

it("chưa có tài khoản, khách có cuộc chat: Nhắn xin tài khoản mở đúng cuộc chat kèm tin soạn sẵn, không tự gửi", async () => {
  const fake = show(
    [READ, CHAT_READ],
    [row(3, { orderCode: "DH96129774", amount: 329_000, paidAmount: 29_000, chat: { id: CHAT } })],
  );
  const link = await screen.findByRole("link", { name: "Nhắn xin tài khoản" });
  expect(link.getAttribute("href")).toBe(`/inbox/${CHAT}`);
  expect(screen.queryByText(/Đã nhắn xin/)).toBeNull();
  fireEvent.click(link);
  const opened = await screen.findByText(/^\["\/inbox\//);
  expect(JSON.parse(opened.textContent)).toEqual([
    `/inbox/${CHAT}`,
    {
      loiNhanSan:
        "Dạ shop ELIMAZ hoàn 300.000đ cho đơn DH96129774 ạ. " +
        "Anh/chị gửi giúp shop ngân hàng, số tài khoản và tên chủ tài khoản để shop chuyển khoản nhé.",
    },
  ]);
  expect(fake.writes).toEqual([]);
});

it("chưa có tài khoản, khách chưa có cuộc chat: không có đường nhắn, hiện lý do", async () => {
  show([READ, CHAT_READ], [row(1)]);
  await screen.findByText("Chưa có cuộc chat");
  screen.getByText("Chưa có tài khoản nhận hoàn");
  expect(screen.queryByRole("link", { name: /Nhắn/ })).toBeNull();
});

it("đã nhắn xin: hiện mốc giờ cho mọi người xem, nút thành Nhắn lại; người không đọc Hộp chat không có nút nhắn", async () => {
  const asked = row(1, { chat: { id: CHAT }, accountAskedAt: "2026-12-31T07:05:00Z" });
  show([READ, CHAT_READ], [asked]);
  await screen.findByText("Đã nhắn xin · 14:05 31/12");
  expect(screen.getByRole("link", { name: "Nhắn lại" }).getAttribute("href")).toBe(`/inbox/${CHAT}`);
  expect(screen.queryByText("Chưa có tài khoản nhận hoàn")).toBeNull();
  cleanup();
  show([READ], [asked, row(2)]);
  await screen.findByText("Đã nhắn xin · 14:05 31/12");
  expect(screen.queryByRole("link", { name: /Nhắn/ })).toBeNull();
  expect(screen.queryByText("Chưa có cuộc chat")).toBeNull();
});

it("đã có tài khoản: không mời nhắn xin, không hiện nhãn đã nhắn", async () => {
  show([READ, CHAT_READ, WRITE], [row(1, { bankAccount: ACCOUNT })]);
  await screen.findByText("Vietcombank ••••5678");
  expect(screen.queryByRole("link", { name: /Nhắn/ })).toBeNull();
  expect(screen.queryByText(/Đã nhắn xin|Chưa có cuộc chat/)).toBeNull();
});

it("khoản đã trả một phần: số đã hoàn nằm dưới số tiền còn phải hoàn, không còn cột riêng", async () => {
  show([READ], [row(3, { paidAmount: 50_000 }), row(1)]);
  const paid = await screen.findByText("Đã hoàn", { exact: false, selector: "td div" });
  expect(paid.textContent).toContain("50.000");
  expect(paid.closest("td")?.textContent).toContain("250.000");
  expect(screen.queryByRole("columnheader", { name: "Đã hoàn" })).toBeNull();
  expect(screen.getAllByText("Đã hoàn", { exact: false, selector: "td div" })).toHaveLength(1);
});

it("ghi đã trả bị từ chối vì khách vừa đổi tài khoản: hộp báo đúng một câu, hiện tài khoản mới, bấm lại gửi mã mới", async () => {
  const shout = vi.spyOn(toast, "error");
  const NEW = {
    ...ACCOUNT,
    id: "0195f3b2-0002-7000-8000-0000000000a2",
    bankBin: "970422",
    bankName: "MBBank",
    bankLast4: "4135",
  };
  const rows = [row(1, { bankAccount: ACCOUNT })];
  const fake = show([READ, RECORD], rows, {
    replies: [{ status: 409, body: { error: "version_conflict", request_id: "t" } }],
  });
  fireEvent.click(await button("Đã trả khách"));
  const box = await screen.findByRole("dialog");
  expect(box.textContent).toContain("Vietcombank ••••5678");
  // Khách đổi tài khoản ở máy khác: lần đọc lại sau sẽ ra tài khoản mới.
  rows[0] = row(1, { bankAccount: NEW });
  fireEvent.click(within(box).getByRole("button", { name: "Ghi đã trả" }));
  await within(box).findByText("Khoản hoàn hoặc tài khoản nhận hoàn của khách vừa đổi. Xem lại rồi ghi lại.");
  await waitFor(() => {
    expect(box.textContent).toContain("MBBank ••••4135");
  });
  expect(box.textContent).not.toContain("Vietcombank ••••5678");
  expect(box.textContent).not.toContain("Người khác vừa sửa mục này");
  expect(shout).not.toHaveBeenCalled();
  fireEvent.click(within(box).getByRole("button", { name: "Ghi đã trả" }));
  await waitFor(() => {
    expect(fake.writes).toHaveLength(2);
  });
  expect(fake.writes.map((w) => w.body)).toEqual([
    { amount: 100_000, reference: "Chuyển khoản", method: "transfer", bankAccountId: ACCOUNT.id },
    { amount: 100_000, reference: "Chuyển khoản", method: "transfer", bankAccountId: NEW.id },
  ]);
  expect(fake.writes[0]?.key).not.toBe(fake.writes[1]?.key);
});

it("sau lần từ chối, danh sách tự đọc lại ra tài khoản khác nữa: hộp không tự đổi, bấm ghi gửi mã đang ghim", async () => {
  const B = {
    ...ACCOUNT,
    id: "0195f3b2-0002-7000-8000-0000000000a2",
    bankBin: "970422",
    bankName: "MBBank",
    bankLast4: "4135",
  };
  const C = {
    ...ACCOUNT,
    id: "0195f3b2-0002-7000-8000-0000000000a3",
    bankBin: "970407",
    bankName: "Techcombank",
    bankLast4: "9888",
  };
  const rows = [row(1, { bankAccount: ACCOUNT })];
  const fake = show([READ, RECORD], rows, {
    replies: [
      { status: 409, body: { error: "version_conflict", request_id: "t" } },
      { status: 409, body: { error: "version_conflict", request_id: "t" } },
    ],
  });
  fireEvent.click(await button("Đã trả khách"));
  const box = await screen.findByRole("dialog");
  rows[0] = row(1, { bankAccount: B });
  fireEvent.click(within(box).getByRole("button", { name: "Ghi đã trả" }));
  await waitFor(() => {
    expect(box.textContent).toContain("MBBank ••••4135");
  });
  // Khách lại đổi tài khoản; danh sách trên màn đọc lại và đã thấy bản mới, không có lần từ chối nào.
  rows[0] = row(1, { bankAccount: C });
  await view.qc.invalidateQueries();
  await screen.findByText("Techcombank ••••9888");
  expect(box.textContent).toContain("MBBank ••••4135");
  expect(box.textContent).not.toContain("Techcombank");
  fireEvent.click(within(box).getByRole("button", { name: "Ghi đã trả" }));
  await waitFor(() => {
    expect(fake.writes).toHaveLength(2);
  });
  expect(fake.writes[1]?.body).toMatchObject({ bankAccountId: B.id });
  // Máy chủ lại từ chối: lại một câu, lại ghim bản vừa đọc.
  await waitFor(() => {
    expect(box.textContent).toContain("Techcombank ••••9888");
  });
  within(box).getByText("Khoản hoàn hoặc tài khoản nhận hoàn của khách vừa đổi. Xem lại rồi ghi lại.");
});

it("ghi nhiều khoản: hộp ghim các khoản lúc mở, danh sách tự đọc lại đổi tài khoản thì hộp vẫn gửi mã đã thấy", async () => {
  const B = { ...ACCOUNT, id: "0195f3b2-0002-7000-8000-0000000000a2", bankLast4: "4135" };
  const rows = [row(1, { bankAccount: ACCOUNT }), row(2), row(3)];
  const fake = show([READ, RECORD], rows);
  const box = await pickAllAndOpen();
  rows[0] = row(1, { bankAccount: B });
  await view.qc.invalidateQueries();
  await screen.findByText("Vietcombank ••••4135");
  fireEvent.click(within(box).getByRole("button", { name: "Ghi đã trả 3 khoản" }));
  await waitFor(() => {
    expect(fake.writes).toHaveLength(3);
  });
  expect(fake.writes[0]?.body).toMatchObject({ bankAccountId: ACCOUNT.id });
});

async function pickAllAndOpen() {
  fireEvent.click(await screen.findByRole("checkbox", { name: "Chọn khoản của đơn DH1" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Chọn khoản của đơn DH2" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Chọn khoản của đơn DH3" }));
  fireEvent.click(await button(/Ghi đã trả \(3\)/));
  return screen.findByRole("dialog");
}
const ticked = (code: string) =>
  screen.getByRole("checkbox", { name: `Chọn khoản của đơn ${code}`, hidden: true }).getAttribute("aria-checked");

it("ghi đã trả 3 khoản, khoản giữa lỗi: mỗi khoản một khóa, khoản lỗi còn tích kèm lý do, khoản xong bỏ tích", async () => {
  const rows = [row(1, { bankAccount: ACCOUNT }), row(2, { paidAmount: 50_000 }), row(3)];
  const fake = show([READ, RECORD], rows, {
    replies: [
      { status: 200, body: row(1, { status: "paid" }) },
      { status: 409, body: { error: "version_conflict", request_id: "t" } },
      { status: 200, body: row(3, { status: "paid" }) },
    ],
  });
  const box = await pickAllAndOpen();
  within(box).getByText("3 khoản");
  // 100.000 + (200.000 - 50.000) + 300.000
  expect(box.textContent).toContain("550.000");
  fireEvent.click(within(box).getByRole("button", { name: "Ghi đã trả 3 khoản" }));
  await waitFor(() => {
    expect(fake.writes).toHaveLength(3);
  });
  expect(fake.writes.map((w) => [w.path, w.body])).toEqual([
    [
      "/api/v1/refund-obligations/d1/payments",
      { amount: 100_000, reference: "Chuyển khoản", method: "transfer", bankAccountId: ACCOUNT.id },
    ],
    ["/api/v1/refund-obligations/d2/payments", { amount: 150_000, reference: "Chuyển khoản", method: "transfer" }],
    ["/api/v1/refund-obligations/d3/payments", { amount: 300_000, reference: "Chuyển khoản", method: "transfer" }],
  ]);
  expect(new Set(fake.writes.map((w) => w.key)).size).toBe(3);
  const alert = await within(box).findByRole("alert");
  within(alert).getByText("1 khoản chưa ghi được, vẫn còn tích");
  within(alert).getByText("Đơn DH2");
  expect(alert.textContent).toContain("Khoản hoàn hoặc tài khoản nhận hoàn của khách vừa đổi");
  expect([ticked("DH1"), ticked("DH2"), ticked("DH3")]).toEqual(["false", "true", "false"]);
  // Bấm lại chỉ gửi khoản lỗi, giữ khóa cũ của khoản đó.
  fireEvent.click(within(box).getByRole("button", { name: "Ghi đã trả 1 khoản" }));
  await waitFor(() => {
    expect(fake.writes).toHaveLength(4);
  });
  expect(fake.writes[3]?.path).toBe("/api/v1/refund-obligations/d2/payments");
  expect(fake.writes[3]?.key).toBe(fake.writes[1]?.key);
});

it("đang ghi: khóa nút, cách trả và không đóng được hộp; gửi lần lượt từng khoản", async () => {
  let release: () => void = () => undefined;
  const hold = new Promise<void>((done) => {
    release = done;
  });
  const fake = show([READ, RECORD], [row(1), row(2), row(3)], { hold });
  const box = await pickAllAndOpen();
  fireEvent.click(within(box).getByRole("radio", { name: "Tiền mặt" }));
  fireEvent.click(within(box).getByRole("button", { name: "Ghi đã trả 3 khoản" }));
  await waitFor(() => {
    expect(fake.writes).toHaveLength(1);
  });
  expect(fake.writes[0]?.body).toEqual({ amount: 100_000, reference: "Tiền mặt", method: "cash" });
  within(box).getByText("Đang ghi 0/3 khoản…");
  expect(within(box).getByRole<HTMLButtonElement>("button", { name: "Hủy" }).disabled).toBe(true);
  expect(within(box).getByRole<HTMLButtonElement>("button", { name: /Ghi đã trả 3 khoản/ }).disabled).toBe(true);
  fireEvent.click(within(box).getByRole("button", { name: "Close" }));
  for (const r of within(box).getAllByRole<HTMLButtonElement>("radio")) expect(r.disabled).toBe(true);
  fireEvent.keyDown(box, { key: "Escape" });
  expect(screen.queryByRole("dialog")).not.toBeNull();
  // Khoản thứ hai chỉ đi sau khi khoản đầu có trả lời.
  expect(fake.writes).toHaveLength(1);
  release();
  await waitFor(() => {
    expect(fake.writes).toHaveLength(3);
  });
  await waitFor(() => {
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
