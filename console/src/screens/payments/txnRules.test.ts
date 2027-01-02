import { describe, expect, it } from "vitest";
import type { BankTxn } from "./txnApi";
import {
  amountError,
  confirmedByText,
  filterOf,
  periodOf,
  pullError,
  pullPeriod,
  queryOf,
  reasonText,
  refundLeftText,
  rowTone,
  tabOf,
} from "./txnRules";

const TODAY = "2026-12-30";
const sp = (s: string) => new URLSearchParams(s);
const txn = (patch: Partial<BankTxn> = {}): BankTxn => ({
  id: "t1",
  amount: 450_000,
  state: "matched",
  version: 1,
  ...patch,
});

describe("bộ lọc trên đường link", () => {
  it("tab: thiếu hay lạ thì Tất cả thanh toán", () => {
    expect(["", "nhom=cho", "nhom=da", "nhom=can-xu-ly", "nhom=la"].map((s) => tabOf(sp(s)))).toEqual([
      "all",
      "waiting",
      "paid",
      "review",
      "all",
    ]);
  });
  it("kỳ mặc định 30 ngày; có kỳ trên link thì theo link", () => {
    expect(periodOf(sp(""), TODAY)).toEqual({ preset: "30d", from: "2026-12-01", to: TODAY });
    expect(periodOf(sp("ky=today"), TODAY)).toMatchObject({ from: TODAY, to: TODAY });
  });
  it("tab, ngày, khoảng tiền, ID đơn đọc từ link; ô trống và số lạ thì không gửi", () => {
    expect(queryOf(sp("nhom=can-xu-ly&ky=today&tien_tu=100000&tien_den=500000&ma=DH26009001"), TODAY)).toEqual({
      tab: "review",
      from: TODAY,
      to: TODAY,
      amountFrom: 100_000,
      amountTo: 500_000,
      orderCode: "DH26009001",
    });
    expect(queryOf(sp("ky=today&tien_tu=abc&tien_den=-5&ma=%20"), TODAY)).toEqual({
      tab: "all",
      from: TODAY,
      to: TODAY,
    });
  });
  it("chữ tìm nội dung và số tài khoản là dữ liệu cá nhân: có gõ lên link cũng không đọc", () => {
    const q = queryOf(sp("ky=today&q=NGUYEN+THI+A&account=0123456789&tk=0123456789&don=x"), TODAY);
    expect(q).toEqual({ tab: "all", from: TODAY, to: TODAY });
  });
  it("đếm theo cùng bộ lọc, không theo tab", () => {
    expect(filterOf({ tab: "paid", from: TODAY, to: TODAY, q: "a" })).toEqual({ from: TODAY, to: TODAY, q: "a" });
  });
  it("khoảng tiền ngược thì báo", () => {
    expect(amountError("500.000", "100.000")).toBe("Số tiền từ phải nhỏ hơn hoặc bằng số tiền đến");
    expect(amountError("100.000", "100.000")).toBeNull();
    expect(amountError("", "100.000")).toBeNull();
    expect(amountError("abc", "")).toBe("Số tiền chỉ gồm chữ số");
  });
});

describe("dòng giao dịch", () => {
  it("người xác nhận: Hệ thống khi máy tự khớp, tên khi nhân viên ghi, chưa ai thì trống", () => {
    expect(confirmedByText(txn())).toBe("Hệ thống");
    expect(confirmedByText(txn({ confirmedBy: "Quyên" }))).toBe("Quyên");
    expect(confirmedByText(txn({ state: "resolved", confirmedBy: "Quyên" }))).toBe("Quyên");
    expect(confirmedByText(txn({ state: "waiting" }))).toBeNull();
    expect(confirmedByText(txn({ state: "review" }))).toBeNull();
  });
  it("màu theo tình trạng", () => {
    expect((["waiting", "matched", "review", "resolved"] as const).map((state) => rowTone(txn({ state })))).toEqual([
      { hue: "amber", text: "Chờ khách chuyển" },
      null,
      { hue: "red", text: "Cần xử lý" },
      { hue: "gray", text: "Đã xử lý" },
    ]);
  });
  it("dòng chuyển thiếu tự đóng khi đơn đủ tiền: người xác nhận là Hệ thống, nhãn nói rõ vì sao đóng", () => {
    const closed = txn({ state: "resolved", reviewReason: "underpaid", resolution: "paid_later" });
    expect(confirmedByText(closed)).toBe("Hệ thống");
    expect(rowTone(closed)).toEqual({ hue: "gray", text: "Khách đã chuyển đủ sau đó" });
  });
  it("dòng chuyển thừa tự đóng: nhãn phân biệt đã hoàn phần thừa với không phải hoàn", () => {
    const closed = (resolution: "excess_refunded" | "excess_not_due") =>
      rowTone(txn({ state: "resolved", reviewReason: "overpaid", resolution }))?.text;
    expect(closed("excess_refunded")).toBe("Đã hoàn phần thừa");
    expect(closed("excess_not_due")).toBe("Không phải hoàn phần thừa");
  });
  it("dòng đơn đã hủy, đã gửi hãng, chuyển thiếu tự đóng: nhãn nói đã hoàn khách hay không phải hoàn", () => {
    for (const reviewReason of ["order_cancelled", "order_shipped", "underpaid"] as const) {
      const closed = (resolution: "refunded" | "excess_not_due") =>
        rowTone(txn({ state: "resolved", reviewReason, resolution }))?.text;
      expect(closed("refunded")).toBe("Đã hoàn tiền khách");
      expect(closed("excess_not_due")).toBe("Không phải hoàn");
    }
  });
  it("dòng chuyển thừa còn mở: hiện số còn phải hoàn, máy chủ không gửi thì không hiện", () => {
    expect(refundLeftText(txn({ state: "review", reviewReason: "overpaid", refundRemaining: 40_000 }))).toMatch(
      /^Còn phải hoàn 40\.000/u,
    );
    expect(refundLeftText(txn({ state: "review", reviewReason: "overpaid" }))).toBeNull();
  });
  it("dòng chuyển thiếu tự đóng khi đơn gửi hãng: Hệ thống, Phần còn lại thu hộ; nhân viên tự chuyển sang COD thì giữ nhãn cũ", () => {
    const shipped = txn({ state: "resolved", reviewReason: "underpaid", resolution: "to_cod" });
    expect(confirmedByText(shipped)).toBe("Hệ thống");
    expect(rowTone(shipped)).toEqual({ hue: "gray", text: "Phần còn lại thu hộ" });
    const byHand = txn({ state: "resolved", reviewReason: "underpaid", resolution: "to_cod", confirmedBy: "Lan" });
    expect(confirmedByText(byHand)).toBe("Lan");
    expect(rowTone(byHand)).toEqual({ hue: "gray", text: "Đã xử lý" });
  });
  it("năm câu của cột Vì sao", () => {
    expect(
      (["order_cancelled", "underpaid", "overpaid", "unmatched", "order_shipped"] as const).map((r) => reasonText(r)),
    ).toEqual(["Đơn đã hủy hoặc quá hạn", "Chuyển thiếu", "Chuyển thừa", "Không khớp đơn nào", "Đơn đã gửi hãng"]);
    expect(reasonText("underpaid", true)).toBe("Chuyển thiếu, đơn đã hủy");
  });
});

describe("Tải giao dịch", () => {
  it("tối đa 31 ngày, tính cả hai đầu", () => {
    expect(pullError({ from: "2026-11-30", to: TODAY }, TODAY)).toBeNull();
    expect(pullError({ from: "2026-11-29", to: TODAY }, TODAY)).toBe("Mỗi lần tải tối đa 31 ngày");
    expect(pullError({ from: TODAY, to: "2026-12-01" }, TODAY)).toBe("Ngày đầu phải trước hoặc bằng ngày cuối.");
  });
  it("mở hộp thì lấy kỳ đang lọc, dài quá thì lấy 31 ngày cuối", () => {
    expect(pullPeriod({ from: "2026-12-10", to: TODAY })).toEqual({ from: "2026-12-10", to: TODAY });
    expect(pullPeriod({ from: "2026-10-01", to: TODAY })).toEqual({ from: "2026-11-30", to: TODAY });
  });
});
