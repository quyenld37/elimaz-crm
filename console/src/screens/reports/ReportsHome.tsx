// Cửa vào trang Báo cáo (HV21, Task 574): /bao-cao chuyển tới thẻ đầu tiên người xem có quyền (Đơn; người chỉ có quyền
// tồn kho thì Tồn và xuất nhập tồn). Chờ biết quyền (me) rồi mới chuyển, không đoán.
import { Navigate } from "react-router";
import { LoadingState } from "../../ui";
import { REPORT_TABS } from "./ReportsLayout";
import { useReportAccess } from "./reportAccess";

export function ReportsHome() {
  const access = useReportAccess();
  if (!access.known) return <LoadingState active label="Đang mở báo cáo" />;
  const first = REPORT_TABS.find((t) => access.can(t.permission));
  return <Navigate to={`/bao-cao/${first?.key ?? "don"}`} replace />;
}
