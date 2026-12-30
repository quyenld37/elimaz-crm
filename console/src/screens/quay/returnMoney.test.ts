// Tiền trả hàng tại quầy: trả một phần, trả hết, có phí, trả quá số đã mua; chênh lệch khi đổi hàng.
import { describe, expect, it } from "vitest";
import { applyCredit, lineRefund, parseReturnQty, returnMoney, returnableQty } from "./returnMoney";

const line = (qty: number, netTotal: number, returnedQty = 0, refunded = 0) => ({
  qty,
  netTotal,
  returnedQty,
  refunded,
});

describe("lineRefund", () => {
  it("chia theo số lượng, làm tròn xuống; cái cuối nhận phần còn lại", () => {
    const l = line(3, 1_000_000);
    expect(lineRefund(l, 1)).toBe(333_333);
    expect(lineRefund(l, 2)).toBe(666_666);
    expect(lineRefund(l, 3)).toBe(1_000_000);
    expect(lineRefund(line(3, 1_000_000, 2, 666_666), 1)).toBe(333_334);
  });
  it("trả quá số còn lại, số 0, số lẻ thì 0", () => {
    expect(lineRefund(line(2, 500_000, 1, 250_000), 2)).toBe(0);
    expect(lineRefund(line(2, 500_000), 0)).toBe(0);
    expect(lineRefund(line(2, 500_000), 1.5)).toBe(0);
  });
});

describe("parseReturnQty", () => {
  it("trống là 0; chữ, số âm, số lẻ là sai", () => {
    expect(parseReturnQty("")).toBe(0);
    expect(parseReturnQty(" 2 ")).toBe(2);
    expect(parseReturnQty("-1")).toBeNull();
    expect(parseReturnQty("1,5")).toBeNull();
    expect(parseReturnQty("hai")).toBeNull();
  });
});

describe("returnMoney", () => {
  const sold = [line(2, 818_000), line(1, 350_000, 1, 350_000)];
  it("trả một phần có phí: tiền trả khách là tiền trả lại trừ phí", () => {
    expect(returnMoney(sold, ["1", ""], 20_000)).toEqual({
      lines: [
        { qty: 1, refund: 409_000 },
        { qty: 0, refund: 0 },
      ],
      qty: 1,
      goods: 409_000,
      fee: 20_000,
      refund: 389_000,
    });
  });
  it("trả hết phần còn lại, không phí", () => {
    expect(returnMoney(sold, ["2", "0"], 0)).toMatchObject({ qty: 2, goods: 818_000, fee: 0, refund: 818_000 });
  });
  it("trả quá số đã mua thì chặn ở dòng đó, kể cả dòng đã trả hết", () => {
    expect(returnMoney(sold, ["3", ""], 0).lines[0]).toEqual({ qty: 0, refund: 0, error: "exceeds" });
    expect(returnMoney(sold, ["", "1"], 0)).toMatchObject({ error: "lines", lines: [{}, { error: "exceeds" }] });
  });
  it("chưa chọn món, phí sai, phí lớn hơn tiền trả lại", () => {
    expect(returnMoney(sold, ["", ""], 0).error).toBe("none");
    expect(returnMoney(sold, ["x", ""], 0).error).toBe("lines");
    expect(returnMoney(sold, ["1", ""], null).error).toBe("fee");
    expect(returnMoney(sold, ["1", ""], 500_000)).toMatchObject({ error: "fee_exceeds", refund: 409_000 });
  });
});

it("returnableQty: 0 là hóa đơn đã trả hết", () => {
  expect(returnableQty([line(2, 1, 1), line(1, 1)])).toBe(2);
  expect(returnableQty([line(2, 1, 2), line(1, 1, 1)])).toBe(0);
});

describe("applyCredit, đổi hàng", () => {
  it("món mới đắt hơn: khách trả thêm phần chênh", () => {
    expect(applyCredit(500_000, 389_000)).toEqual({ used: 389_000, due: 111_000, back: 0 });
  });
  it("món mới rẻ hơn: trả lại khách phần thừa", () => {
    expect(applyCredit(300_000, 389_000)).toEqual({ used: 300_000, due: 0, back: 89_000 });
  });
  it("bằng nhau, và chưa có món", () => {
    expect(applyCredit(389_000, 389_000)).toEqual({ used: 389_000, due: 0, back: 0 });
    expect(applyCredit(0, 389_000)).toEqual({ used: 0, due: 0, back: 389_000 });
  });
});
