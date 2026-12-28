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

it("bỏ CTV khỏi đơn: bắt lý do, hoa hồng của đơn về 0đ", async () => {
  const c = pick(live);
  open(`/ctv/so?hh=${c.id}`, MANAGE);
  fireEvent.click(await within(await drawer()).findByRole("button", { name: "Bỏ CTV khỏi đơn" }));
  const box = await screen.findByRole("dialog", { name: "Bỏ CTV khỏi đơn" });
  fireEvent.click(within(box).getByRole("button", { name: "Bỏ CTV" }));
  expect(await within(box).findByText("Ghi lý do từ 10 đến 500 chữ")).toBeTruthy();
  fireEvent.change(within(box).getByLabelText(/Lý do/u), { target: { value: "Khách tự tìm tới shop" } });
  fireEvent.click(within(box).getByRole("button", { name: "Bỏ CTV" }));
  await waitFor(() => {
    expect(rows().filter((x) => x.orderId === c.orderId && x.status !== "cancelled")).toEqual([]);
  });
});

it("người khác vừa sửa: tải bản mới, giữ chữ đang gõ, bấm lại thì gửi bản mới", async () => {
  const c = pick(live);
  const detail = get(`/affiliate-commissions/${c.id}`) as CommissionDetail;
  const newer = { ...detail, attribution: { ...detail.attribution, version: detail.attribution.version + 1 } };
  const sent: unknown[] = [];
  openCtv(`/ctv/so?hh=${c.id}`, emptyWrites(), MANAGE, { userId: ME, isOwner: true }, (method, url, body, key) => {
    if (method === "PUT") {
      sent.push(body.version);
      if (sent.length === 1) return { status: 409, body: { error: "version_conflict", request_id: "x" } };
      return { status: 200, body: newer.attribution };
    }
    if (sent.length > 0 && url.pathname.endsWith(`/affiliate-commissions/${c.id}`)) return { status: 200, body: newer };
    return ctvGia(method, url, body, key, "http://gia/ctv") ?? donGia(method, url, body);
  });
  fireEvent.click(await within(await drawer()).findByRole("button", { name: "Bỏ CTV khỏi đơn" }));
  const box = await screen.findByRole("dialog", { name: "Bỏ CTV khỏi đơn" });
  const note = within(box).getByLabelText<HTMLTextAreaElement>(/Lý do/u);
  fireEvent.change(note, { target: { value: "Khách tự tìm tới shop" } });
  const press = () => {
    fireEvent.click(within(box).getByRole("button", { name: "Bỏ CTV" }));
  };
  press();
  await within(box).findByRole("alert");
  expect(note.value).toBe("Khách tự tìm tới shop");
  press();
  await waitFor(() => {
    expect(sent).toEqual([detail.attribution.version, detail.attribution.version + 1]);
  });
});

it("người khác đã bỏ trước: báo rõ, bấm lại không ghi đè người đã bỏ", async () => {
  const c = pick(live);
  const detail = get(`/affiliate-commissions/${c.id}`) as CommissionDetail;
  const gone = { ...detail, attribution: { ...detail.attribution, reviewStatus: "rejected" } };
  let sent = 0;
  openCtv(`/ctv/so?hh=${c.id}`, emptyWrites(), MANAGE, { userId: ME, isOwner: true }, (method, url, body, key) => {
    if (method === "PUT") {
      sent += 1;
      return { status: 409, body: { error: "version_conflict", request_id: "x" } };
    }
    if (sent > 0 && url.pathname.endsWith(`/affiliate-commissions/${c.id}`)) return { status: 200, body: gone };
    return ctvGia(method, url, body, key, "http://gia/ctv") ?? donGia(method, url, body);
  });
  fireEvent.click(await within(await drawer()).findByRole("button", { name: "Bỏ CTV khỏi đơn" }));
  const box = await screen.findByRole("dialog", { name: "Bỏ CTV khỏi đơn" });
  fireEvent.change(within(box).getByLabelText(/Lý do/u), { target: { value: "Khách tự tìm tới shop" } });
  fireEvent.click(within(box).getByRole("button", { name: "Bỏ CTV" }));
  await within(box).findByText("Người khác đã bỏ CTV khỏi đơn này.");
  fireEvent.click(within(box).getByRole("button", { name: "Bỏ CTV" }));
  expect(sent).toBe(1);
});

it("đơn đã giao mà thiếu quyền: báo nhờ Chủ shop", async () => {
  const c = pick(live);
  open(`/ctv/so?hh=${c.id}`, MANAGE, "khoa-don");
  fireEvent.click(await within(await drawer()).findByRole("button", { name: "Bỏ CTV khỏi đơn" }));
  const box = await screen.findByRole("dialog", { name: "Bỏ CTV khỏi đơn" });
  fireEvent.change(within(box).getByLabelText(/Lý do/u), { target: { value: "Khách tự tìm tới shop" } });
  fireEvent.click(within(box).getByRole("button", { name: "Bỏ CTV" }));
  expect(await within(box).findByText(/Nhờ Chủ shop bỏ/u)).toBeTruthy();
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
