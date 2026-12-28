// Gốc của màn hình: lớp lấy dữ liệu (TanStack Query), định tuyến (React Router), khung điều hướng và băng báo.
// Một createRealtimeClient cho cả tab; báo hiệu changed tải lại đúng truy vấn đang mở của chủ đề, resync tải lại mọi
// truy vấn đang mở (src/app/queryClient.ts). Khung vẫn tải và hiện băng báo khi API tạm ngừng (ADR-34).
import { isOwner } from "../shared/khung";
import { QueryClientProvider, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Navigate, RouterProvider, createBrowserRouter, useLocation, useSearchParams } from "react-router";

type DataRouter = ReturnType<typeof createBrowserRouter>;
import { getMe } from "../api";
import { logout } from "../app/authApi";
import { onForbidden, unwrap } from "../app/errors";
import { useWriteAction } from "../app/idempotency";
import type { Screen } from "../app/nav";
import {
  createQueryClient,
  onRealtimeChanged,
  onRealtimeResync,
  queryKey,
  refreshLive,
  refreshOnReturn,
} from "../app/queryClient";
import { AppRoutes } from "../app/router";
import { SCREENS } from "../app/screens";
import { LOGIN_PATH, isLoginRequired, leaveFor, loginHref, safeNext, sessionGate, usesPassword } from "../app/session";
import { createRealtimeClient, type RealtimeState } from "../realtime/client";
import { failToast, useRouterLeaveBlock } from "../shared/khung";
import { LoginPage } from "../screens/dang-nhap/LoginPage";
import { ReloginDialog } from "../screens/dang-nhap/ReloginDialog";
import { AccountPage } from "../screens/tai-khoan/AccountPage";
import { watchApiLive } from "./apiHealth";
import { Banner } from "./Banner";
import { Layout } from "./Layout";
import { RealtimeStateContext } from "./realtimeState";

export interface AppProps {
  /** Thay QueryClient (test). */
  queryClient?: QueryClient;
  /** Thay danh sách màn (test). */
  screens?: readonly Screen[];
}

export function App({ queryClient, screens = SCREENS }: AppProps) {
  const [qc] = useState(() => queryClient ?? createQueryClient());
  const router = useBrowserRouter(screens);
  return <QueryClientProvider client={qc}>{router !== null && <RouterProvider router={router} />}</QueryClientProvider>;
}

// Router dạng dữ liệu: useUnsavedGuard cần useBlocker, không chạy trong BrowserRouter. Không dùng loader.
// Task 606: router sống đúng khoảng subscribe..unsubscribe của useSyncExternalStore, nên dispose() khi unmount và
// StrictMode (đăng ký, hủy, đăng ký lại) mỗi lần tạo một router mới rồi dọn đúng nó, không để lại listener popstate.
// Khung đầu tiên chưa có router.
function useBrowserRouter(screens: readonly Screen[]): DataRouter | null {
  const [store] = useState(() => {
    let router: DataRouter | null = null;
    return {
      get: () => router,
      subscribe: (notify: () => void) => {
        const r = createBrowserRouter([{ path: "*", element: <Root screens={screens} /> }]);
        router = r;
        notify();
        return () => {
          router = null;
          r.dispose();
        };
      },
    };
  });
  return useSyncExternalStore(store.subscribe, store.get, () => null);
}

const ME = queryKey("identity.me");
const useMe = () => useQuery({ queryKey: ME, queryFn: () => unwrap(getMe()) });

// Trang đăng nhập đứng ngoài vỏ app. Rẽ ở đây, không khai route riêng: Routes bên trong vỏ phải khớp từ gốc.
function Root({ screens }: { screens: readonly Screen[] }) {
  const { pathname } = useLocation();
  return pathname === LOGIN_PATH ? <LoginRoute screens={screens} /> : <Shell screens={screens} />;
}

// Trang đăng nhập chỉ có khi máy chủ dùng đăng nhập mật khẩu (app/session.ts); kiểu hiện tại thì đường này như mọi
// đường lạ trong vỏ app.
function LoginRoute({ screens }: { screens: readonly Screen[] }) {
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const me = useMe();
  if (isLoginRequired(me.error)) {
    return <LoginPage onDone={() => void qc.resetQueries({ queryKey: ME })} />;
  }
  if (me.data !== undefined && usesPassword(me.data)) return <Navigate to={safeNext(params.get("ve"))} replace />;
  return me.isPending ? null : <Shell screens={screens} />;
}

/** Đăng xuất: xong (hay phiên vốn đã hết) thì xóa dữ liệu đã tải và nạp lại trang đăng nhập. */
function useSignOut() {
  const qc = useQueryClient();
  const write = useWriteAction((key) => logout(key));
  return async () => {
    const r = await write.run(undefined);
    if (!r.ok && !isLoginRequired(r.error)) {
      failToast("Chưa đăng xuất được", r.error);
      return;
    }
    sessionGate.signedOut();
    qc.clear();
    leaveFor(LOGIN_PATH);
  };
}

// Back có thể lôi nguyên trang cũ từ bộ nhớ của trình duyệt (bfcache), còn đủ dữ liệu của người đã đăng xuất.
function reloadRestored(e: PageTransitionEvent) {
  if (e.persisted) window.location.reload();
}

function Shell({ screens }: { screens: readonly Screen[] }) {
  const qc = useQueryClient();
  const { pathname, search } = useLocation();
  const [realtime, setRealtime] = useState<RealtimeState | null>(null);
  const [apiDown, setApiDown] = useState(false);
  useRouterLeaveBlock();
  const me = useMe();
  const gate = useSyncExternalStore(sessionGate.subscribe, sessionGate.snapshot);
  const signOut = useSignOut();
  const password = me.data !== undefined && usesPassword(me.data);
  const userId = me.data?.userId;

  useEffect(() => {
    if (!password || userId === undefined) return;
    sessionGate.signedIn(userId);
    window.addEventListener("pageshow", reloadRestored);
    return () => {
      window.removeEventListener("pageshow", reloadRestored);
    };
  }, [password, userId]);

  // gate.epoch: đăng nhập lại xong thì nối lại kênh báo hiệu (nó dừng hẳn khi nhận 401).
  useEffect(() => {
    const rt = createRealtimeClient({
      url: "/api/v1/stream",
      onState: (state) => {
        setRealtime(state);
        // Đăng nhập mật khẩu: hỏi lại /me, nhận 401 thì cổng mở hộp đăng nhập lại.
        const now = qc.getQueryData<object>(ME);
        if (state === "session_expired" && now !== undefined && usesPassword(now)) {
          void qc.invalidateQueries({ queryKey: ME });
        }
      },
      onResync: () => {
        onRealtimeResync(qc);
      },
      onTick: () => {
        refreshLive(qc);
      },
      onChanged: (e) => {
        onRealtimeChanged(qc, e);
      },
    });
    const stopReturn = refreshOnReturn(qc);
    const stopHealth = watchApiLive({ onChange: setApiDown });
    // Lệnh bị 403: quyền vừa đổi, đọc lại để menu và nút theo quyền mới.
    const stopForbidden = onForbidden(() => {
      void qc.invalidateQueries({ queryKey: ME });
    });
    return () => {
      stopForbidden();
      stopReturn();
      rt.close();
      stopHealth();
    };
  }, [qc, gate.epoch]);

  if (me.data === undefined && isLoginRequired(me.error)) return <Navigate to={loginHref(pathname, search)} replace />;

  const grants = me.data?.grants ?? [];
  return (
    <RealtimeStateContext value={realtime}>
      <Layout
        screens={screens}
        grants={grants}
        owner={me.data === undefined ? undefined : isOwner(me.data)}
        email={me.data?.email ?? ""}
        name={me.data?.displayName ?? ""}
        role={me.data?.roleName ?? ""}
        {...(password ? { onSignOut: () => void signOut() } : {})}
        loading={me.data === undefined}
        banner={
          <Banner
            realtime={password && realtime === "session_expired" ? null : realtime}
            apiDown={apiDown}
            onRefresh={() => {
              onRealtimeResync(qc);
            }}
          />
        }
      >
        {/* Chưa đọc được /api/v1/me (đang tải, API tạm ngừng, phiên hết hạn): không định tuyến với quyền rỗng, vì sẽ báo
          nhầm "chưa được giao màn hình" hay "không tìm thấy"; băng báo nói lý do. */}
        {me.data !== undefined && (
          <AppRoutes screens={screens} grants={grants} {...(password ? { account: <AccountPage /> } : {})} />
        )}
      </Layout>
      {gate.locked && <ReloginDialog />}
    </RealtimeStateContext>
  );
}
