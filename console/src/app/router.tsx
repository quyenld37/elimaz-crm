// Định tuyến (React Router 8, chế độ khai báo; lựa chọn: docs/chon-cong-cu-console.md). Không dùng loader/action:
// dữ liệu do TanStack Query lấy trong từng màn. Màn có quyền có route tới nội dung; màn có thật mà người xem thiếu quyền
// hiện NoAccess; đường không có thật rơi vào "không tìm thấy".
// Không truyền chuỗi lấy từ dữ liệu ngoài (API, URL) vào navigate hay <Link to> mà không kiểm là đường nội bộ.
import { Link, Navigate, Route, Routes } from "react-router";
import type { Grant } from "../api";
import { Button } from "@/components/ui/button";
import { EmptyBlock, NoAccess } from "../shared/khung";
import { DangLamLai } from "../shell/DangLamLai";
import { homePath, SETTINGS_PATH } from "./menu";
import { canSee, type Screen } from "./nav";

export const TEXT_EMPTY_HOME = "Tài khoản này chưa được giao màn hình nào. Nhờ Chủ shop cấp quyền";
export const TEXT_NOT_FOUND = "Không có trang này, hoặc bạn chưa được cấp quyền xem";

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

export interface AppRoutesProps {
  screens: readonly Screen[];
  grants: readonly Grant[];
}

export function AppRoutes({ screens, grants }: AppRoutesProps) {
  return (
    <Routes>
      <Route index element={<Home to={homePath(screens, grants)} />} />
      {/* Trang Tất cả cài đặt làm lại ở Task 735 (kế hoạch bước 4 mục 4). */}
      <Route path={SETTINGS_PATH} element={<DangLamLai />} />
      {screens.map((s) => (
        <Route key={s.path} path={s.path} element={canSee(grants, s) ? s.element : <NoAccess />} />
      ))}
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
