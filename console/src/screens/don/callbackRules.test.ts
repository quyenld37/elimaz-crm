import { describe, expect, it } from "vitest";
import type { CallbackTask } from "../../api";
import {
  callBody,
  callErrors,
  dueFirst,
  mustTellAddress,
  mustTellCarrier,
  outcomeText,
  overdueLabel,
  silentText,
  telHref,
  type CallForm,
} from "./callbackRules";

const NOW = Date.parse("2026-12-28T06:00:00Z"); // 13:00 giờ VN
const address = {
  name: "Lan",
  phone: "0912000111",
  line: "12 Lê Lợi",
  provinceCode: "T0",
  wardCode: "T0X1",
  wardName: "Phường Sài Gòn",
  oldArea: undefined,
};
const form = (p: Partial<CallForm>): CallForm => ({ outcome: undefined, note: "", time: "", address, ...p });
const task = (id: string, p: Partial<CallbackTask> = {}): CallbackTask => ({
  id,
  shipmentId: "s",
  orderId: "o",
  orderCode: "DH1",
  attemptNo: 1,
  failedAt: "2026-12-27T00:00:00Z",
  dueAt: "2026-12-28T00:00:00Z",
  overdue: true,
  status: "open",
  version: 1,
  ...p,
});

describe("hạn gọi", () => {
  it("quá hạn theo giờ, theo ngày, ít nhất 1 giờ", () => {
    expect(overdueLabel({ dueAt: "2026-12-28T03:00:00Z", overdue: true }, NOW)).toBe("Quá hạn 3 giờ");
    expect(overdueLabel({ dueAt: "2026-12-28T05:50:00Z", overdue: true }, NOW)).toBe("Quá hạn 1 giờ");
    expect(overdueLabel({ dueAt: "2026-12-25T06:00:00Z", overdue: true }, NOW)).toBe("Quá hạn 3 ngày");
    expect(overdueLabel({ dueAt: "2026-12-28T03:00:00Z", overdue: false }, NOW)).toBeNull();
  });
  it("tới giờ hẹn thì nổi lên đầu; hẹn chưa tới, việc đã xong giữ chỗ", () => {
    const items = [
      task("a"),
      task("b", { status: "in_progress", nextCallAt: "2026-12-28T09:00:00Z" }),
      task("c", { status: "in_progress", nextCallAt: "2026-12-28T05:00:00Z" }),
      task("d", { status: "done", nextCallAt: "2026-12-28T05:00:00Z" }),
    ];
    expect(dueFirst(items, NOW).map((t) => t.id)).toEqual(["c", "a", "b", "d"]);
  });
});

describe("ghi kết quả", () => {
  it("chưa chọn kết quả thì chưa lưu; hẹn gọi lại phải có giờ ở sau, không nghe máy thì không bắt buộc", () => {
    expect(callErrors(form({}), NOW)).toEqual({ outcome: "Chọn kết quả cuộc gọi" });
    expect(callErrors(form({ outcome: "no_answer" }), NOW)).toEqual({});
    expect(callErrors(form({ outcome: "reschedule" }), NOW)).toHaveProperty("time");
    expect(callErrors(form({ outcome: "reschedule", time: "2026-12-28T12:59" }), NOW)).toHaveProperty("time");
    expect(callErrors(form({ outcome: "reschedule", time: "2026-12-28T13:05" }), NOW)).toEqual({});
  });
  it("địa chỉ mới: đủ ô, SĐT đang che phải gõ lại; kết quả khác không soi địa chỉ", () => {
    const empty = { ...address, name: " ", phone: "******1234", line: "", provinceCode: "", wardCode: "" };
    expect(Object.keys(callErrors(form({ outcome: "redeliver_new_address", address: empty }), NOW)).sort()).toEqual([
      "line",
      "name",
      "phone",
      "province",
      "ward",
    ]);
    expect(callErrors(form({ outcome: "redeliver", address: empty }), NOW)).toEqual({});
    expect(callErrors(form({ outcome: "redeliver_new_address" }), NOW)).toEqual({});
  });
  it("thân gửi chỉ mang ô của kết quả đã chọn", () => {
    const all = form({ note: " khách bận ", time: "2026-12-28T15:00" });
    expect(callBody({ ...all, outcome: "redeliver" }, 3)).toEqual({
      outcome: "redeliver",
      version: 3,
      note: "khách bận",
    });
    expect(callBody({ ...all, outcome: "reschedule" }, 3)).toEqual({
      outcome: "reschedule",
      version: 3,
      note: "khách bận",
      nextCallAt: "2026-12-28T08:00:00.000Z",
    });
    expect(callBody({ ...form({}), outcome: "redeliver_new_address" }, 1)).toEqual({
      outcome: "redeliver_new_address",
      version: 1,
      newAddress: { name: "Lan", phone: "0912000111", line: "12 Lê Lợi", provinceCode: "T0", wardCode: "T0X1" },
    });
  });
  it("hãng không nhận lệnh từ CRM: nhận ra để nhắc tự báo hãng", () => {
    const note = "Nhân viên báo hãng giao lại (hãng không nhận yêu cầu qua API): khách bận";
    expect(mustTellCarrier({ outcome: "redeliver", note })).toBe(true);
    expect(mustTellCarrier({ outcome: "redeliver", note: "khách bận" })).toBe(false);
    expect(mustTellCarrier(undefined)).toBe(false);
  });
  it("đổi địa chỉ: hãng không nối CRM thì nhắc tự báo, hãng nối CRM thì không", () => {
    expect(mustTellAddress({ mode: "manual", status: "pending" })).toBe(true);
    expect(mustTellAddress({ mode: "api", status: "pending" })).toBe(false);
    expect(mustTellAddress(undefined)).toBe(false);
  });
});

it("chữ của kết quả, số gọi, thời gian đứng yên", () => {
  expect(outcomeText("carrier_returning")).toBe("Hãng đã chuyển hoàn");
  expect(outcomeText("la")).toBe("la");
  expect(telHref("0912 888 000")).toBe("tel:0912888000");
  expect(telHref("******8000")).toBeNull();
  expect(silentText(5.9)).toBe("5 giờ");
  expect(silentText(48)).toBe("2 ngày");
  expect(silentText(101)).toBe("4 ngày 5 giờ");
});
