// Định tuyến (React Router 8, chế độ khai báo; lựa chọn: docs/chon-cong-cu-console.md). Không dùng loader/action:
// dữ liệu do TanStack Query lấy trong từng màn. Màn có quyền có route tới nội dung; màn có thật mà người xem thiếu quyền
// hiện "Không có quyền"; đường không có thật rơi vào "không tìm thấy".
// Không truyền chuỗi lấy từ dữ liệu ngoài (API, URL) vào navigate hay <Link to> mà không kiểm là đường nội bộ.
import { Link, Navigate, Route, Routes } from "react-router";
import type { Grant } from "../api";
import { Button } from "@/components/ui/button";
import { EmptyBlock } from "../shared/khung";
import { BackToSettings, SettingsIndex } from "../shell/SettingsIndex";
import { homePath, menuItemFor, SETTINGS_PATH } from "./menu";
import { allowedScreens, canSee, type Screen } from "./nav";

export const TEXT_EMPTY_HOME = "Tài khoản này chưa được giao màn hình nào. Nhờ Chủ shop cấp quyền";
export const TEXT_NOT_FOUND = "Không có trang này, hoặc bạn chưa được cấp quyền xem";
export const TEXT_FORBIDDEN = "Không có quyền";

// HV13: trang mở đầu là Tổng quan nếu người dùng được thấy, không thì màn đầu tiên của menu.
function Home({ to }: { to: string | undefined }) {
  if (to !== undefined) return <Navigate to={to} replace />;
  return <EmptyBlock title={TEXT_EMPTY_HOME} />;
}

function NotFound() {
  return (
    <EmptyBlock
      title={TEXT_NOT_FOUND}
      action={
        <Button asChild variant="outline" size="sm">
          <Link to="/">Về trang đầu</Link>
        </Button>
      }
    />
  );
}

/** Màn có thật nhưng người xem thiếu quyền (API vẫn kiểm quyền thật; trang này chỉ nói rõ lý do). */
function Forbidden({ screen, first }: { screen: Screen; first: Screen | undefined }) {
  return (
    <EmptyBlock
      title={TEXT_FORBIDDEN}
      text={`Tài khoản của bạn không được xem ${screen.label}. Cần thì nhờ Chủ shop cấp quyền.`}
      {...(first === undefined
        ? {}
        : {
            action: (
              <Button asChild variant="outline" size="sm">
                <Link to={first.path}>Về trang {first.label}</Link>
              </Button>
            ),
          })}
    />
  );
}

export interface AppRoutesProps {
  screens: readonly Screen[];
  grants: readonly Grant[];
}

export function AppRoutes({ screens, grants }: AppRoutesProps) {
  const allowed = allowedScreens(screens, grants);
  const first = allowed.find((s) => s.hidden !== true && !s.path.includes(":"));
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
              <Forbidden screen={s} first={first} />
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
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
