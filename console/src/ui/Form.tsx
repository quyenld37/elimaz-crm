// Khung form (Task 634; mockup bộ component mục 2 "Lỗi ngay ô nhập", mục 9 bước 4, HV26). Ô của ui/ báo lỗi khi rời
// ô; trong <Form>, bấm Lưu cũng làm mọi ô hiện lỗi của mình. Còn ô lỗi thì không gọi `onSubmit`: focus và cuộn tới ô
// lỗi đầu tiên (thứ tự trên trang), báo "Còn N ô cần sửa" ở đầu form; số đó tự giảm khi sửa, hết lỗi thì câu báo tắt.
// Ô bị khóa không tính. Đang lưu (`busy`) thì bấm Lưu không gửi lại.
// Lỗi máy chủ truyền vào `error` của ô cũng tính là ô cần sửa: màn phải xóa lỗi đó khi người dùng sửa ô, không thì
// không gửi lại được. Không đặt <Form> trong Dialog/FormDialog (hai hộp đó đã có <form> riêng; form lồng form sai HTML).
// Số "Còn N ô" đếm lại sau mỗi lần Form vẽ lại (state ô nằm ở màn chứa Form); bấm Lưu luôn đếm lại từ trang.
import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type SyntheticEvent,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import { Notice } from "./Notice";

const SubmittedContext = createContext(false);

/** Ô nằm trong một <Form> đã bấm Lưu ít nhất một lần: hiện lỗi dù chưa rời ô. */
export function useFormSubmitted(): boolean {
  return useContext(SubmittedContext);
}

const INVALID = '[aria-invalid="true"]:not(:disabled)';

export interface FormProps {
  /** Chỉ gọi khi không còn ô lỗi. */
  onSubmit: () => void;
  busy?: boolean;
  "aria-label": string;
  className?: string;
  children: ReactNode;
}

export function Form({ onSubmit, busy = false, "aria-label": label, className, children }: FormProps) {
  const [submitted, setSubmitted] = useState(false);
  const [bad, setBad] = useState(0);
  const ref = useRef<HTMLFormElement>(null);

  // Sau mỗi lần vẽ (đã bấm Lưu): đếm lại ô lỗi để câu báo khớp với trang. Không có danh sách phụ thuộc vì ô con đổi
  // lỗi không đổi state của Form; chỉ đặt lại khi số khác, nên dừng sau tối đa một lần vẽ thêm.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- cố ý chạy sau mỗi lần vẽ (xem trên)
  useLayoutEffect(() => {
    if (!submitted || ref.current === null) return;
    const n = ref.current.querySelectorAll(INVALID).length;
    if (n !== bad) setBad(n);
  });

  function submit(e: SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    flushSync(() => {
      setSubmitted(true);
    });
    const invalid = ref.current?.querySelectorAll<HTMLElement>(INVALID) ?? [];
    const first = invalid[0];
    if (first !== undefined) {
      setBad(invalid.length);
      first.focus();
      // jsdom không có scrollIntoView.
      if (typeof first.scrollIntoView === "function") first.scrollIntoView({ block: "center" });
      return;
    }
    setBad(0);
    onSubmit();
  }

  return (
    <form ref={ref} aria-label={label} className={className} noValidate onSubmit={submit}>
      {submitted && bad > 0 && <Notice tone="err">{`Còn ${String(bad)} ô cần sửa. Đã cuộn tới ô đầu tiên.`}</Notice>}
      <SubmittedContext.Provider value={submitted}>{children}</SubmittedContext.Provider>
    </form>
  );
}
