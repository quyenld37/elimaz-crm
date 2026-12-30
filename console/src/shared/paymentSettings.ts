// Cài đặt thanh toán trực tuyến: phần API mà màn Cài đặt (screens/cai-dat-thanh-toan) và các màn giao dịch
// (screens/payments) cùng cần, nên nằm ở shared. API chưa có: đường và thân là ĐỀ XUẤT, chưa có trong openapi.yaml
// (máy chủ làm ở TT-3, TT-6); các hàm còn lại và kiểu của lượt thanh toán, giao dịch ở screens/payments/pendingApi.ts.
// Nối API thì dùng client sinh rồi xóa tệp này. Bộ giả: console/qa/fakeThanhToan.ts.
import { client } from "../api/client.gen";
import { unwrap } from "../app/errors";

/**
 * Quyền tạm của màn Tài khoản ngân hàng: quyền thật là PERM.paymentSettings, mà docs/quyen.md và máy chủ chưa có (TT-3
 * thêm). Tạm dùng một quyền mặc định chỉ tài khoản chủ có, về khóa bí mật. Nối API thì đổi route.tsx sang
 * PERM.paymentSettings.
 */
export const PERM_PAYMENT_SETTINGS_TEMP = "identity.service_keys.manage";

export interface PaySettings {
  webCheckoutEnabled: boolean;
  orderLinkEnabled: boolean;
  expiresMinutes: number;
  version: number;
}

export interface PayAccount {
  id: string;
  provider: "sepay";
  bankBin: string;
  bankName: string;
  accountNumber: string;
  accountName: string;
  hasApiKey: boolean;
  hasWebhookKey: boolean;
  webhookUrl?: string;
  status: "active" | "paused";
  lastCheckAt?: string;
  lastCheckResult?: string;
  lastWebhookAt?: string;
  version: number;
}

type Query = Readonly<Record<string, string | number | undefined>>;

/** Lệnh đọc; tham số trống thì không gửi. */
export const read = <T>(url: string, query: Query = {}) => unwrap(client.get<{ 200: T }>({ url, query }));

/** Lệnh ghi: kèm khóa chống ghi trùng. */
export const send = <T>(method: "post" | "put", url: string, key: string, body: unknown) =>
  unwrap(
    client[method]<{ 200: T }>({
      url,
      body,
      headers: { "Content-Type": "application/json", "Idempotency-Key": key },
    }),
  );

// ---- Cài đặt và tài khoản nhà cung cấp (TT-3, TT-6). Quyền payment.settings.manage.

export const getPaymentSettings = () => read<PaySettings>("/api/v1/settings/payment");

/** Bật công tắc khi chưa có tài khoản đang dùng, đủ hai khóa → 409 payment_account_not_ready. */
export const putPaymentSettings = (key: string, b: PaySettings) =>
  send<PaySettings>("put", "/api/v1/settings/payment", key, b);

export const listPaymentAccounts = async () => (await read<{ items: PayAccount[] }>("/api/v1/payment-accounts")).items;

export type PaymentAccountInput = Omit<PayAccount, "id" | "version" | "hasApiKey" | "hasWebhookKey"> & {
  id?: string;
  version?: number;
};

/** Không có id là tạo mới. */
export const savePaymentAccount = (key: string, { id: accountId, ...body }: PaymentAccountInput) =>
  accountId === undefined
    ? send<PayAccount>("post", "/api/v1/payment-accounts", key, body)
    : send<PayAccount>("put", `/api/v1/payment-accounts/${encodeURIComponent(accountId)}`, key, body);

/** Khóa chỉ gửi đi, máy chủ không bao giờ trả lại. Ô không đổi thì không gửi. */
export const putPaymentAccountCredentials = (
  key: string,
  { id: accountId, ...body }: { id: string; apiKey?: string; webhookKey?: string; version: number },
) => send<PayAccount>("put", `/api/v1/payment-accounts/${encodeURIComponent(accountId)}/credentials`, key, body);

/** 202: kết quả ghi vào lastCheckResult của tài khoản ("ok", "sepay_credentials", mã khác là chưa kiểm được). */
export const checkPaymentAccount = (key: string, accountId: string) =>
  send<{ jobId: string }>("post", `/api/v1/payment-accounts/${encodeURIComponent(accountId)}/check`, key, {});
