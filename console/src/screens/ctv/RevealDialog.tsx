// Hộp Xem số đầy đủ (plan docs/plan/ctv.md việc 3). Số CCCD, mã số thuế, số tài khoản đầy đủ chỉ nằm trong state của hộp
// này: gọi bằng lệnh ghi (không qua TanStack Query), đóng hộp, đổi tab, đóng hồ sơ hay hết 60 giây là mất.
import { useEffect, useState } from "react";
import { Eye } from "lucide-react";
import { revealAffiliatePayoutProfile } from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { useAbortOnUnmount, useWriteAction } from "../../app/idempotency";
import { Popup, PopupBody, PopupError, PopupFooter } from "../../shared/khung";

const SHOW_MS = 60_000;

interface Shown {
  idNumber: string;
  taxCode: string;
  bankAccount: string;
  bankName: string;
  accountHolder: string;
  until: number;
}

export function RevealDialog({ id, name, onClose }: { id: string; name: string; onClose: () => void }) {
  const [shown, setShown] = useState<Shown | null>(null);
  const [left, setLeft] = useState(SHOW_MS);
  const abort = useAbortOnUnmount();
  // Hộp đóng giữa chừng thì hủy luôn yêu cầu: câu trả lời không được đọc.
  const reveal = useWriteAction((key, target: string) =>
    unwrap(
      revealAffiliatePayoutProfile({
        path: { id: target },
        headers: { "Idempotency-Key": key },
        signal: abort.current.signal,
      }),
    ),
  );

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
    const r = await reveal.run(id);
    if (!r.ok || signal.aborted) return;
    const { idNumber, taxCode, bankAccount, bankName, accountHolder } = r.data;
    setLeft(SHOW_MS);
    setShown({ idNumber, taxCode, bankAccount, bankName, accountHolder, until: Date.now() + SHOW_MS });
  };

  // Lần trước máy chủ đã trả nhưng mạng rớt: số không gửi lại lần hai, phải xem bằng lần mới.
  const lost = reveal.error instanceof ApiError && reveal.error.code === "already_processed";
  const message = lost ? "Mạng rớt giữa chừng, chưa nhận được số. Bấm Xem đầy đủ lần nữa." : reveal.message;

  return (
    <Popup
      icon={Eye}
      tone="warning"
      title="Xem số đầy đủ"
      text="Thao tác được ghi nhật ký: ai xem, xem lúc nào"
      busy={reveal.pending}
      onClose={onClose}
    >
      <PopupBody className="gap-3">
        <div className="rounded-lg bg-muted px-3 py-2 font-semibold break-words">{name}</div>
        {shown === null ? (
          <p className="text-foreground-mid">
            Số CCCD, mã số thuế, số tài khoản hiện trong 60 giây rồi tự đóng. Đóng hộp là mất, không lưu trên máy.
          </p>
        ) : (
          <>
            <dl className="grid grid-cols-[max-content_minmax(0,1fr)] items-baseline gap-x-4 gap-y-2.5">
              {[
                { label: "Số CCCD", value: shown.idNumber, big: true },
                { label: "Mã số thuế", value: shown.taxCode, big: true },
                { label: "Ngân hàng", value: shown.bankName },
                { label: "Số tài khoản", value: shown.bankAccount, big: true },
                { label: "Chủ tài khoản", value: shown.accountHolder },
              ].map((x) => (
                <div key={x.label} className="contents">
                  <dt className="text-small text-foreground-mid">{x.label}</dt>
                  <dd className={x.big === true ? "text-base font-semibold break-all tabular-nums" : "break-words"}>
                    {x.value}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="text-small text-foreground-mid tabular-nums">Tự đóng sau {Math.ceil(left / 1000)} giây.</p>
          </>
        )}
        {message !== null && <PopupError>{message}</PopupError>}
      </PopupBody>
      {shown === null ? (
        <PopupFooter
          confirm="Xem đầy đủ"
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
