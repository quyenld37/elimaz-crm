// @vitest-environment jsdom
// Màn Góp ý (Task 724): bảng góp ý, bấm dòng mở khung phải; đổi trạng thái gửi version; 409 giữ chữ ghi chú đang gõ;
// ?khach= lọc theo khách; thiếu customer.feedback.manage thì không có nút đổi.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { Feedback } from "../../api";
import { grantsOf, installFake, K1, renderAt, type Fake } from "../khach/khachTestkit";

const F1 = "0195f3b2-0000-7000-8000-00000000f101";
const fb = (p: Partial<Feedback> = {}): Feedback => ({
  id: F1,
  topic: "delivery",
  mood: 2,
  body: "Giao chậm ba ngày, shipper không gọi trước. ".repeat(6),
  name: "Chị Lan",
  state: "new",
  createdAt: "2026-12-01T03:00:00Z",
  updatedAt: "2026-12-01T03:00:00Z",
  version: 4,
  ...p,
});

let fake: Fake;
beforeEach(() => {
  fake = installFake();
  fake.grants = grantsOf("customer.feedback.read", "customer.feedback.manage");
  fake.feedback = [fb()];
});
afterEach(() => {
  cleanup();
});

it("bấm góp ý → khung phải; Đã phản hồi khách gửi state kèm version", async () => {
  fake.replies = [{ status: 200, body: fb({ state: "answered", version: 5 }) }];
  renderAt("/khach/gop-y");
  fireEvent.click(await screen.findByRole("row", { name: /Giao hàng/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Đã phản hồi khách" }));
  await waitFor(() => {
    expect(fake.writes).toHaveLength(1);
  });
  expect(fake.writes[0]).toMatchObject({
    method: "PATCH",
    path: `/api/v1/feedback/${F1}`,
    body: { version: 4, state: "answered" },
  });
});

it("lưu ghi chú bị 409: báo đã tải lại, chữ đang gõ vẫn giữ", async () => {
  fake.replies = [{ status: 409, body: { error: "version_conflict", request_id: "t" } }];
  renderAt(`/khach/gop-y?mo=${F1}`);
  const box = await screen.findByLabelText("Ghi chú nội bộ");
  fireEvent.change(box, { target: { value: "đã gọi xin lỗi" } });
  fireEvent.click(screen.getByRole("button", { name: "Lưu ghi chú" }));
  expect(await screen.findByText(/vừa được người khác sửa/)).toBeTruthy();
  expect(screen.getByLabelText<HTMLTextAreaElement>("Ghi chú nội bộ").value).toBe("đã gọi xin lỗi");
});

it("?khach= gửi customerId; chỉ quyền đọc thì không có nút đổi trạng thái", async () => {
  fake.grants = grantsOf("customer.feedback.read");
  const calls: string[] = [];
  const orig = globalThis.fetch;
  globalThis.fetch = (r: RequestInfo | URL, i?: RequestInit) => {
    if (r instanceof Request) calls.push(r.url);
    return orig(r, i);
  };
  renderAt(`/khach/gop-y?khach=${K1}&mo=${F1}`);
  await screen.findByText("Nội dung");
  expect(calls.some((u) => u.includes(`customerId=${K1}`))).toBe(true);
  expect(screen.queryByRole("button", { name: "Đã phản hồi khách" })).toBeNull();
});
