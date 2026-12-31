// Hộp Xem số đầy đủ (plan docs/plan/ctv.md việc 3). Số CCCD, mã số thuế, số tài khoản đầy đủ chỉ nằm trong state của hộp
// này: gọi bằng lệnh ghi (không qua TanStack Query), đóng hộp, đổi tab, đóng hồ sơ hay hết 60 giây là mất.
import { revealAffiliatePayoutProfile } from "../../api";
import { unwrap } from "../../app/errors";
import { RevealPopup } from "../../shared/khung";

export function RevealDialog({ id, name, onClose }: { id: string; name: string; onClose: () => void }) {
  return (
    <RevealPopup
      title="Xem số đầy đủ"
      confirm="Xem đầy đủ"
      head={name}
      hint="Số CCCD, mã số thuế, số tài khoản hiện trong 60 giây rồi tự đóng. Đóng hộp là mất, không lưu trên máy."
      load={(key, signal) =>
        unwrap(revealAffiliatePayoutProfile({ path: { id }, headers: { "Idempotency-Key": key }, signal }))
      }
      rows={(x) => [
        { label: "Số CCCD", value: x.idNumber, big: true },
        { label: "Mã số thuế", value: x.taxCode, big: true },
        { label: "Ngân hàng", value: x.bankName },
        { label: "Số tài khoản", value: x.bankAccount, big: true },
        { label: "Chủ tài khoản", value: x.accountHolder },
      ]}
      onClose={onClose}
    />
  );
}
