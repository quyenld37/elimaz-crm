// Đăng nhập và tài khoản của chính mình, qua client sinh. Mật khẩu chỉ nằm trong thân yêu cầu, không đi vào khóa truy
// vấn, URL hay chỗ lưu nào.
import {
  changeMyPassword as putPassword,
  getMe,
  getMyAccount as readAccount,
  login as postLogin,
  logout as postLogout,
  updateMyAccount as putAccount,
  type ChangeMyPasswordRequest,
  type LoginRequest,
  type MyAccount,
  type UpdateMyAccountRequest,
} from "../api";
import { localPhone } from "../shared/shopProfile";
import { unwrap } from "./errors";

export type { MyAccount };

const header = (key: string) => ({ "Idempotency-Key": key });

/** Đăng nhập không cần khóa chống trùng (x-idempotency: exempt) và không tự gửi lại: mỗi lần gửi là một lần thử. */
export const login = (body: LoginRequest) => unwrap(postLogin({ body }));

export const logout = (key: string) => unwrap(postLogout({ headers: header(key) }));

/** Người đang giữ phiên, hỏi thẳng máy chủ (no-store: cổng đăng nhập lại không giữ lần hỏi này). */
export const whoAmI = () => unwrap(getMe({ cache: "no-store" }));

/** Máy chủ lưu SĐT dạng +84…; màn hiện và gửi lại dạng 0… (máy chủ tự chuẩn hóa). */
const shown = (a: MyAccount): MyAccount => ({ ...a, phone: localPhone(a.phone) });

export const getMyAccount = async () => shown(await unwrap(readAccount()));

export const updateMyAccount = async (key: string, body: UpdateMyAccountRequest) =>
  shown(await unwrap(putAccount({ body, headers: header(key) })));

export const changeMyPassword = (key: string, body: ChangeMyPasswordRequest) =>
  unwrap(putPassword({ body, headers: header(key) }));
