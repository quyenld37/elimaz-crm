// Luật của màn Kênh kết nối (docs/plan/hop-chat.md, việc 7): trạng thái, chế độ gửi ra chữ; nút nào hiện khi nào; câu nhắc.
import type { ChannelAccount, Grant } from "../../api";
import type { Hue } from "../../shared/khung";

export function statusChip(status: ChannelAccount["status"]): { label: string; hue: Hue } {
  switch (status) {
    case "active":
      return { label: "Đang hoạt động", hue: "green" };
    case "degraded":
      return { label: "Mất kết nối", hue: "red" };
    case "disconnected":
      return { label: "Đã ngắt", hue: "gray" };
  }
}

export function modeChip(mode: ChannelAccount["sendMode"]): { label: string; hue: Hue } {
  return mode === "enabled" ? { label: "Đang gửi thật", hue: "green" } : { label: "Chỉ xem", hue: "gray" };
}

export interface ChannelActions {
  check: boolean;
  enable: boolean;
  disable: boolean;
  disconnect: boolean;
}

/**
 * Nút được hiện. Quyền theo openapi: kiểm, tắt, ngắt cần channel.manage (cả shop); bật gửi thật chỉ đi qua goLivePage,
 * cần channel.golive ở đúng trang (setChannelSendMode sang enabled bị 409 use_go_live). Không mời bật trang đang hỏng.
 */
export function actionsOf(a: ChannelAccount, grants: readonly Grant[]): ChannelActions {
  const manage = grants.some((g) => g.permission === "channel.manage");
  const golive = grants.some(
    (g) =>
      g.permission === "channel.golive" && (g.scope.type === "all" || (g.scope.type === "page" && g.scope.id === a.id)),
  );
  const live = a.status !== "disconnected";
  return {
    check: manage && live,
    enable: golive && a.status === "active" && a.sendMode === "read_only",
    disable: manage && a.sendMode === "enabled",
    disconnect: manage && live,
  };
}

const RECONNECT =
  "Lấy mã kết nối mới của trang trong Pancake, rồi nhờ người quản lý máy chủ nối lại bằng lệnh crm pancake-connect. Tin cũ vẫn giữ.";

/** Điều nhân viên cần biết về trang và cách làm tiếp; trang đang tốt thì null. */
export function problemOf(a: ChannelAccount): { text: string; fix: string } | null {
  if (a.status === "active") return null;
  if (a.status === "disconnected")
    return { text: "Trang đã ngắt, không nhận tin mới. Tin cũ vẫn giữ.", fix: RECONNECT };
  const reason = a.statusReason ?? "";
  if (reason === "token_invalid" || reason === "auth_failed")
    return { text: "Mã kết nối đã hết hạn hoặc bị thu hồi.", fix: RECONNECT };
  if (reason === "missing_permissions") return { text: "Mã kết nối thiếu quyền trên trang.", fix: RECONNECT };
  if (reason.startsWith("meta_policy:"))
    return { text: "Meta đang hạn chế trang này.", fix: "Xem thông báo của Meta trong phần quản trị trang." };
  return {
    text: "CRM đang không kết nối được với trang.",
    fix: "Bấm Kiểm tra kết nối. Vẫn hỏng thì báo người quản lý máy chủ.",
  };
}

/** Kết quả lệnh kiểm về sau: mốc kiểm đổi so với lúc bấm thì mới có kết quả. */
export function checkResult(before: string | undefined, now: ChannelAccount): { ok: boolean; text: string } | null {
  if (now.tokenCheckedAt === undefined || now.tokenCheckedAt === before) return null;
  const problem = problemOf(now);
  return problem === null ? { ok: true, text: "Kết nối tốt." } : { ok: false, text: `Kết nối hỏng. ${problem.text}` };
}
