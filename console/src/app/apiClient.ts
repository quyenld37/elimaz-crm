// Cấu hình MỘT chỗ cho client sinh (src/api, không sửa tay): lệnh ghi không thân vẫn gửi Content-Type JSON và thân {}.
// Máy chủ (internal/httpapi/origin.go) đòi Content-Type application/json cho mọi lệnh ghi (trừ tải ảnh,
// video hộp chat), là lớp chống CSRF (JSON buộc preflight khi gọi chéo nguồn); client sinh lại xóa Content-Type khi không có thân, nên nút như "Kết nối Page Facebook"
// (POST không thân) bị 403 bad_origin. Máy chủ không đọc thân ở operation không khai requestBody.
import { client } from "../api/client.gen";
import { sessionGate } from "./session";

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/** Bù Content-Type và thân {} cho lệnh ghi không thân; mọi yêu cầu khác giữ nguyên. */
export function withJsonBody(request: Request): Request {
  if (!WRITE_METHODS.has(request.method) || request.body !== null) return request;
  const headers = new Headers(request.headers);
  headers.set("Content-Type", "application/json");
  return new Request(request, { headers, body: "{}" });
}

let installed = false;

/** Đăng ký một lần (gọi lặp không đăng ký thêm). */
export function installApiClient(): void {
  if (installed) return;
  installed = true;
  client.interceptors.request.use(withJsonBody);
  // Sau withJsonBody: bản chép để gửi lại phải là bản đã đủ thân.
  client.interceptors.request.use(sessionGate.onRequest);
  client.interceptors.response.use(sessionGate.onResponse);
}
