// Mảnh giao diện dùng chung của hai màn M7 (Kiểm kho mở sổ, Hàng hoàn của đơn cũ): hộp lỗi, hộp thử lại, chân hộp xác nhận.
import { useEffect, useRef, type ReactNode } from "react";
import { errorMessage } from "../../app/errors";
import { Button } from "../../ui";

export function ErrorBox(props: { error: unknown; text?: string }) {
  return (
    <div className="box box-err" role="alert">
      {props.text ?? errorMessage(props.error)}
    </div>
  );
}

/** Lỗi tải một danh sách: câu mở đầu, lý do của máy chủ, nút Thử lại. */
export function RetryBox(props: { title: string; error: unknown; onRetry: () => void }) {
  return (
    <div className="box box-err" role="alert">
      <b>{props.title}</b> <span>{errorMessage(props.error)}</span>
      <div className="row" style={{ marginTop: 8 }}>
        <Button variant="secondary" onClick={props.onRetry}>
          Thử lại
        </Button>
      </div>
    </div>
  );
}

/** Chân hộp xác nhận: "Quay lại" và nút chính. */
export function ConfirmFooter(props: {
  onBack: () => void;
  onConfirm: () => void;
  pending: boolean;
  label: ReactNode;
  danger?: boolean;
}) {
  return (
    <>
      <Button variant="secondary" onClick={props.onBack}>
        Quay lại
      </Button>
      <Button variant={props.danger === true ? "danger" : "primary"} disabled={props.pending} onClick={props.onConfirm}>
        {props.label}
      </Button>
    </>
  );
}

/** Chạy `fn` sau `ms` mili giây kể từ lần gọi cuối (gộp nhiều lần gọi nhanh thành một); hủy khi màn đóng. */
export function useLater(fn: () => void, ms: number): () => void {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const last = useRef(fn);
  useEffect(() => {
    last.current = fn;
  });
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );
  return () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      last.current();
    }, ms);
  };
}
