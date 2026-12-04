// Thanh "Chốt bảng kê" (kế hoạch M3 Task 137; mockup docs/mockups/m3/doi-soat-cod.html trạng thái C, D; HV31; TI05,
// TI07). Chốt cả bảng kê một lần, gửi version của bản đang xem (confirmCodStatement). 409 statement_changed: báo bên
// gọi (màn giữ nguyên số đang hiện tới khi người dùng bấm Tải lại), không tự gửi lại. Câu tóm tắt dùng tổng của mọi
// dòng do máy chủ tính (CodMatchTotal), không cộng ở màn.
import { confirmCodStatement, type CodMatchTotal, type CodStatement, type CodStatementConfirmed } from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { Button, Notice, confirm } from "../../ui";
import { headers } from "./codData";
import { confirmSummary, formatMoney, periodText, timeDay } from "./codRules";

interface ConfirmBody {
  id: string;
  version: number;
}

export interface ConfirmBarProps {
  statement: CodStatement;
  totals: readonly CodMatchTotal[];
  /** Màn đang giữ bản cũ sau 409 (khóa nút tới khi tải lại). */
  frozen: boolean;
  /** Gọi ngay trước khi gửi (bên gọi ghi lại bản đang xem). */
  onSubmit: () => void;
  onConflict: () => void;
  onConfirmed: (c: CodStatementConfirmed) => void;
}

/** Câu tóm tắt số tiền của lần chốt (dùng cho thanh dính đáy và hộp hỏi lại); số lấy từ tổng máy chủ, không cộng ở màn. */
function Summary({ totals }: { totals: readonly CodMatchTotal[] }) {
  const s = confirmSummary(totals);
  return (
    <>
      {`Ghi tiền về shop cho ${String(s.matched)} dòng khớp`}
      {s.mismatched > 0 && ` và ${String(s.mismatched)} dòng lệch theo số hãng thu`}
      {s.short > 0 && (
        <>
          {"; phần thiếu "}
          <span className="money">{formatMoney(s.short)}</span>
          {' vẫn mở và vào "Lệch đối soát"'}
        </>
      )}
      {". Tách phí hãng "}
      <span className="money">{formatMoney(s.fee)}</span>
      {". Dòng ngoài hệ thống, trùng không ghi."}
    </>
  );
}

export function ConfirmBar({ statement, totals, frozen, onSubmit, onConflict, onConfirmed }: ConfirmBarProps) {
  const write = useWriteAction((key, b: ConfirmBody) =>
    unwrap(confirmCodStatement({ path: { id: b.id }, body: { version: b.version }, headers: headers(key) })),
  );

  const submit = async () => {
    onSubmit();
    const r = await write.run({ id: statement.id, version: statement.version });
    if (r.ok) {
      onConfirmed(r.data);
      return;
    }
    if (r.error instanceof ApiError && r.error.code === "statement_changed") {
      write.reset();
      onConflict();
    }
  };

  // B9: hỏi lại một lần bằng hộp có tóm tắt số tiền; chốt xong không sửa được.
  const ask = async () => {
    const ok = await confirm({
      title: `Chốt bảng kê ${statement.carrierAccountName ?? ""}${statement.periodFrom === undefined ? "" : " " + periodText(statement)}?`,
      body: (
        <>
          <p>
            <Summary totals={totals} />
          </p>
          <p>Chốt xong không sửa được bảng kê này; phần lệch xử lý bằng bảng kê bù hoặc điều chỉnh COD.</p>
        </>
      ),
      confirmLabel: "Chốt bảng kê",
      cancelLabel: "Quay lại",
    });
    if (ok) await submit();
  };

  // B10: thanh dính đáy màn, luôn thấy câu tóm tắt và nút.
  return (
    <div className="confirm-bar">
      <div className="confirm-row">
        <p className="confirm-text small">
          <Summary totals={totals} />
        </p>
        <Button
          variant="primary"
          disabled={frozen}
          loading={write.pending}
          loadingLabel="Đang chốt…"
          onClick={() => {
            void ask();
          }}
        >
          Chốt bảng kê…
        </Button>
      </div>
      {write.message !== null && <Notice tone="err">{write.message}</Notice>}
    </div>
  );
}

/** Hộp "Đã chốt" sau khi chốt: giờ, người chốt, cảnh báo không chặn của máy chủ. */
export function ConfirmedBox({ result }: { result: CodStatementConfirmed }) {
  const st = result.statement;
  return (
    <Notice tone="ok" title="Đã chốt">
      {`${st.confirmedAt === undefined ? "" : timeDay(st.confirmedAt)}${
        st.confirmedBy === undefined ? "" : ` bởi ${st.confirmedBy.name}`
      }.`}
      {result.warnings.map((w) => (
        <span key={w}>{` Cảnh báo: ${w}; kiểm lại với hãng.`}</span>
      ))}
    </Notice>
  );
}
