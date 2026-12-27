// @vitest-environment jsdom
// Chống gian lận (plan việc 11): đơn máy giữ, đề nghị cần người thứ hai duyệt, trùng CCCD. Bấm tới bước cuối trên máy chủ
// giả của dev:gia, số tiền theo bảng ví dụ. Quyên là Chủ shop, Thu Hà là nhân viên.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CTV_ROWS, balancesOf, ctvGia } from "../../../qa/fakeCtv";
import { donGia } from "../../../qa/fakeDon";
import { ME, OTHER } from "../../../qa/fakeKyChi";
import type { Attribution } from "../../api";
import { emptyWrites, renderScreens, reply, stubApi, type WriteQueue } from "../../app/screenTestkit";
import { formatMoney } from "../../shared/khung";
import type { ChangeRequest } from "./newApi";
import { screens } from "./route";

const PERMS = [
  "affiliate.read",
  "affiliate.manage",
  "affiliate.adjust",
  "affiliate.attribution.manage",
  "affiliate.attribution.release",
  "affiliate.payout.approve",
  "order.read",
];
const rowOf = (code: string) => {
  const r = CTV_ROWS.find((x) => x.affiliate.code === code);
  if (r === undefined) throw new Error(code);
  return r;
};
const THU = rowOf("SEN001");
const MAU = rowOf("QUYNH002");
let step = 0;
let fake: WriteQueue;

function call(method: string, path: string, body: Record<string, unknown> = {}, thu = "") {
  const a = ctvGia(
    method,
    new URL(`http://gia/api/v1${path}`),
    body,
    `s-${String(++step)}`,
    `http://gia/ctv?thu=${thu}`,
  );
  if (a === undefined) throw new Error(path);
  return a.body;
}
const attribution = (code: string) =>
  (call("GET", "/affiliate-attributions?limit=1000") as { items: Attribution[] }).items.find(
    (a) => a.orderCode === code,
  );
const requests = (status = "open") =>
  (call("GET", `/affiliate-change-requests?status=${status}`) as { items: ChangeRequest[] }).items;

function open(path: string, o: { thu?: string; perms?: readonly string[] } = {}) {
  const thu = o.thu ?? "";
  const staff = thu.includes("la-thu-ha");
  const referer = `http://gia/ctv?thu=${thu}`;
  const ask = (method: string, url: string, body: Record<string, unknown>, key?: string) => {
    const u = new URL(url, "http://gia");
    const a = ctvGia(method, u, body, key, referer) ?? donGia(method, u, body);
    return a === undefined ? reply({ error: "not_found", request_id: "t" }, 404) : reply(a.body, a.status);
  };
  fake = stubApi(
    emptyWrites(),
    (_, p, q) =>
      p === "/api/v1/me"
        ? reply({
            userId: staff ? OTHER : ME,
            email: "a@elimaz.vn",
            isOwner: !staff,
            grants: (o.perms ?? PERMS).map((permission) => ({ permission, scope: { type: "all", id: "" } })),
          })
        : ask("GET", `${p}?${q.toString()}`, {}),
    (f, p, body) => ask("POST", p, body, f.writes.at(-1)?.key ?? undefined),
  );
  return renderScreens(screens, path);
}
const REVIEW = "/ctv/so?muc=can-xem";
/** Dòng của danh sách có chữ này. */
async function line(text: string) {
  const li = (await screen.findAllByText(text)).map((x) => x.closest("li")).find((x) => x !== null);
  if (li == null) throw new Error(text);
  return li;
}
const press = (box: HTMLElement, name: string | RegExp) => {
  fireEvent.click(within(box).getByRole("button", { name }));
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("đơn 5.000.000đ đang giữ: xem người mua, mốc; Cho tính ra 500.000đ", async () => {
  open(REVIEW);
  const li = await line("DH33000020");
  press(li, "Xem các đơn cùng người nhận");
  await within(li).findByText("Đơn đang xem");
  expect(li.textContent).toContain("5.000.000đ qua CTV này trong 30 ngày. Mốc giữ là 3.000.000đ.");
  press(li, "Cho tính");
  press(await screen.findByRole("dialog", { name: "Cho tính đơn này?" }), "Cho tính");
  await waitFor(() => {
    expect(attribution("DH33000020")).toMatchObject({ reviewStatus: "ok", commission: 500_000 });
  });
});

it("50 đơn cùng nhà: đơn thứ 4 tới mốc 3.516.000đ; ba đơn đầu tính 263.700đ", () => {
  const of = (code: string) => call("GET", `/affiliate-attributions/buyer/${attribution(code)?.id ?? ""}`);
  expect(of("DH33000103")).toMatchObject({ total: 3_516_000, orderCount: 4 });
  const codes = ["DH33000100", "DH33000101", "DH33000102"].map(attribution);
  expect(codes.map((a) => a?.reviewStatus)).toEqual(["ok", "ok", "ok"]);
  expect(codes.reduce((n, a) => n + (a?.commission ?? 0), 0)).toBe(263_700);
  expect(attribution("DH33000149")?.reviewStatus).toBe("held");
  expect(attribution("DH33000030")).toMatchObject({ reviewStatus: "rejected", commission: 0 });
});

it("đơn đổi của đơn đang giữ: nói xử lý ở đơn gốc; đơn gốc cho tính thì đơn đổi tính theo", async () => {
  open(REVIEW);
  press(await line("DH33000041"), "Cho tính");
  const box = await screen.findByRole("dialog", { name: "Cho tính đơn này?" });
  press(box, "Cho tính");
  await within(box).findByText(/Đơn đổi hàng thì xử lý ở đơn gốc/u);
  press(box, "Hủy");
  press(await line("DH33000040"), "Cho tính");
  press(await screen.findByRole("dialog", { name: "Cho tính đơn này?" }), "Cho tính");
  await waitFor(() => {
    expect(attribution("DH33000041")?.reviewStatus).toBe("ok");
  });
});

it("có quyền đề nghị mà không có quyền cho tính: chỉ còn nút Không tính", async () => {
  open(REVIEW, { perms: PERMS.filter((p) => p !== "affiliate.attribution.release") });
  const li = await line("DH31000008");
  expect(within(li).getByRole("button", { name: "Không tính" })).toBeTruthy();
  expect(within(li).queryByRole("button", { name: "Cho tính" })).toBeNull();
});

it("đề nghị của chính mình: không có nút Duyệt, hủy được", async () => {
  open(REVIEW, { thu: "la-thu-ha" });
  const li = await line("Cộng số dư");
  expect(li.textContent).toContain("+300.000đ");
  expect(within(li).queryByRole("button", { name: "Duyệt" })).toBeNull();
  expect(within(li).getByText("Chờ người khác duyệt")).toBeTruthy();
  expect(within(li).getByRole("button", { name: "Hủy đề nghị" })).toBeTruthy();
});

it("đơn đang có đề nghị chờ thì Chủ shop cũng không gắn được; người đề nghị tự duyệt bị chặn", () => {
  const ask = (path: string, body: Record<string, unknown>, thu = "") =>
    (call("POST", `/affiliate-change-requests${path}`, body, thu) as { error?: string }).error;
  const orderId = requests().find((r) => r.orderCode === "DH33000062")?.orderId;
  const body = { kind: "attribution", affiliateId: MAU.affiliate.id, orderId, reason: "Khách nói bạn này giới thiệu" };
  expect(ask("", body)).toBe("request_open");
  const own = requests().find((r) => r.requestedByName === "Thu Hà")?.id ?? "";
  expect(ask(`/${own}/decide`, { decision: "approve", version: 1 }, "la-thu-ha")).toBe("self_approval");
});

it("gắn đơn chị Lan: chưa duyệt thì 0đ, người khác duyệt mới tính 87.900đ", async () => {
  expect(balancesOf(THU).pending).toBe(0);
  open(REVIEW);
  press(await line("DH33000060"), "Duyệt");
  const box = await screen.findByRole("dialog", { name: "Duyệt đề nghị?" });
  const confirm = within(box).getByRole("button", { name: "Duyệt" });
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  await waitFor(() => {
    expect(balancesOf(THU).pending).toBe(87_900);
  });
  expect(fake.writes).toHaveLength(1);
});

it("CTV tạm dừng: không duyệt được, nói vì sao; từ chối phải ghi lý do", async () => {
  open(REVIEW);
  press(await line("DH33000061"), "Duyệt");
  const box = await screen.findByRole("dialog", { name: "Duyệt đề nghị?" });
  press(box, "Duyệt");
  await within(box).findByText(/CTV đang tạm dừng nên chưa duyệt được/u);
  press(box, "Hủy");
  press(await line("DH33000061"), "Từ chối");
  const no = await screen.findByRole("dialog", { name: "Từ chối đề nghị?" });
  const sent = fake.writes.length;
  press(no, "Từ chối");
  await within(no).findByText("Ghi lý do từ 10 đến 500 chữ");
  expect(fake.writes).toHaveLength(sent);
  fireEvent.change(within(no).getByLabelText(/^Lý do/u), { target: { value: "CTV đang tạm dừng vì nghi gian lận" } });
  press(no, "Từ chối");
  await waitFor(() => {
    expect(requests("rejected").map((r) => r.orderCode)).toContain("DH33000061");
  });
  expect(attribution("DH33000061")).toBeUndefined();
});

it("người khác xử lý trước: hiện ai, lúc nào, khóa nút", async () => {
  open(REVIEW, { thu: "nguoi-khac" });
  press(await line("DH33000013"), "Duyệt");
  const box = await screen.findByRole("dialog", { name: "Duyệt đề nghị?" });
  press(box, "Duyệt");
  await within(box).findByText(/Minh Anh đã từ chối đề nghị này lúc/u);
  expect(within(box).getByRole<HTMLButtonElement>("button", { name: "Duyệt" }).disabled).toBe(true);
});

it("người mua mua thêm lúc đang duyệt: báo số trước, số nay; bấm lại thì gửi số mới và duyệt được", async () => {
  open(REVIEW, { thu: "mua-them" });
  const li = await line("DH33000062");
  const total = requests().find((r) => r.orderCode === "DH33000062")?.buyerTotal ?? 0;
  expect(total).toBeGreaterThan(3_000_000);
  expect(li.textContent).toContain(`Người mua đã mua ${formatMoney(total)} qua CTV này, đã tới mốc giữ.`);
  press(li, "Duyệt");
  const box = await screen.findByRole("dialog", { name: "Duyệt đề nghị?" });
  press(box, "Duyệt");
  await within(box).findByText(
    `Người mua vừa mua thêm: trước ${formatMoney(total)}, nay ${formatMoney(total + 879_000)}. Xem lại rồi bấm lần nữa.`,
  );
  expect(attribution("DH33000062")).toBeUndefined();
  press(box, "Duyệt");
  await waitFor(() => {
    expect(attribution("DH33000062")).toMatchObject({ affiliateCode: "SEN001", reviewStatus: "ok" });
  });
  expect(fake.writes.map((w) => (w.body as { buyerTotal?: number }).buyerTotal)).toEqual([total, total + 879_000]);
});

const profile = (id: string, tab = "") => `/ctv?ctv=${id}${tab}`;
async function doing(name: string) {
  // Danh sách phía sau cũng có nút Thao tác; nút của hồ sơ nằm sau cùng.
  await screen.findByRole("tab", { name: "Nhận tiền" });
  const opener = (await screen.findAllByRole("button", { name: /Thao tác/u })).at(-1);
  if (opener !== undefined) fireEvent.keyDown(opener, { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name }));
}

it("nhân viên cộng số dư: Gửi duyệt, số dư chưa đổi; Chủ shop duyệt mới cộng. Trừ thì có ngay", async () => {
  const before = balancesOf(MAU).approved;
  open(profile(MAU.affiliate.id), { thu: "la-thu-ha" });
  await doing("Điều chỉnh số dư");
  const box = await screen.findByRole("dialog", { name: "Điều chỉnh số dư" });
  fireEvent.change(within(box).getByLabelText(/^Số tiền/u), { target: { value: "120000" } });
  fireEvent.change(within(box).getByLabelText(/^Lý do/u), { target: { value: "Thưởng thêm đợt Noel" } });
  press(box, "Gửi duyệt");
  await waitFor(() => {
    expect(requests().some((r) => r.amount === 120_000)).toBe(true);
  });
  expect(balancesOf(MAU).approved).toBe(before);
  await screen.findByText(/Đề nghị đang chờ duyệt/u);
  const made = requests().find((r) => r.amount === 120_000);
  call("POST", `/affiliate-change-requests/${made?.id ?? ""}/decide`, { decision: "approve", version: 1 });
  expect(balancesOf(MAU).approved).toBe(before + 120_000);

  await doing("Điều chỉnh số dư");
  const again = await screen.findByRole("dialog", { name: "Điều chỉnh số dư" });
  fireEvent.click(within(again).getByRole("radio", { name: /Trừ/u }));
  fireEvent.change(within(again).getByLabelText(/^Số tiền/u), { target: { value: "20000" } });
  fireEvent.change(within(again).getByLabelText(/^Lý do/u), { target: { value: "Trừ phần thưởng nhầm" } });
  press(again, "Lưu");
  await waitFor(() => {
    expect(balancesOf(MAU).approved).toBe(before + 100_000);
  });
});

it("nhân viên gắn đơn: chọn đơn, thấy đơn đang tính cho ai, Gửi duyệt; đơn giữ CTV cũ", async () => {
  open(profile(THU.affiliate.id), { thu: "la-thu-ha" });
  await doing("Gắn vào đơn");
  const box = await screen.findByRole("dialog", { name: "Gắn vào đơn" });
  fireEvent.change(within(box).getByLabelText(/^Đơn website/u), { target: { value: "DH33000012" } });
  fireEvent.click(await screen.findByRole("option", { name: /DH33000012/u }));
  await within(box).findByText(/đang tính cho .* \(QUYNH002\)\. Duyệt xong thì chuyển/u);
  fireEvent.change(within(box).getByLabelText(/^Lý do/u), { target: { value: "Khách nhập nhầm mã" } });
  press(box, "Gửi duyệt");
  await waitFor(() => {
    expect(requests().some((r) => r.orderCode === "DH33000012")).toBe(true);
  });
  expect(attribution("DH33000012")?.affiliateCode).toBe("QUYNH002");
});

it("trùng CCCD: không duyệt được, có link mở hồ sơ kia; trùng tài khoản chỉ cảnh báo", async () => {
  const twin = CTV_ROWS.find((r) => r !== MAU && r.profile?.idNumber === MAU.profile?.idNumber);
  const bank = CTV_ROWS.find((r) => r !== MAU && r.profile?.bankAccount === MAU.profile?.bankAccount);
  open(profile(twin?.affiliate.id ?? "", "&the=nhan-tien"));
  fireEvent.click(await screen.findByRole("button", { name: "Duyệt thông tin" }));
  const box = await screen.findByRole("dialog", { name: "Duyệt thông tin nhận tiền" });
  press(box, "Duyệt");
  const link = await within(box).findByRole("link", { name: "Mở hồ sơ đó" });
  expect(link.getAttribute("href")).toBe(`/ctv?ctv=${MAU.affiliate.id}`);
  expect(box.textContent).toContain("CCCD này đã dùng ở hồ sơ QUYNH002.");
  cleanup();
  open(profile(bank?.affiliate.id ?? "", "&the=nhan-tien"));
  await screen.findByText("Tài khoản này đang dùng ở hồ sơ khác");
  expect(screen.getByRole("link", { name: "QUYNH002" })).toBeTruthy();
});
