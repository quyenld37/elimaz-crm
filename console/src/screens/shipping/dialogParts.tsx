// Phần chung của các hộp thoại trong khối Vận chuyển sau khi gửi (Task 134): chân hộp (Đóng + nút chính mờ khi còn lý
// do), dòng lý do mờ và câu lỗi của lần ghi cuối.
import { Button } from "../../ui";

/** Chân hộp: "Đóng" và nút chính; why khác null thì nút mờ, lý do ở title. */
export function DialogActions(props: {
  label: string;
  danger?: boolean;
  why: string | null;
  pending: boolean;
  onSubmit: () => void;
  onClose: () => void;
}) {
  return (
    <>
      <Button variant="text" onClick={props.onClose}>
        Đóng
      </Button>
      <Button
        variant={props.danger === true ? "danger" : "primary"}
        loading={props.pending}
        disabled={props.why !== null}
        title={props.why ?? undefined}
        onClick={props.onSubmit}
      >
        {props.label}
      </Button>
    </>
  );
}

/** Lý do nút chính đang mờ và câu lỗi của lần ghi cuối (nếu có). */
export function DialogNotes({ why, message }: { why: string | null; message: string | null }) {
  return (
    <>
      {why !== null && <p className="reason">{why}</p>}
      {message !== null && <div className="box box-err small">{message}</div>}
    </>
  );
}
