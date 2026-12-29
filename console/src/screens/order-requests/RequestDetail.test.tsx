// @vitest-environment jsdom
// Chỗ nguy hiểm nhất: gửi nhầm ghi chú nội bộ cho khách. Gõ cả hai ô rồi bấm từng nút, xem đúng thân nào đi.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import type { OrderRequest } from "../../api";
import { emptyWrites, meReply, renderScreens, reply, stubApi } from "../../app/screenTestkit";
import { RequestDetail } from "./RequestDetail";

afterEach(cleanup);
const R: OrderRequest = {
  id: "0195f3b2-0091-7000-8000-000000000001",
  ref: "YC0000001",
  orderId: "0195f3b2-0010-7000-8000-000000000001",
  orderCode: "DH1",
  kind: "cancel",
  status: "received",
  reasonCode: "CHANGED_MIND",
  conditionConfirmed: false,
  lines: [],
  messages: [],
  files: [],
  history: [],
  createdAt: "2026-12-28T02:00:00Z",
  updatedAt: "2026-12-28T02:00:00Z",
  version: 4,
};

function open(over: Partial<OrderRequest> = {}, orderLabel = "new", perm = "order.requests.manage") {
  const fake = stubApi(
    emptyWrites(),
    (_, p) =>
      p === "/api/v1/me"
        ? meReply([{ permission: perm, scope: { type: "all", id: "" } }])
        : p.startsWith("/api/v1/orders/")
          ? reply({ id: R.orderId, label: orderLabel })
          : reply({ ...R, ...over }),
    () => reply({ ...R, ...over }),
  );
  renderScreens([], "/x", [
    { path: "/x", element: <RequestDetail id={R.id} onClose={() => undefined} onOpenOrder={undefined} /> },
  ]);
  return fake;
}

const box = (name: string) => screen.findByRole<HTMLTextAreaElement>("textbox", { name });
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });

it.each([
  ["Gửi cho khách", { body: "Shop đã nhận yêu cầu", visibleToCustomer: true }, "Trả lời khách", "Ghi chú nội bộ"],
  ["Lưu ghi chú", { body: "Khách này hay đổi ý", visibleToCustomer: false }, "Ghi chú nội bộ", "Trả lời khách"],
])("%s chỉ gửi ô của nó, ô kia còn nguyên", async (name, body, mine, other) => {
  const fake = open();
  fireEvent.change(await box("Trả lời khách"), { target: { value: "Shop đã nhận yêu cầu" } });
  fireEvent.change(await box("Ghi chú nội bộ"), { target: { value: "Khách này hay đổi ý" } });
  const kept = (await box(other)).value;
  fireEvent.click(button(name));
  await waitFor(() => {
    expect(fake.writes.map((w) => w.body)).toEqual([body]);
  });
  await waitFor(async () => {
    expect((await box(mine)).value).toBe("");
  });
  expect((await box(other)).value).toBe(kept);
});

it("yêu cầu đã đóng: ô trả lời khách tắt, ghi chú nội bộ còn dùng được, không có nút đổi trạng thái", async () => {
  open({ status: "resolved" });
  expect((await box("Trả lời khách")).disabled).toBe(true);
  expect((await box("Ghi chú nội bộ")).disabled).toBe(false);
  expect(screen.queryByRole("button", { name: "Từ chối" })).toBeNull();
});

it("thiếu quyền xử lý: chỉ xem", async () => {
  open({}, "new", "order.requests.read");
  await screen.findByText("Bạn chỉ được xem yêu cầu này.");
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByRole("button", { name: "Nhận xử lý" })).toBeNull();
});

it("người khác vừa đổi: báo, giữ chữ đang gõ", async () => {
  const fake = open({ kind: "return" });
  fake.replies.push({ status: 409, body: { error: "version_conflict", request_id: "t" } });
  fireEvent.click(await screen.findByRole("button", { name: "Từ chối" }));
  const reason = await box("Lý do từ chối");
  fireEvent.change(reason, { target: { value: "Quá hạn đổi trả" } });
  fireEvent.click(button("Xác nhận: Từ chối"));
  await screen.findByRole("alert");
  expect((await box("Lý do từ chối")).value).toBe("Quá hạn đổi trả");
});

it("Hoàn tất yêu cầu Hủy khi đơn chưa hủy thì hỏi lại rồi mới gửi", async () => {
  const fake = open();
  fireEvent.click(await screen.findByRole("button", { name: "Hoàn tất" }));
  fireEvent.click(button("Xác nhận: Hoàn tất"));
  await screen.findByText("Đơn DH1 vẫn chưa hủy. Vẫn hoàn tất?");
  expect(fake.writes).toEqual([]);
  fireEvent.click(button("Vẫn hoàn tất"));
  await waitFor(() => {
    expect(fake.writes[0]?.body).toEqual({ status: "resolved", version: 4 });
  });
});

it.each([
  ["question", false],
  ["cancel", false],
  ["exchange", true],
  ["return", true],
] as const)("Hoàn tất yêu cầu %s: ô mã vận đơn gửi trả khách = %s", async (kind, has) => {
  open({ kind });
  fireEvent.click(await screen.findByRole("button", { name: "Hoàn tất" }));
  await screen.findByRole("button", { name: "Xác nhận: Hoàn tất" });
  expect(screen.queryByLabelText(/Mã vận đơn gửi trả khách/u) !== null).toBe(has);
});

it("đơn đã hủy thì Hoàn tất gửi luôn", async () => {
  const fake = open({}, "cancelled");
  fireEvent.click(await screen.findByRole("button", { name: "Hoàn tất" }));
  fireEvent.click(button("Xác nhận: Hoàn tất"));
  await waitFor(() => {
    expect(fake.writes).toHaveLength(1);
  });
});
