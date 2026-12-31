// Hộp xem số đầy đủ (CCCD, số tài khoản): gọi bằng lệnh ghi có nhật ký, số chỉ nằm trong state của hộp,
// đóng hộp hay hết 60 giây là mất, không vào bộ nhớ đệm của TanStack Query.
import { useEffect, useState, type ReactNode } from "react";
import { Copy, Eye } from "lucide-react";
import { toast } from "sonner";
import { ApiError } from "../../app/errors";
import { useAbortOnUnmount, useWriteAction } from "../../app/idempotency";
import { Button } from "@/components/ui/button";
import { Popup, PopupBody, PopupError, PopupFooter } from "./Popup";

const SHOW_MS = 60_000;

export interface RevealRow {
  label: string;
  value: string;
  /** Số cần đọc kỹ: chữ to, đậm. */
  big?: boolean;
}

export function RevealPopup<T>({
  title,
  confirm,
  head,
  hint,
  load,
  rows,
  copy,
  onClose,
}: {
  title: string;
  /** Chữ trên nút xem, cũng dùng trong câu nhắc bấm lại. */
  confirm: string;
  /** Đang xem của ai: tên, mã đơn. */
  head: ReactNode;
  hint: string;
  load: (key: string, signal: AbortSignal) => Promise<T>;
  rows: (data: T) => readonly RevealRow[];
  /** Có thì thêm nút sao chép một số. */
  copy?: (data: T) => { label: string; value: string; done: string };
  onClose: () => void;
}) {
  const [shown, setShown] = useState<{ data: T; until: number } | null>(null);
  const [left, setLeft] = useState(SHOW_MS);
  const abort = useAbortOnUnmount();
  // Hộp đóng giữa chừng thì hủy luôn yêu cầu: câu trả lời không được đọc.
  const reveal = useWriteAction((key: string) => load(key, abort.current.signal));

  // So với giờ thật mỗi giây: máy ngủ rồi mở lại cũng đóng ngay.
  const until = shown?.until;
  useEffect(() => {
    if (until === undefined) return;
    const t = setInterval(() => {
      const rest = until - Date.now();
      if (rest <= 0) onClose();
      else setLeft(rest);
    }, 1000);
    return () => {
      clearInterval(t);
    };
  }, [until, onClose]);

  const show = async () => {
    const signal = abort.current.signal;
    const r = await reveal.run(undefined);
    if (!r.ok || signal.aborted) return;
    setLeft(SHOW_MS);
    setShown({ data: r.data, until: Date.now() + SHOW_MS });
  };

  // Lần trước máy chủ đã trả nhưng mạng rớt: số không gửi lại lần hai, phải xem bằng lần mới.
  const lost = reveal.error instanceof ApiError && reveal.error.code === "already_processed";
  const message = lost ? `Mạng rớt giữa chừng, chưa nhận được số. Bấm ${confirm} lần nữa.` : reveal.message;
  const copied = shown === null ? undefined : copy?.(shown.data);

  return (
    <Popup
      icon={Eye}
      tone="warning"
      title={title}
      text="Thao tác được ghi nhật ký: ai xem, xem lúc nào"
      busy={reveal.pending}
      onClose={onClose}
    >
      <PopupBody className="gap-3">
        <div className="rounded-lg bg-muted px-3 py-2 font-semibold break-words">{head}</div>
        {shown === null ? (
          <p className="text-foreground-mid">{hint}</p>
        ) : (
          <>
            <dl className="grid grid-cols-[max-content_minmax(0,1fr)] items-baseline gap-x-4 gap-y-2.5">
              {rows(shown.data).map((x) => (
                <div key={x.label} className="contents">
                  <dt className="text-small text-foreground-mid">{x.label}</dt>
                  <dd className={x.big === true ? "text-base font-semibold break-all tabular-nums" : "break-words"}>
                    {x.value}
                  </dd>
                </div>
              ))}
            </dl>
            {copied !== undefined && (
              <Button
                variant="outline"
                className="h-9 self-start max-md:h-11"
                onClick={() =>
                  void navigator.clipboard.writeText(copied.value).then(
                    () => toast.success(copied.done),
                    () => toast.error("Trình duyệt không cho sao chép"),
                  )
                }
              >
                <Copy /> {copied.label}
              </Button>
            )}
            <p className="text-small text-foreground-mid tabular-nums">Tự đóng sau {Math.ceil(left / 1000)} giây.</p>
          </>
        )}
        {message !== null && <PopupError>{message}</PopupError>}
      </PopupBody>
      {shown === null ? (
        <PopupFooter
          confirm={confirm}
          icon={Eye}
          busy={reveal.pending}
          onCancel={onClose}
          onConfirm={() => void show()}
        />
      ) : (
        <PopupFooter cancel="Đóng" onCancel={onClose} />
      )}
    </Popup>
  );
}
