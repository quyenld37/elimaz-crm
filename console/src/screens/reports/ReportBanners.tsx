// Thanh trạng thái chung của báo cáo tồn (Task 241, M6-18; mockup ton-kho.html trạng thái D, tong-quan.html trạng thái G):
// đang tải, lỗi tải (Thử lại), chạy nền (mời mở Tệp xuất), lần chạy nền hỏng; và nút "Tải lại".
import { Button, ErrorState, LoadingState, Notice } from "../../ui";
import { EXPORTS_PATH } from "./ExportButton";
import { RunNotice } from "./RunNotice";
import type { ReportState } from "./useReport";

export const TEXT_BACKGROUND = "Báo cáo nặng, đang chạy nền. Sẽ báo khi xong.";

type Status = Pick<ReportState<{ status: string }>, "phase" | "message" | "reload"> &
  Partial<Pick<ReportState<{ status: string }>, "retryRun">>;

export function ReloadButton({ rep, disabled = false }: { rep: Status; disabled?: boolean }) {
  return (
    <Button
      variant="text"
      disabled={disabled || rep.phase === "loading" || rep.phase === "background"}
      onClick={rep.reload}
    >
      Tải lại
    </Button>
  );
}

export function ReportBanners({ rep, failedHint }: { rep: Status; failedHint: string }) {
  switch (rep.phase) {
    case "loading":
      return <LoadingState active label="Đang tải số liệu…" kind="lines" rows={3} />;
    case "error":
      return <ErrorState message={rep.message ?? undefined} title="Không tải được báo cáo." onRetry={rep.reload} />;
    case "background":
      return (
        <>
          <RunNotice
            text={TEXT_BACKGROUND}
            action={
              <Button size="sm" to={EXPORTS_PATH}>
                Tệp xuất
              </Button>
            }
          />
          {/* Không tạo được lần chạy nền (mất mạng, bận): nói rõ và cho gửi lại cùng khóa chống trùng. */}
          {rep.message !== null && rep.retryRun !== undefined && (
            <Notice tone="err" title={rep.message} action={{ label: "Thử lại", onClick: rep.retryRun }} />
          )}
        </>
      );
    case "failed":
      return (
        <Notice tone="err" title={rep.message ?? undefined}>
          {failedHint}
        </Notice>
      );
    default:
      return null;
  }
}
