// Phiên đăng nhập bằng mật khẩu (máy chủ: PQ-7, PQ-8). Máy chủ báo dùng kiểu này bằng hai cách: chưa có phiên thì trả
// 401 `login_required`; đã đăng nhập thì getMe có `authMode: "password"`. Không có hai dấu đó (kiểu Cloudflare Access
// hiện tại) thì mọi thứ ở đây đứng yên.
//
// Hết phiên giữa chừng: mọi yêu cầu nhận 401 `login_required` được giữ lại, vỏ app mở một hộp đăng nhập lại; đúng người
// đó đăng nhập xong thì mỗi yêu cầu gửi lại một lần, nguyên thân và khóa chống trùng (401 nghĩa là máy chủ chưa làm
// gì). Người khác đăng nhập thì không gửi gì nữa và nạp lại trang. Không chỗ nào ở đây ghi mật khẩu hay mã phiên.
import { FILTERS_STORAGE_KEY } from "../screens/inbox/inboxRules";
import { BILLS_STORAGE_KEY } from "../screens/quay/bills";
import { forgetLeave, letUnload } from "../shared/khung";
import { ApiError, errorMessage } from "./errors";

export const LOGIN_PATH = "/dang-nhap";
export const ACCOUNT_PATH = "/tai-khoan";
export const LOGIN_REQUIRED = "login_required";

export const TEXT_WRONG_LOGIN = "Tên đăng nhập hoặc mật khẩu không đúng";
export const TEXT_TOO_MANY = "Bạn thử quá nhiều lần, đợi 10 phút";

/** Sai tên, sai mật khẩu, bị khóa: máy chủ trả cùng một lỗi, màn nói cùng một câu. */
export function loginMessage(e: unknown): string {
  if (e instanceof ApiError && e.status === 401) return TEXT_WRONG_LOGIN;
  if (e instanceof ApiError && e.status === 429) return TEXT_TOO_MANY;
  return errorMessage(e);
}

const HERE = "http://crm.invalid";

/** Đường quay lại sau đăng nhập: chỉ nhận đường dẫn của chính CRM, còn lại về trang đầu. */
export function safeNext(v: string | null): string {
  // "//host", "/\host" trỏ ra ngoài; trình duyệt bỏ tab, xuống dòng trong địa chỉ nên "/\t/host" cũng vậy.
  if (v === null || !v.startsWith("/") || /[\\\p{Cc}]/u.test(v)) return "/";
  const url = new URL(v, HERE);
  if (url.origin !== HERE || url.pathname.startsWith("//") || url.pathname === LOGIN_PATH) return "/";
  return `${url.pathname}${url.search}${url.hash}`;
}

export const loginHref = (pathname: string, search: string) =>
  `${LOGIN_PATH}?ve=${encodeURIComponent(`${pathname}${search}`)}`;

export const usesPassword = (me: object): boolean => "authMode" in me && me.authMode === "password";

export const isLoginRequired = (e: unknown): boolean =>
  e instanceof ApiError && e.status === 401 && e.code === LOGIN_REQUIRED;

/** Thứ người vừa dùng máy để lại có dữ liệu khách: bộ lọc Hộp chat giữ cả chữ tìm (tên, SĐT); hóa đơn
 * đang mở ở quầy giữ SĐT, tên, địa chỉ khách. */
export function wipeUserStorage(): void {
  try {
    localStorage.removeItem(FILTERS_STORAGE_KEY);
    localStorage.removeItem(BILLS_STORAGE_KEY);
    sessionStorage.clear();
  } catch {
    // Máy chặn lưu thì cũng không có gì để xóa.
  }
}

/** Nạp lại cả trang: mọi thứ giữ trong bộ nhớ (dữ liệu đã tải, chữ đang nhập) mất hết, không hỏi lại. */
export function leaveFor(path: string): void {
  wipeUserStorage();
  forgetLeave();
  letUnload();
  window.location.replace(path);
}

export interface GateState {
  /** Đang chờ đăng nhập lại: hiện hộp. */
  locked: boolean;
  /** Tăng mỗi lần đăng nhập lại xong (kênh realtime nối lại theo số này). */
  epoch: number;
}

const answersLoginRequired = async (response: Response): Promise<boolean> => {
  if (response.status !== 401) return false;
  const body: unknown = await response
    .clone()
    .json()
    .catch(() => null);
  return typeof body === "object" && body !== null && "error" in body && body.error === LOGIN_REQUIRED;
};

export function createSessionGate(onSwitch: () => void) {
  let user: string | null = null;
  let state: GateState = { locked: false, epoch: 0 };
  let waiters: (() => void)[] = [];
  const listeners = new Set<() => void>();
  // Bản chép để gửi lại (thân của yêu cầu chỉ đọc được một lần) và số lần đăng nhập lại lúc gửi.
  const sent = new WeakMap<Request, { copy: Request; epoch: number }>();

  const set = (next: GateState) => {
    state = next;
    for (const fn of listeners) fn();
  };

  return {
    snapshot: () => state,
    subscribe: (fn: () => void): (() => void) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    /** getMe vừa trả người này (chỉ gọi khi đăng nhập bằng mật khẩu). */
    signedIn(userId: string): void {
      if (user !== null && user !== userId) onSwitch();
      else user = userId;
    },
    signedOut(): void {
      user = null;
    },
    /** Hộp đăng nhập lại vừa xong với người này. */
    relogged(userId: string): void {
      if (userId !== user) {
        // Giữ nguyên các yêu cầu đang chờ: trang sắp nạp lại, không được gửi chúng bằng phiên của người mới.
        onSwitch();
        return;
      }
      const go = waiters;
      waiters = [];
      set({ locked: false, epoch: state.epoch + 1 });
      for (const fn of go) fn();
    },
    onRequest: (request: Request): Request => {
      if (user !== null) sent.set(request, { copy: request.clone(), epoch: state.epoch });
      return request;
    },
    onResponse: async (response: Response, request: Request, opts: { fetch?: typeof fetch }): Promise<Response> => {
      const held = sent.get(request);
      const send = opts.fetch;
      // Không giữ: đăng xuất, và lần hỏi /me ngay sau đăng nhập lại (no-store) vì giữ nó thì tự chờ chính mình.
      if (held === undefined || send === undefined || request.cache === "no-store") return response;
      if (request.url.endsWith("/auth/logout") || !(await answersLoginRequired(response))) return response;
      // Gửi trước lần đăng nhập lại gần nhất thì phiên đã có rồi, gửi lại luôn.
      if (held.epoch === state.epoch) {
        await new Promise<void>((resolve) => {
          waiters.push(resolve);
          if (!state.locked) set({ ...state, locked: true });
        });
      }
      return send(held.copy);
    },
  };
}

/** Cổng của cả tab; app/apiClient.ts gắn vào client sinh. */
export const sessionGate = createSessionGate(() => {
  leaveFor("/");
});
