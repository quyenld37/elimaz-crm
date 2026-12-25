// API đăng nhập mà hợp đồng chưa có (plan docs/plan/ky-thuat/phan-quyen-may-chu.md, PQ-7, PQ-8); bỏ tệp này khi client
// sinh lại. Mật khẩu chỉ nằm trong thân yêu cầu, không đi vào khóa truy vấn, URL hay chỗ lưu nào.
import { getMe } from "../api";
import { client } from "../api/client.gen";
import { unwrap } from "./errors";

const json = (key: string) => ({ "Content-Type": "application/json", "Idempotency-Key": key });

/** Đăng nhập không cần khóa chống trùng (x-idempotency: exempt) và không tự gửi lại: mỗi lần gửi là một lần thử. */
export const login = (body: { username: string; password: string }) =>
  unwrap(
    client.post<{ 204: unknown }>({
      url: "/api/v1/auth/login",
      body,
      headers: { "Content-Type": "application/json" },
    }),
  );

export const logout = (key: string) =>
  unwrap(client.post<{ 204: unknown }>({ url: "/api/v1/auth/logout", body: {}, headers: json(key) }));

/** Người đang giữ phiên, hỏi thẳng máy chủ (no-store: cổng đăng nhập lại không giữ lần hỏi này). */
export const whoAmI = () => unwrap(getMe({ cache: "no-store" }));

export interface MyAccount {
  username: string;
  displayName: string;
  email: string;
  phone: string;
}

export const getMyAccount = () => unwrap(client.get<{ 200: MyAccount }>({ url: "/api/v1/me/account" }));

export const updateMyAccount = (key: string, body: Omit<MyAccount, "username">) =>
  unwrap(client.put<{ 200: MyAccount }>({ url: "/api/v1/me/account", body, headers: json(key) }));

export const changeMyPassword = (key: string, body: { current: string; next: string }) =>
  unwrap(client.put<{ 204: unknown }>({ url: "/api/v1/me/password", body, headers: json(key) }));
