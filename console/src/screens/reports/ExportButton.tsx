// Nút "Xuất Excel" và thông báo của nó (Task 239, M6-16; hành vi (b), chủ shop chốt thay 27/11/2026): nút chỉ hiện khi
// /api/v1/me có report.export phạm vi toàn shop (máy chủ vẫn kiểm: 403 export_forbidden); bấm là tạo lần chạy nền,
// thông báo "Đang tạo tệp, xem ở Tệp xuất" có nút "Mở Tệp xuất"; tệp xong hiện "Tệp … đã sẵn sàng — Tải về".
import { Button } from "../../ui";
import { RunNotice } from "./RunNotice";
import { useReportAccess } from "./reportAccess";
import type { ExportRun } from "./useRunNotice";

/** Đường tới màn Tệp xuất (Task 241). */
export const EXPORTS_PATH = "/bao-cao/tep-xuat";

export function ExportButton({ exp, disabled = false }: { exp: ExportRun; disabled?: boolean }) {
  const access = useReportAccess();
  if (!access.canExport) return null;
  return (
    <Button disabled={disabled || exp.pending} onClick={exp.start}>
      Xuất Excel
    </Button>
  );
}

export function ExportNotice({ exp }: { exp: ExportRun }) {
  switch (exp.stage) {
    case "waiting":
      return (
        <RunNotice
          text="Đang tạo tệp, xem ở Tệp xuất"
          action={
            <Button size="sm" to={EXPORTS_PATH}>
              Mở Tệp xuất
            </Button>
          }
        />
      );
    case "ready":
      return (
        <>
          <RunNotice
            text={`Tệp ${exp.title} đã sẵn sàng —`}
            action={
              <Button size="sm" onClick={exp.download}>
                Tải về
              </Button>
            }
          />
          {exp.downloadError !== null && <p className="field-err">{exp.downloadError}</p>}
        </>
      );
    case "failed":
    case "error":
      return <RunNotice tone="err" text={exp.message ?? "Không tạo được tệp."} />;
    default:
      return null;
  }
}
