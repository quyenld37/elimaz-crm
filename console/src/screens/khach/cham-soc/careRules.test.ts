import { expect, it } from "vitest";
import {
  afterSave,
  contactText,
  daysError,
  draftErrors,
  dueText,
  groupOf,
  moved,
  reachOf,
  reasonError,
  resultInput,
  sortTasks,
  vnDayEnd,
  type Draft,
} from "./careRules";
import type { CareKind } from "../../../api";

// 28/12/2026 10:00 giờ Việt Nam.
const NOW = Date.parse("2026-12-28T10:00:00+07:00");
const at = (s: string) => ({ dueAt: new Date(`${s}:00+07:00`).toISOString() });
const draft = (d: Partial<Draft>): Draft => ({
  contact: undefined,
  method: "call",
  reasonId: "",
  at: "",
  note: "",
  ...d,
});

it("chia nhóm theo ngày Việt Nam, quá 7 ngày thì chưa hiện", () => {
  expect(groupOf(at("2026-12-28T09:59"), NOW)).toBe("overdue");
  expect(groupOf(at("2026-12-28T23:59"), NOW)).toBe("today");
  expect(groupOf(at("2026-12-29T00:00"), NOW)).toBe("week");
  expect(groupOf(at("2027-01-04T23:59"), NOW)).toBe("week");
  expect(groupOf(at("2027-01-05T00:00"), NOW)).toBeUndefined();
});

it("trong nhóm: không hài lòng, đơn hoàn, rồi hạn gần nhất", () => {
  const t = (id: string, kind: CareKind, due: string) => ({ id, kind, ...at(due) });
  const list = [
    t("tuan", "unhappy", "2026-12-30T08:00"),
    t("muon", "ask", "2026-12-28T20:00"),
    t("som", "ask", "2026-12-28T12:00"),
    t("hoan", "returned", "2026-12-28T23:00"),
    t("khong-hai-long", "unhappy", "2026-12-28T23:59"),
    t("qua-han", "ask", "2026-12-27T08:00"),
    t("xa", "ask", "2027-02-01T08:00"),
  ];
  expect(sortTasks(list, NOW).map((x) => x.id)).toEqual(["qua-han", "khong-hai-long", "hoan", "som", "muon", "tuan"]);
});

it("chữ của hạn", () => {
  expect(dueText({ ...at("2026-12-26T23:59"), allDay: true }, NOW)).toBe("Quá hạn 2 ngày");
  expect(dueText({ ...at("2026-12-28T09:20"), allDay: false }, NOW)).toBe("Quá hạn 40 phút");
  expect(dueText({ ...at("2026-12-28T07:00"), allDay: false }, NOW)).toBe("Quá hạn 3 giờ");
  expect(dueText({ dueAt: new Date(vnDayEnd(NOW)).toISOString(), allDay: true }, NOW)).toBe("Hôm nay");
  expect(dueText({ ...at("2026-12-28T15:30"), allDay: false }, NOW)).toBe("15:30 hôm nay");
  expect(dueText({ ...at("2026-12-29T23:59"), allDay: true }, NOW)).toBe("Ngày mai");
  expect(dueText({ ...at("2026-12-31T09:05"), allDay: false }, NOW)).toBe("09:05 31/12");
});

it("liên hệ bằng gì: khung chat còn mở thì nhắn, hết đúng lúc thì gọi", () => {
  const customer = { id: "1", code: "KH1", name: "Thử", phone: "0900000001" };
  const chat = (s: string) => ({ id: "c", openUntil: new Date(`${s}:00+07:00`).toISOString() });
  expect(reachOf({ customer, chat: chat("2026-12-28T14:05") }, NOW).text).toBe("Nhắn được tới 14:05");
  expect(reachOf({ customer, chat: chat("2026-12-29T08:00") }, NOW).text).toBe("Nhắn được tới 08:00 29/12");
  expect(reachOf({ customer, chat: chat("2026-12-28T10:00") }, NOW)).toEqual({ by: "call", text: "Gọi điện" });
  expect(reachOf({ customer: { ...customer, wrongPhone: true } }, NOW).by).toBe("none");
  expect(reachOf({ customer: { id: "2", code: "KH2", name: "Thử" } }, NOW).text).toBe("Chưa có SĐT");
});

it("thiếu gì thì báo dưới đúng ô", () => {
  expect(draftErrors(draft({}), NOW).contact).toBeDefined();
  expect(draftErrors(draft({ contact: "reached" }), NOW).reason).toBeDefined();
  expect(draftErrors(draft({ contact: "callback" }), NOW).at).toBe("Chọn ngày giờ hẹn lại");
  expect(draftErrors(draft({ contact: "callback", at: "2020-01-01T09:00" }), NOW).at).toBe("Giờ hẹn phải sau bây giờ");
  expect(draftErrors(draft({ contact: "no_answer" }), NOW)).toEqual({});
});

it("chỉ gửi phần thuộc kết quả đang chọn", () => {
  const d = { ...draft({ reasonId: "chat", at: "2027-01-02T09:00", note: "  " }), contact: "no_answer" as const };
  expect(resultInput(d, { taskId: "t", customerId: "k" })).toEqual({
    taskId: "t",
    customerId: "k",
    contact: "no_answer",
    method: "call",
  });
});

it("nhắn tin thì ghi Không trả lời", () => {
  expect(contactText("no_answer", "call")).toBe("Không nghe máy");
  expect(contactText("no_answer", "message")).toBe("Không trả lời");
});

it("không nghe máy: hẹn lại hai lần rồi đóng", () => {
  const say = (missed: number) => afterSave("no_answer", undefined, { kind: "ask", missed });
  expect(say(0)).toContain("lần 1/2");
  expect(say(1)).toContain("lần 2/2");
  expect(say(2)).toContain("đóng");
});

it("không hài lòng: thêm việc xử lý, riêng việc xử lý thì còn mở", () => {
  expect(afterSave("reached", { happy: false }, { kind: "ask", missed: 0 })).toContain("Thêm việc");
  expect(afterSave("reached", { happy: false }, { kind: "unhappy", missed: 0 })).toContain("còn mở");
});

it("khách bật Không liên hệ: không thêm việc", () => {
  expect(afterSave("reached", { happy: false }, undefined, true)).toContain("không thêm việc");
  expect(afterSave("callback", undefined, undefined, true)).toContain("không thêm việc");
  expect(afterSave("reached", { happy: true }, undefined, true)).toContain("lịch sử");
});

it("số ngày của kịch bản từ 1 đến 365", () => {
  for (const s of ["1", "365"]) expect(daysError(s)).toBeUndefined();
  for (const s of ["", "0", "366", "-3", "2,5"]) expect(daysError(s)).toBeDefined();
});

it("trùng tên phản hồi: bỏ qua hoa thường, khoảng trắng và chính nó", () => {
  const all = [{ id: "a", name: "Chật, rộng", happy: false, active: true }];
  expect(reasonError(" chật,  RỘNG", all, "")).toBe("Đã có phản hồi này");
  expect(reasonError("Chật, rộng", all, "a")).toBeUndefined();
  expect(reasonError("  ", all, "")).toBe("Nhập tên phản hồi");
});

it("đổi chỗ hai mục kề, ở đầu mút thì giữ nguyên", () => {
  expect(moved(["a", "b", "c"], 2, -1)).toEqual(["a", "c", "b"]);
  expect(moved(["a", "b"], 0, -1)).toEqual(["a", "b"]);
});
