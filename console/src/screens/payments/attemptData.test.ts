// @vitest-environment jsdom
// Tạo link thanh toán và trang danh sách đơn: hai chỗ màn ghép câu trả lời của máy chủ.
import { afterEach, expect, it, vi } from "vitest";
import { ApiError } from "../../app/errors";
import { emptyWrites, reply, stubApi } from "../../app/screenTestkit";
import { createLink, readOrderPage } from "./attemptData";

afterEach(() => {
  vi.unstubAllGlobals();
});

const ATTEMPT = { id: "l1", status: "pending", origin: "order_link", version: 1 };
const LINK = "https://web.test/thanh-toan/abc";
const PATH = "/api/v1/orders/o1/payment-link";

it("tạo link: gộp linkUrl vào lượt", async () => {
  const fake = stubApi(
    emptyWrites(),
    () => reply({}, 500),
    () => reply({ attempt: ATTEMPT, linkUrl: LINK }),
  );
  expect(await createLink("k1", "o1")).toEqual({ ...ATTEMPT, linkUrl: LINK });
  expect(fake.writes).toMatchObject([{ method: "POST", path: PATH, key: "k1" }]);
});

it("gửi lại cùng khóa (409 already_processed): đọc lại link từ đơn", async () => {
  stubApi(
    emptyWrites(),
    (_f, path) =>
      path === "/api/v1/orders/o1"
        ? reply({ id: "o1", paymentAttempt: { ...ATTEMPT, linkUrl: LINK } })
        : reply({}, 404),
    () => reply({ error: "already_processed", request_id: "t" }, 409),
  );
  expect(await createLink("k1", "o1")).toEqual({ ...ATTEMPT, linkUrl: LINK });
});

it("lỗi khác thì trả nguyên lỗi", async () => {
  stubApi(
    emptyWrites(),
    () => reply({}, 500),
    () => reply({ error: "payment_link_disabled", request_id: "t" }, 409),
  );
  await expect(createLink("k1", "o1")).rejects.toMatchObject({ code: "payment_link_disabled" });
  await expect(createLink("k1", "o1")).rejects.toBeInstanceOf(ApiError);
});

it("trang danh sách mang giờ máy chủ của câu trả lời; không có thì lấy giờ máy này", async () => {
  const headers = { Date: "Wed, 30 Dec 2026 07:00:00 GMT" };
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(Response.json({ items: [] }, { headers }))),
  );
  expect((await readOrderPage({})).serverNow).toBe("2026-12-30T07:00:00.000Z");
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(reply({ items: [] }))),
  );
  const page = await readOrderPage({});
  expect(Date.parse(page.serverNow)).toBe(page.fetchedAt);
});
