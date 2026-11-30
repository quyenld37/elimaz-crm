// Quy tắc hiển thị của màn Việc nền (Task 615): nhóm loại việc, trạng thái, giờ Việt Nam, lúc hỏng.
import { describe, expect, it } from "vitest";
import { jobKind, jobStatus, jobWhen, whenText } from "./jobsRules";

describe("jobKind", () => {
  it("nhóm theo tiền tố, phần sau là mã", () => {
    expect(jobKind("event.cash_refunds")).toEqual({ group: "Xử lý sự kiện", code: "cash_refunds" });
    expect(jobKind("command.fb.subscribe_page")).toEqual({ group: "Lệnh gửi ra ngoài", code: "fb.subscribe_page" });
    expect(jobKind("task.platform.cleanup")).toEqual({ group: "Việc định kỳ", code: "platform.cleanup" });
  });
  it("loại lạ giữ nguyên mã", () => {
    expect(jobKind("fulfillment.track_alert")).toEqual({ group: "Việc nền", code: "fulfillment.track_alert" });
    expect(jobKind("event.")).toEqual({ group: "Việc nền", code: "event." });
  });
});

describe("jobStatus", () => {
  it("ba trạng thái cần người xem có câu và tông riêng", () => {
    expect(jobStatus("dead")).toEqual({ text: "Hỏng", tone: "danger" });
    expect(jobStatus("in_doubt")).toEqual({ text: "Không chắc đã gửi", tone: "current" });
    expect(jobStatus("expired")).toEqual({ text: "Đã bỏ", tone: "off" });
  });
  it("trạng thái lạ hiện nguyên", () => {
    expect(jobStatus("pending")).toEqual({ text: "pending", tone: "off" });
  });
});

describe("whenText", () => {
  it("giờ Việt Nam, giờ:phút ngày/tháng/năm", () => {
    expect(whenText("2026-11-29T17:04:05Z")).toBe("00:04 30/11/2026");
  });
  it("chuỗi không phải thời gian → —", () => {
    expect(whenText("x")).toBe("—");
  });
});

describe("jobWhen", () => {
  it("có finishedAt thì lấy lúc kết thúc, không thì lúc tạo", () => {
    expect(jobWhen({ createdAt: "2026-11-01T00:00:00Z", finishedAt: "2026-11-02T00:00:00Z" })).toBe(
      "2026-11-02T00:00:00Z",
    );
    expect(jobWhen({ createdAt: "2026-11-01T00:00:00Z" })).toBe("2026-11-01T00:00:00Z");
  });
});
