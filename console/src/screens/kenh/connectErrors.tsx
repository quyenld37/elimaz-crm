// Lỗi khi kết nối Page (mockup ux-2911 index.html mục "Lỗi"; HV2): mỗi loại lỗi một câu và một việc cần làm.
// Câu theo mã lỗi của máy chủ (Task 149: page_connected_elsewhere 409, page_not_accessible 422, oauth_state_invalid 400);
// mã khác dùng câu chung. `action`/`secondaryAction` là Thử lại / Đóng ở đầu trang.
import { ApiError, errorMessage } from "../../app/errors";
import { Notice, type NoticeAction } from "../../ui";

function texts(code: string, pageName: string): [string, string] | null {
  switch (code) {
    case "page_connected_elsewhere":
      return [
        `${pageName} đang nối với một CRM khác.`,
        "Một Page chỉ nối với một shop. Gỡ ở CRM kia trước rồi thử lại.",
      ];
    case "page_not_accessible":
      return [
        `Chưa đủ quyền trên ${pageName}.`,
        "Tài khoản Facebook của bạn cần quyền nhắn tin và kiểm duyệt comment trên Page này.",
      ];
    case "oauth_state_invalid":
      return ["Phiên kết nối đã hết hạn hoặc đã dùng.", 'Bấm "Kết nối Page Facebook" để làm lại.'];
    default:
      return null;
  }
}

export function ConnectError({
  error,
  pageName,
  action,
  secondaryAction,
}: {
  error: unknown;
  pageName: string;
  action?: NoticeAction;
  secondaryAction?: NoticeAction;
}) {
  const t = error instanceof ApiError ? texts(error.code, pageName) : null;
  const acts = {
    ...(action === undefined ? {} : { action }),
    ...(secondaryAction === undefined ? {} : { secondaryAction }),
  };
  return t === null ? (
    <Notice tone="err" title={errorMessage(error)} {...acts} />
  ) : (
    <Notice tone="err" title={t[0]} {...acts}>
      {t[1]}
    </Notice>
  );
}
