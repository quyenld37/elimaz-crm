// "Tạo đơn cho khách": dòng đang mở gửi tên, địa chỉ sang form qua bộ nhớ, không qua đường link hay lịch sử trình duyệt.
import { describe, expect, it } from "vitest";
import { newOrderLink, rememberSeed, seedFor, seedOfCustomer } from "./newOrder";

const row = {
  id: "c1",
  fullName: "Lan",
  phones: ["******6789"],
  defaultAddress: {
    address: { name: "Lan B", phone: "******1111", line: "12 Lê Lợi", provinceCode: "01", wardCode: "001" },
  },
};

describe("dữ liệu điền sẵn của đơn mới", () => {
  it("khách có địa chỉ: lấy địa chỉ mặc định; không có: tên và SĐT đầu", () => {
    expect(seedOfCustomer(row)).toEqual({ id: "c1", address: row.defaultAddress.address });
    expect(seedOfCustomer({ id: "c2", fullName: "Mai", phones: ["0900000001"] })).toEqual({
      id: "c2",
      address: { name: "Mai", phone: "0900 000 001", line: "", provinceCode: "", wardCode: "" },
    });
  });
  it("chỉ trả cho đúng khách; đường link và state không mang tên, địa chỉ, SĐT", () => {
    rememberSeed(seedOfCustomer(row));
    expect(seedFor("c1")?.line).toBe("12 Lê Lợi");
    expect(seedFor("c2")).toBeUndefined();
    const link = newOrderLink("c1", seedOfCustomer(row));
    expect(JSON.stringify([link.to, link.state])).not.toMatch(/Lan|Lê Lợi|1111/u);
  });
});
