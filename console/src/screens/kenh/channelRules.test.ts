import { describe, expect, it } from "vitest";
import type { ChannelAccount } from "../../api";
import { ApiError, NetworkError } from "../../app/errors";
import {
  actionsOf,
  addPageError,
  afterConnect,
  checkResult,
  modeChip,
  pageIdError,
  problemOf,
  statusChip,
} from "./channelRules";

const page = (extra: Partial<ChannelAccount> = {}): ChannelAccount => ({
  id: "p1",
  channel: "pancake",
  externalId: "100000000000001",
  name: "Trang thử",
  status: "active",
  sendMode: "read_only",
  humanAgentEnabled: false,
  subscribedFields: [],
  version: 1,
  ...extra,
});
const grant = (permission: string, type: "all" | "page" = "all", id = "") => ({ permission, scope: { type, id } });
const FULL = [grant("channel.manage"), grant("channel.golive")];

it("trạng thái và chế độ gửi ra chữ", () => {
  expect((["active", "degraded", "disconnected"] as const).map((s) => statusChip(s).label)).toEqual([
    "Đang hoạt động",
    "Mất kết nối",
    "Đã ngắt",
  ]);
  expect((["read_only", "enabled"] as const).map((m) => modeChip(m).label)).toEqual(["Chỉ xem", "Đang gửi thật"]);
});

describe("nút nào hiện khi nào", () => {
  const of = (extra: Partial<ChannelAccount>, grants = FULL) => actionsOf(page(extra), grants);

  it("trang tốt, chỉ xem: kiểm tra, bật, ngắt", () => {
    expect(of({})).toEqual({ check: true, enable: true, disable: false, disconnect: true });
  });
  it("đang gửi thật: tắt thay cho bật", () => {
    expect(of({ sendMode: "enabled" })).toMatchObject({ enable: false, disable: true });
  });
  it("mất kết nối: không bật, vẫn tắt được", () => {
    expect(of({ status: "degraded" })).toMatchObject({ check: true, enable: false, disconnect: true });
    expect(of({ status: "degraded", sendMode: "enabled" }).disable).toBe(true);
  });
  it("đã ngắt: không kiểm, không bật, không ngắt nữa", () => {
    expect(of({ status: "disconnected" })).toEqual({ check: false, enable: false, disable: false, disconnect: false });
    expect(of({ status: "disconnected", sendMode: "enabled" }).disable).toBe(true);
  });
  it("bật cần channel.golive đúng trang; tắt, ngắt, kiểm cần channel.manage", () => {
    expect(of({}, [grant("channel.manage")]).enable).toBe(false);
    expect(of({}, [grant("channel.manage"), grant("channel.golive", "page", "p2")]).enable).toBe(false);
    expect(of({}, [grant("channel.manage"), grant("channel.golive", "page", "p1")]).enable).toBe(true);
    expect(of({ sendMode: "enabled" }, [grant("channel.golive")])).toEqual({
      check: false,
      enable: false,
      disable: false,
      disconnect: false,
    });
  });
});

describe("câu nhắc", () => {
  it("trang tốt hay đã ngắt theo ý mình: hoạt động thì không nhắc", () => {
    expect(problemOf(page())).toBeNull();
  });
  it("mã kết nối hết hạn: ghi rõ và cách làm lại", () => {
    for (const statusReason of ["token_invalid", "auth_failed"]) {
      const p = problemOf(page({ status: "degraded", statusReason }));
      expect(p?.text).toContain("Mã kết nối đã hết hạn");
      expect(p?.fix).toContain("Thêm trang");
    }
  });
  it("các lý do khác, lý do lạ không lộ mã máy", () => {
    expect(problemOf(page({ status: "degraded", statusReason: "missing_permissions" }))?.text).toContain("quyền");
    expect(problemOf(page({ status: "degraded", statusReason: "meta_policy:block" }))?.text).toContain("Meta");
    expect(problemOf(page({ status: "degraded", statusReason: "xyz_la" }))?.text).not.toContain("xyz_la");
    expect(problemOf(page({ status: "degraded" }))?.fix).toContain("Kiểm tra kết nối");
  });
  it("đã ngắt: tin cũ vẫn giữ, muốn nối lại thì làm gì", () => {
    const p = problemOf(page({ status: "disconnected" }));
    expect(p?.text).toContain("Tin cũ vẫn giữ");
    expect(p?.fix).toContain("Thêm trang");
  });
});

describe("kết quả kiểm tra kết nối", () => {
  const before = "2026-12-25T01:00:00Z";
  it("mốc kiểm chưa đổi thì chưa có kết quả", () => {
    expect(checkResult(before, page({ tokenCheckedAt: before }))).toBeNull();
    expect(checkResult(undefined, page())).toBeNull();
  });
  it("mốc mới: tốt hay hỏng kèm lý do", () => {
    const after = "2026-12-25T02:00:00Z";
    expect(checkResult(before, page({ tokenCheckedAt: after }))).toEqual({ ok: true, text: "Kết nối tốt." });
    const bad = checkResult(before, page({ tokenCheckedAt: after, status: "degraded", statusReason: "token_invalid" }));
    expect(bad?.ok).toBe(false);
    expect(bad?.text).toContain("Mã kết nối đã hết hạn");
  });
});

describe("thêm trang", () => {
  it("mã trang: số, zl_, để trống thì chưa báo; dán cả đường dẫn thì báo", () => {
    for (const id of ["", "1487628587763358", "zl_579745863508352884"]) expect(pageIdError(id)).toBeUndefined();
    expect(pageIdError("https://pancake.vn/1023")).toBeDefined();
  });
  it("câu lỗi nói đúng việc của Pancake", () => {
    expect(addPageError(new ApiError({ status: 422, code: "page_not_accessible", details: {} }))).toContain(
      "không nhận mã này",
    );
    expect(addPageError(new ApiError({ status: 503, code: "retry_later", details: {} }))).toContain("chưa nối");
    expect(addPageError(new NetworkError())).toContain("Mất mạng");
  });
  it("trang đang gửi thật thì không hứa Chỉ xem", () => {
    expect(afterConnect(undefined).join()).toContain("Chỉ xem");
    expect(afterConnect(page({ status: "disconnected" })).join()).toContain("tin cũ vẫn giữ");
    expect(afterConnect(page({ sendMode: "enabled" })).join()).not.toContain("Chỉ xem");
  });
});
