import { describe, expect, it } from "vitest";
import { ERROR_MESSAGES } from "../app/errors";
import {
  INVOICE_PERM,
  NO_BUYER,
  POLL_FAST_MS,
  POLL_SLOW_MS,
  TEXT_PHONE_KEYWORD,
  actsOf,
  bulkActs,
  bulkSummary,
  buyerErrors,
  cleanBuyer,
  dayFilters,
  entityBadge,
  entityPollMs,
  eventText,
  keywordError,
  pollMs,
} from "./invoice";

const all = () => true;
const only =
  (...perms: string[]) =>
  (p: string) =>
    perms.includes(p);

describe("actsOf: nút của một hóa đơn theo trạng thái và quyền", () => {
  it("nháp: phát hành, cập nhật thông tin, xóa (bảng của plan việc 8)", () => {
    expect(actsOf("draft", all)).toEqual(["issue", "refresh", "remove"]);
  });
  it("cần xử lý: không phát hành được", () => {
    expect(actsOf("todo", all)).toEqual(["rebuild", "remove"]);
  });
  it("đang phát hành: chỉ còn Cập nhật thông tin", () => {
    expect(actsOf("issuing", all)).toEqual(["refresh"]);
  });
  it("đã phát hành: chỉ Cập nhật thông tin, không sửa không xóa", () => {
    expect(actsOf("issued", all)).toEqual(["refresh"]);
  });
  it("thiếu quyền thì mất nút tương ứng", () => {
    expect(actsOf("todo", only(INVOICE_PERM.create))).toEqual(["rebuild"]);
    expect(actsOf("draft", only(INVOICE_PERM.issue))).toEqual(["issue", "refresh"]);
    expect(actsOf("draft", only(INVOICE_PERM.remove))).toEqual(["remove"]);
    expect(actsOf("draft", only(INVOICE_PERM.read))).toEqual([]);
    expect(actsOf("issuing", only(INVOICE_PERM.create, INVOICE_PERM.remove))).toEqual([]);
  });
});

describe("bulkActs: menu Thao tác theo quyền", () => {
  it("đủ quyền thì đủ bốn việc", () => {
    expect(bulkActs(all)).toHaveLength(4);
  });
  it("chỉ quyền xem: không có việc nào", () => {
    expect(bulkActs(only(INVOICE_PERM.read))).toEqual([]);
  });
  it("quyền xóa nháp: chỉ Xóa", () => {
    expect(bulkActs(only(INVOICE_PERM.remove))).toEqual(["remove"]);
  });
});

describe("bulkSummary: câu báo sau lệnh nhiều dòng", () => {
  it("xong hết: báo thành công, không kèm lý do", () => {
    const s = bulkSummary("issue", { done: 3, skipped: [] });
    expect(s.tone).toBe("success");
    expect(s.title).toContain("3");
    expect(s.description).toBeUndefined();
  });
  it("có dòng bị bỏ qua: cảnh báo, kể mã tham chiếu và câu của errors.ts", () => {
    const s = bulkSummary("issue", { done: 1, skipped: [{ ref: "DH1012", code: "invoice_blocked" }] });
    expect(s.tone).toBe("warning");
    expect(s.description).toContain("DH1012");
    expect(s.description).toContain(ERROR_MESSAGES.invoice_blocked);
  });
  it("Tạo lại gặp đơn không còn Thành công: nói rõ mấy hóa đơn bị xóa (deleted nằm trong done)", () => {
    const all = bulkSummary("rebuild", { done: 1, deleted: 1, skipped: [] });
    expect(all.tone).toBe("success");
    expect(all.title).toBe("Đã xóa 1 hóa đơn");
    expect(all.description).toContain("không còn ở trạng thái Thành công");
    const mixed = bulkSummary("rebuild", { done: 3, deleted: 1, skipped: [] });
    expect(mixed.title).toBe("Đã tạo lại 2, xóa 1 hóa đơn");
  });
  it("Tạo lại đơn không còn Thành công mà thiếu quyền xóa: bỏ qua kèm câu của errors.ts", () => {
    const s = bulkSummary("rebuild", { done: 0, skipped: [{ ref: "DH1013", code: "invoice_order_not_delivered" }] });
    expect(s.tone).toBe("error");
    expect(s.description).toContain(ERROR_MESSAGES.invoice_order_not_delivered);
  });
  it("Xóa riêng hóa đơn điều chỉnh: bỏ qua với invoice_not_draft", () => {
    const s = bulkSummary("remove", { done: 2, skipped: [{ ref: "DH1006-DC1", code: "invoice_not_draft" }] });
    expect(s.tone).toBe("warning");
    expect(s.description).toContain(ERROR_MESSAGES.invoice_not_draft);
  });
  it("không dòng nào làm được: báo lỗi", () => {
    const s = bulkSummary("remove", { done: 0, skipped: [{ ref: "DH1005", code: "invoice_issued_locked" }] });
    expect(s.tone).toBe("error");
    expect(s.description).toContain(ERROR_MESSAGES.invoice_issued_locked);
  });
});

describe("pollMs: nhịp tự đọc lại danh sách", () => {
  const base = { now: 1000, fastUntil: 0, watchUntil: 0 };
  it("không còn dòng Đang phát hành thì dừng", () => {
    expect(pollMs({ ...base, issuing: false })).toBe(false);
  });
  it("còn dòng Đang phát hành: nhanh trong lúc vừa bấm, sau đó chậm", () => {
    expect(pollMs({ ...base, issuing: true, fastUntil: 2000 })).toBe(POLL_FAST_MS);
    expect(pollMs({ ...base, issuing: true, fastUntil: 500 })).toBe(POLL_SLOW_MS);
  });
  it("vừa bấm Phát hành, Cập nhật: đọc lại nhanh dù trang chưa có dòng Đang phát hành", () => {
    expect(pollMs({ ...base, issuing: false, watchUntil: 2000 })).toBe(POLL_FAST_MS);
    expect(pollMs({ ...base, issuing: false, watchUntil: 1000 })).toBe(false);
  });
});

describe("entityPollMs: nhịp hỏi lại pháp nhân", () => {
  it("chưa có pháp nhân: không hỏi", () => {
    expect(entityPollMs(null, undefined, 0)).toBe(false);
    expect(entityPollMs(undefined, undefined, 0)).toBe(false);
  });
  it("đang kiểm kết nối: hỏi lại", () => {
    expect(entityPollMs({ status: "checking" }, undefined, 0)).toBe(2500);
  });
  it("vừa bấm Kiểm tra kết nối: hỏi tới khi lastCheckAt đổi hoặc hết giờ", () => {
    const wait = { from: "a", until: 100 };
    expect(entityPollMs({ status: "active", lastCheckAt: "a" }, wait, 50)).toBe(2500);
    expect(entityPollMs({ status: "active", lastCheckAt: "b" }, wait, 50)).toBe(false);
    expect(entityPollMs({ status: "active", lastCheckAt: "a" }, wait, 100)).toBe(false);
    expect(entityPollMs({ status: "active", lastCheckAt: "a" }, undefined, 50)).toBe(false);
  });
});

describe("entityBadge", () => {
  it("tắt thì luôn Không hoạt động", () => {
    expect(entityBadge({ active: false, status: "active" }).text).toBe("Không hoạt động");
  });
  it("hãng không nhận tài khoản: đỏ", () => {
    expect(entityBadge({ active: true, status: "auth_failed" })).toEqual({
      hue: "red",
      text: "Hãng không nhận tài khoản",
    });
  });
  it("đang chạy tốt: xanh", () => {
    expect(entityBadge({ active: true, status: "active" }).hue).toBe("green");
  });
});

describe("keywordError: từ khóa ở mẫu người mua", () => {
  it("từ khóa lạ: báo sai", () => {
    expect(keywordError("ORDER_CODE", false)).toBe("Từ khóa không đúng");
  });
  it("CUSTOMER_MOBILE chỉ dùng ở ô Số điện thoại", () => {
    expect(keywordError("CUSTOMER_MOBILE", true)).toBeUndefined();
    expect(keywordError("Khách CUSTOMER_MOBILE", false)).toBe(TEXT_PHONE_KEYWORD);
  });
  it("chữ thường và từ khóa đúng: không lỗi", () => {
    expect(keywordError("Bán cho người tiêu dùng", false)).toBeUndefined();
    expect(keywordError("CUSTOMER_NAME ORDER_ID", false)).toBeUndefined();
  });
});

describe("dayFilters: ba ô lọc ngày", () => {
  it("Tất cả thì không gửi tham số", () => {
    expect(dayFilters({ sold: "all", created: "all", issued: "all" }, 0)).toEqual({});
  });
  it("mỗi ô ra tham số của riêng nó", () => {
    const f = dayFilters({ sold: "today", created: "30d", issued: "yesterday" }, Date.UTC(2026, 11, 30, 17));
    expect(f.soldFrom).toBeDefined();
    expect(f.createdFrom).toBeDefined();
    expect(f.issuedFrom).toBeDefined();
    expect(f.issuedTo).toBe(f.soldFrom);
    expect((f.createdFrom ?? "") < (f.soldFrom ?? "")).toBe(true);
  });
});

describe("buyerErrors: hộp Xuất hóa đơn của đơn", () => {
  const company = { ...NO_BUYER, wantsInvoice: true, name: "Công ty A", address: "Hà Nội", taxCode: "0312345678" };
  it("khách không lấy hóa đơn: không xét ô nào", () => {
    expect(buyerErrors(NO_BUYER)).toEqual({});
  });
  it("công ty phải có mã số thuế 10 hoặc 13 số", () => {
    expect(buyerErrors({ ...company, taxCode: "" }).taxCode).toBe("Nhập mã số thuế");
    expect(buyerErrors({ ...company, taxCode: "123" }).taxCode).toBe("Mã số thuế gồm 10 hoặc 13 chữ số");
    expect(buyerErrors(company).taxCode).toBeUndefined();
  });
  it("cá nhân được để trống mã số thuế", () => {
    expect(buyerErrors({ ...company, kind: "person", taxCode: "" }).taxCode).toBeUndefined();
  });
  it("SĐT còn dấu * (người xem không có quyền xem số): báo câu phone_masked, không gửi", () => {
    expect(buyerErrors({ ...company, phone: "******2233" }).phone).toBe(ERROR_MESSAGES.phone_masked);
    expect(buyerErrors({ ...company, phone: "0987112233" }).phone).toBeUndefined();
  });
  it("cleanBuyer bỏ khoảng trắng đầu cuối", () => {
    expect(cleanBuyer({ ...company, name: "  Công ty A ", email: " a@b.vn " })).toMatchObject({
      name: "Công ty A",
      email: "a@b.vn",
    });
  });
});

describe("eventText: dòng thời gian", () => {
  it("có tên người làm thì kèm tên", () => {
    expect(eventText({ at: "2026-12-30T00:00:00Z", kind: "issue_requested", byName: "Chủ shop" })).toContain(
      "Chủ shop",
    );
  });
  it("loại lạ vẫn ra chữ, không vỡ", () => {
    expect(eventText({ at: "2026-12-30T00:00:00Z", kind: "moi_la" })).not.toBe("");
  });
});
