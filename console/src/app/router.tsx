// Định tuyến (React Router 8, chế độ khai báo; lựa chọn: docs/chon-cong-cu-console.md). Không dùng loader/action:
// dữ liệu do TanStack Query lấy trong từng màn. Màn có quyền có route tới nội dung; màn có thật mà người xem thiếu quyền
// hiện NoAccess; đường không có thật rơi vào "không tìm thấy".
// Không truyền chuỗi lấy từ dữ liệu ngoài (API, URL) vào navigate hay <Link to> mà không kiểm là đường nội bộ.
import type { ReactNode } from "react";
import { Navigate, Route, Routes } from "react-router";
import type { Grant } from "../api";
import { DeadEnd, EmptyBlock, NoAccess } from "../shared/khung";
import { BackToSettings, SettingsIndex } from "../shell/SettingsIndex";
import { homePath, menuItemFor, SETTINGS_PATH } from "./menu";
import { canSee, type Screen } from "./nav";
import { ACCOUNT_PATH } from "./session";

export const TEXT_EMPTY_HOME = "Tài khoản này chưa được giao màn hình nào. Nhờ Chủ shop cấp quyền";
export const TEXT_NOT_FOUND = "Không có trang này, hoặc bạn chưa được cấp quyền xem";

// HV13: trang mở đầu là Tổng quan nếu người dùng được thấy, không thì màn đầu tiên của menu.
function Home({ to }: { to: string | undefined }) {
  if (to !== undefined) return <Navigate to={to} replace />;
  return <EmptyBlock title={TEXT_EMPTY_HOME} />;
}

export interface AppRoutesProps {
  screens: readonly Screen[];
  grants: readonly Grant[];
  /** Màn Sửa thông tin tài khoản; chỉ có khi đăng nhập bằng mật khẩu. */
  account?: ReactNode;
}

export function AppRoutes({ screens, grants, account }: AppRoutesProps) {
  return (
    <Routes>
      <Route index element={<Home to={homePath(screens, grants)} />} />
      <Route path={SETTINGS_PATH} element={<SettingsIndex screens={screens} grants={grants} />} />
      {screens.map((s) => (
        <Route
          key={s.path}
          path={s.path}
          element={
            !canSee(grants, s) ? (
              <NoAccess />
            ) : menuItemFor(s) === "settings" ? (
              <>
                <BackToSettings />
                {s.element}
              </>
            ) : (
              s.element
            )
          }
        />
      ))}
      {account !== undefined && <Route path={ACCOUNT_PATH} element={account} />}
      <Route path="*" element={<DeadEnd title={TEXT_NOT_FOUND} link="Về trang đầu" />} />
    </Routes>
  );
}
