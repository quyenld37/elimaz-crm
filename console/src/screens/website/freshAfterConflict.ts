// Lưu không được: lỗi thường thì báo; người khác vừa lưu (409) thì đọc bản mới trả về. Vắng: đã báo lỗi, giữ nguyên bản đang sửa.
import { TEXT_CONFLICT_NOT_LOADED, failToast, isConflict } from "../../shared/khung";

export async function freshAfterConflict<T extends { version: number }>(
  error: unknown,
  failTitle: string,
  version: number,
  reload: () => Promise<T | undefined>,
): Promise<T | undefined> {
  if (!isConflict(error)) {
    failToast(failTitle, error);
    return undefined;
  }
  const fresh = await reload();
  if (fresh !== undefined && fresh.version !== version) return fresh;
  failToast("Chưa lưu", TEXT_CONFLICT_NOT_LOADED);
  return undefined;
}
