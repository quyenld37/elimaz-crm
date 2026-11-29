// Ô giờ có câu lỗi tại ô, dùng cho "Nhắc tôi lúc…" và "Gọi lại lúc" (Task 176). Từ Task 603 là DateTimeField của ui/
// (giờ Việt Nam, nhãn, lỗi dưới ô); giữ chữ ký cũ để các hộp thoại gọi không đổi.
import { DateTimeField } from "../../../ui";

export interface TimeFieldProps {
  label: string;
  value: string;
  /** Câu lỗi tại ô; null khi không lỗi. */
  error: string | null;
  onChange: (v: string) => void;
}

export function TimeField({ label, value, error, onChange }: TimeFieldProps) {
  return <DateTimeField label={label} value={value} onChange={onChange} {...(error === null ? {} : { error })} />;
}
