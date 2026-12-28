// @vitest-environment jsdom
// Bỏ CTV khỏi đơn từ Sổ hoa hồng, và số Đang giữ ở hồ sơ (plan docs/plan/ctv.md việc 12), trên máy chủ giả của dev:gia.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ctvGia } from "../../../qa/fakeCtv";
import { donGia } from "../../../qa/fakeDon";
import { ME } from "../../../qa/fakeKyChi";
import type { AffiliateDetail, Commission, CommissionDetail } from "../../api";
import { emptyWrites } from "../../app/screenTestkit";
import { formatMoney } from "../../shared/khung";
import { openCtv } from "./ctvTestkit";

afterEach(cleanup);

const get = (path: string) => ctvGia("GET", new URL(`http://gia/api/v1${path}`), {}, "x", "http://gia/ctv")?.body;
const rows = () => (get("/affiliate-commissions?limit=1000") as { items: Commission[] }).items;
const pick = (ok: (c: Commission) => boolean) => {
  const c = rows().find(ok);
  if (c === undefined) throw new Error("không có dòng hoa hồng hợp");
  return c;
};
const open = (path: string, perms: readonly string[], thu = "") =>
  openCtv(
    path,
    emptyWrites(),
    perms,
    { userId: ME, isOwner: true },
    (method, url, body, key) =>
      ctvGia(method, url, body, key, `http://gia/ctv?thu=${thu}`) ?? donGia(method, url, body),
  );
const READ = ["affiliate.read", "order.read"];
const MANAGE = [...READ, "affiliate.attribution.manage"];

const drawer = () => screen.findByRole("dialog", { name: "Vì sao ra số này" });
const live = (c: Commission) => c.status === "pending" && c.reviewStatus === "ok" && (c.amount ?? 0) > 0;

const REASON = "Khách tự tìm tới shop";
/** Bấm Bỏ CTV khỏi đơn trong ngăn kéo; trả hộp, ô lý do và nút xác nhận. */
const openDrop = async () => {
  fireEvent.click(await within(await drawer()).findByRole("button", { name: "Bỏ CTV khỏi đơn" }));
  const box = within(await screen.findByRole("dialog", { name: "Bỏ CTV khỏi đơn" }));
  const note = box.getByLabelText<HTMLTextAreaElement>(/Lý do/u);
  return {
    box,
    note,
    write: () => fireEvent.change(note, { target: { value: REASON } }),
    press: () => fireEvent.click(box.getByRole("button", { name: "Bỏ CTV" })),
  };
};
/** Lần ghi đầu gặp 409, từ đó đọc ra bản do người khác vừa sửa. Trả các version đã gửi. */
const openChanged = (c: Commission, attribution: CommissionDetail["attribution"]) => {
  const newer = { ...(get(`/affiliate-commissions/${c.id}`) as CommissionDetail), attribution };
  const sent: unknown[] = [];
  openCtv(`/ctv/so?hh=${c.id}`, emptyWrites(), MANAGE, { userId: ME, isOwner: true }, (method, url, body, key) => {
    if (method === "PUT") {
      sent.push(body.version);
      return sent.length === 1
        ? { status: 409, body: { error: "version_conflict", request_id: "x" } }
        : { status: 200, body: attribution };
    }
    if (sent.length > 0 && url.pathname.endsWith(`/affiliate-commissions/${c.id}`)) return { status: 200, body: newer };
    return ctvGia(method, url, body, key, "http://gia/ctv") ?? donGia(method, url, body);
  });
  return sent;
};
const attributionOf = (c: Commission) => (get(`/affiliate-commissions/${c.id}`) as CommissionDetail).attribution;

it("bỏ CTV khỏi đơn: bắt lý do, hoa hồng của đơn về 0đ", async () => {
  const c = pick(live);
  open(`/ctv/so?hh=${c.id}`, MANAGE);
  const d = await openDrop();
  d.press();
  expect(await d.box.findByText("Ghi lý do từ 10 đến 500 chữ")).toBeTruthy();
  d.write();
  d.press();
  await waitFor(() => {
    expect(rows().filter((x) => x.orderId === c.orderId && x.status !== "cancelled")).toEqual([]);
  });
});

it("người khác vừa sửa: tải bản mới, giữ chữ đang gõ, bấm lại thì gửi bản mới", async () => {
  const c = pick(live);
  const a = attributionOf(c);
  const sent = openChanged(c, { ...a, version: a.version + 1 });
  const d = await openDrop();
  d.write();
  d.press();
  await d.box.findByRole("alert");
  expect(d.note.value).toBe(REASON);
  d.press();
  await waitFor(() => {
    expect(sent).toEqual([a.version, a.version + 1]);
  });
});

it("người khác đã bỏ trước: báo rõ, bấm lại không ghi đè người đã bỏ", async () => {
  const c = pick(live);
  const a = attributionOf(c);
  const sent = openChanged(c, { ...a, version: a.version + 1, reviewStatus: "rejected" });
  const d = await openDrop();
  d.write();
  d.press();
  await d.box.findByText("Người khác đã bỏ CTV khỏi đơn này.");
  d.press();
  expect(sent).toEqual([a.version]);
});

it("đơn đã giao mà thiếu quyền: báo nhờ Chủ shop", async () => {
  open(`/ctv/so?hh=${pick(live).id}`, MANAGE, "khoa-don");
  const d = await openDrop();
  d.write();
  d.press();
  expect(await d.box.findByText(/Nhờ Chủ shop bỏ/u)).toBeTruthy();
});

it("thiếu quyền sửa ghi nhận thì không có nút", async () => {
  const c = pick(live);
  open(`/ctv/so?hh=${c.id}`, READ);
  const box = await drawer();
  await within(box).findByText(c.orderCode);
  expect(within(box).queryByRole("button", { name: "Bỏ CTV khỏi đơn" })).toBeNull();
});

it("hồ sơ tách Đang giữ khỏi Dự kiến và Chờ duyệt", async () => {
  const id = pick((c) => c.reviewStatus === "held" && c.status !== "cancelled").affiliateId;
  const d = get(`/affiliates/${id}`) as AffiliateDetail;
  const held = d.held.estimated + d.held.pending;
  expect(held).toBeGreaterThan(0);
  open(`/ctv?ctv=${id}`, READ);
  const value = async (label: string) => (await screen.findByText(label, { selector: "dt" })).nextSibling?.textContent;
  expect(await value("Đang giữ")).toBe(formatMoney(held));
  expect(await value("Dự kiến")).toBe(formatMoney(d.balances.estimated - d.held.estimated));
  expect(await value("Chờ duyệt")).toBe(formatMoney(d.balances.pending - d.held.pending));
});
