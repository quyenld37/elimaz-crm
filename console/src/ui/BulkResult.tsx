// Khung báo kết quả làm nhiều mục (Task 684; mockup docs/mockups/ux-1212 c-dong-goi): một dòng tóm tắt ("Đã xác nhận 2
// đơn. 1 đơn chưa làm được."), rồi từng mục chưa được: mã (bấm mở mục đó) và lý do. Mục `pending` là "chưa rõ kết
// quả" (máy chủ còn tra lại), đếm riêng. Màn tự cập nhật danh sách sau khi làm, nên khung không bảo người dùng tải lại.
// Khi nào không dùng: việc một mục (dùng toast hoặc Notice trong khung làm việc).
import { cn } from "./cn";
import { Button } from "./Button";

export interface BulkProblem {
  key: string;
  /** Mã hiện ra (mã đơn). */
  code: string;
  reason: string;
  /** Chưa rõ kết quả (máy chủ đang tra lại), không phải bị từ chối. */
  pending?: boolean;
  /** Lỗi chung của cả lần làm (không gắn một mục): mã không bấm được. */
  general?: boolean;
}

export interface BulkResultProps {
  /** Câu phần đã xong, vd. "Đã xác nhận 2 đơn."; null khi không mục nào xong. */
  done: string | null;
  /** Loại mục: "đơn". */
  noun: string;
  problems: readonly BulkProblem[];
  /** Bấm mã một mục: mở mục đó (khung làm việc). */
  onOpen?: (key: string) => void;
  onClose: () => void;
}

export function BulkResult({ done, noun, problems, onOpen, onClose }: BulkResultProps) {
  const failed = problems.filter((p) => p.pending !== true).length;
  const unsure = problems.length - failed;
  const summary = [
    done ?? "",
    failed > 0 ? `${String(failed)} ${noun} chưa làm được.` : "",
    unsure > 0 ? `${String(unsure)} ${noun} chưa rõ kết quả.` : "",
  ]
    .filter((x) => x !== "")
    .join(" ");
  return (
    <div
      className={cn(
        "ui-bres grid gap-2 rounded-box border border-rule px-4 py-3 text-base",
        problems.length === 0 ? "ui-bres-ok bg-success-soft" : "ui-bres-warn bg-warn-soft",
      )}
      role="status"
    >
      <div className="ui-bres-h flex flex-wrap items-center gap-2 [&>.ui-btn]:ml-auto">
        <b>{summary}</b>
        <Button size="sm" variant="text" onClick={onClose}>
          Đóng
        </Button>
      </div>
      {problems.length > 0 && (
        <ul className="ui-bres-list m-0 grid list-none gap-1 p-0">
          {problems.map((p) => (
            <li key={p.key} className="flex min-w-0 flex-wrap items-baseline gap-2 wrap-anywhere">
              {onOpen === undefined || p.general === true ? (
                <b className="num">{p.code}</b>
              ) : (
                <Button
                  size="sm"
                  variant="text"
                  onClick={() => {
                    onOpen(p.key);
                  }}
                >
                  {p.code}
                </Button>
              )}
              <span className="text-small">{p.reason}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
