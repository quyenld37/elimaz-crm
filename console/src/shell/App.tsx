// Gốc của màn hình: lớp lấy dữ liệu (TanStack Query), định tuyến (React Router), khung điều hướng và băng báo.
// Một createRealtimeClient cho cả tab; báo hiệu changed tải lại đúng truy vấn đang mở của chủ đề, resync tải lại mọi
// truy vấn đang mở (src/app/queryClient.ts). Khung vẫn tải và hiện băng báo khi API tạm ngừng (ADR-34).
import { isOwner } from "../shared/khung";
import { QueryClientProvider, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useState, useSyncExternalStore } from "react";
import { RouterProvider, createBrowserRouter } from "react-router";

type DataRouter = ReturnType<typeof createBrowserRouter>;
import { getMe } from "../api";
import { onForbidden, unwrap } from "../app/errors";
import type { Screen } from "../app/nav";
import { createQueryClient, onRealtimeChanged, onRealtimeResync, queryKey } from "../app/queryClient";
import { AppRoutes } from "../app/router";
import { SCREENS } from "../app/screens";
import { createRealtimeClient, type RealtimeState } from "../realtime/client";
import { useRouterLeaveBlock } from "../shared/khung";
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
        const r = createBrowserRouter([{ path: "*", element: <Shell screens={screens} /> }]);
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

function Shell({ screens }: { screens: readonly Screen[] }) {
  const qc = useQueryClient();
  const [realtime, setRealtime] = useState<RealtimeState | null>(null);
  const [apiDown, setApiDown] = useState(false);
  useRouterLeaveBlock();
  const me = useQuery({ queryKey: queryKey("identity.me"), queryFn: () => unwrap(getMe()) });

  useEffect(() => {
    const rt = createRealtimeClient({
      url: "/api/v1/stream",
      onState: setRealtime,
      onResync: () => {
        onRealtimeResync(qc);
      },
      onChanged: (e) => {
        onRealtimeChanged(qc, e);
      },
    });
    const stopHealth = watchApiLive({ onChange: setApiDown });
    // Lệnh bị 403: quyền vừa đổi, đọc lại để menu và nút theo quyền mới.
    const stopForbidden = onForbidden(() => {
      void qc.invalidateQueries({ queryKey: queryKey("identity.me") });
    });
    return () => {
      stopForbidden();
      rt.close();
      stopHealth();
    };
  }, [qc]);

  const grants = me.data?.grants ?? [];
  return (
    <RealtimeStateContext value={realtime}>
      <Layout
        screens={screens}
        grants={grants}
        owner={me.data === undefined ? undefined : isOwner(me.data)}
        email={me.data?.email ?? ""}
        {...(me.data === undefined ? {} : { userId: me.data.userId })}
        loading={me.data === undefined}
        banner={<Banner realtime={realtime} apiDown={apiDown} />}
      >
        {/* Chưa đọc được /api/v1/me (đang tải, API tạm ngừng, phiên hết hạn): không định tuyến với quyền rỗng, vì sẽ báo
          nhầm "chưa được giao màn hình" hay "không tìm thấy"; băng báo nói lý do. */}
        {me.data !== undefined && <AppRoutes screens={screens} grants={grants} />}
      </Layout>
    </RealtimeStateContext>
  );
}
