// Mảnh dùng chung của các màn kiểm kho, mở sổ, hàng hoàn cũ: chân hộp xác nhận, gộp lần gọi chậm, nhận biết điện thoại.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, EmptyState, ErrorState, LoadingState } from "../../ui";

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
      <Button
        variant={props.danger === true ? "danger" : "primary"}
        loading={props.pending}
        loadingLabel="Đang gửi"
        onClick={props.onConfirm}
      >
        {props.label}
      </Button>
    </>
  );
}

/** Trạng thái tải, lỗi, chưa có kho của màn chọn kho (Kiểm kho, Mở sổ): một chỗ, hai màn dùng lại. */
export function WarehouseGate(props: {
  loading: boolean;
  error: Error | null;
  /** Đã có kho để làm việc. */
  hasWarehouse: boolean;
  onRetry: () => void;
  emptyTitle: string;
  emptyText: string;
}) {
  const failed = props.error !== null;
  return (
    <>
      <LoadingState active={props.loading && !failed} label="Đang tải danh sách kho" kind="lines" />
      {props.error !== null && <ErrorState error={props.error} onRetry={props.onRetry} />}
      {!props.loading && !failed && !props.hasWarehouse && (
        <EmptyState title={props.emptyTitle} text={props.emptyText} />
      )}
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

const PHONE_QUERY = "(max-width: 759px)";

/** true khi cửa sổ hẹp dưới 760 px (điện thoại): màn đổi bảng thành thẻ, chuyển nút phụ vào ⋯. Không có matchMedia → false. */
export function usePhone(): boolean {
  const [phone, setPhone] = useState(
    () => typeof window.matchMedia === "function" && window.matchMedia(PHONE_QUERY).matches,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return undefined;
    const m = window.matchMedia(PHONE_QUERY);
    const on = () => {
      setPhone(m.matches);
    };
    on();
    m.addEventListener("change", on);
    return () => {
      m.removeEventListener("change", on);
    };
  }, []);
  return phone;
}
