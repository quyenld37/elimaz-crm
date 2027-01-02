// Đơn giả theo quy ước PQ-6: thân thiếu SĐT thì máy chủ tự lấy số; khách lạ vẫn phải có số.
import { describe, expect, it } from "vitest";
import { PEOPLE_ROWS, donGia } from "./fakeDon.ts";

const url = new URL("http://gia/api/v1/orders");
const post = (body: Record<string, unknown>) => donGia("POST", url, body);
const phoneOf = (r: ReturnType<typeof post>) =>
  r === undefined ? "" : String((r.body as { shipAddress?: { phone?: string } }).shipAddress?.phone);
const base = { items: [], shippingFee: 0 };

describe("createOrder giả", () => {
  it("khách cũ không gửi phone: lấy số của khách", () => {
    const p = PEOPLE_ROWS[0];
    expect(phoneOf(post({ ...base, customerId: p?.id, shipAddress: { name: "A", line: "1" } }))).toBe(p?.phone);
  });
  it("đơn copy không gửi phone: lấy số của đơn gốc", () => {
    const p = PEOPLE_ROWS[0];
    const first = post({ ...base, customerId: p?.id, shipAddress: { name: "A", line: "1", phone: "0900007777" } });
    const id = (first?.body as { id: string }).id;
    const copy = post({ ...base, customerId: p?.id, copiedFromOrderId: id, shipAddress: { name: "A", line: "1" } });
    expect(phoneOf(copy)).toBe("0900007777");
  });
  it("khách lạ thiếu SĐT, hay gửi số có dấu *: từ chối", () => {
    expect(post({ ...base, customer: { fullName: "Mới" }, shipAddress: { name: "Mới", line: "1" } })?.status).toBe(422);
    const masked = { name: "A", line: "1", phone: "******1234" };
    expect(post({ ...base, customerId: PEOPLE_ROWS[0]?.id, shipAddress: masked })?.status).toBe(422);
  });
  it("phoneFromOrderId: lấy số người nhận của đúng đơn đó, đơn của khách khác thì từ chối", () => {
    const [p, other] = PEOPLE_ROWS;
    const first = post({
      ...base,
      customerId: p?.id,
      shipAddress: { name: "Người Nhận", line: "1", phone: "0900008888" },
    });
    const from = (first?.body as { id: string }).id;
    const ship = { name: "Người Nhận", line: "1" };
    expect(phoneOf(post({ ...base, customerId: p?.id, phoneFromOrderId: from, shipAddress: ship }))).toBe("0900008888");
    expect(post({ ...base, customerId: other?.id, phoneFromOrderId: from, shipAddress: ship })?.status).toBe(422);
  });
});

describe("đơn nghi trùng giả", () => {
  it("nhãn ở chi tiết khớp danh sách, có ở mọi đơn của nhóm trùng", () => {
    const get = (path: string) =>
      donGia("GET", new URL(`http://gia/api/v1${path}`), {})?.body as Record<string, unknown>;
    const items = get("/orders?duplicateSuspect=true").items as { id: string }[];
    expect(items.length).toBeGreaterThan(1);
    for (const { id } of items) expect(get(`/orders/${id}`).duplicateSuspect).toBe(true);
  });
});
