// Câu trả lời của máy chủ giả, mã và giờ giả, dùng chung cho các tệp fake*.ts mới.
export interface Reply {
  status: number;
  body: unknown;
}
export const ok = (body: unknown, status = 200): Reply => ({ status, body });
/** `from`: tên tệp giả, để biết lỗi từ đâu. */
export const errOf =
  (from: string) =>
  (status: number, error: string): Reply => ({ status, body: { error, request_id: `gia-${from}` } });
export const uuid = (kind: number, n: number) =>
  `0195f3b2-${kind.toString(16).padStart(4, "0")}-7000-8000-${n.toString(16).padStart(12, "0")}`;
export const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
