// Khung xem trước bản in, cũng chính là thứ đem in; hình tờ giấy. Dùng ở hộp In của Đơn hàng và màn Mẫu in.
import { useLayoutEffect, useRef, type RefObject } from "react";
import { cn } from "cn";
import { PX_PER_MM, sheetFits } from "./printFit";
import { printDoc, type PrintKind, type Values } from "./printTemplates";

export const zoomFor = (f: HTMLIFrameElement, widthMm: number) =>
  Math.min(1, f.clientWidth / (widthMm * PX_PER_MM + 24)).toFixed(3);

/** Thu nhỏ cho vừa khung; giấy cuộn thì đặt chiều dài trang bằng nội dung. Gọi khi khung tải xong, trước khi in. */
export function fitFrame(f: HTMLIFrameElement, kind: PrintKind) {
  const doc = f.contentDocument;
  if (doc === null) return;
  const style = doc.createElement("style");
  let css = `@media screen{body{zoom:${zoomFor(f, kind.width)}}}`;
  // Giấy cuộn: mỗi phiếu một trang dài đúng bằng nội dung của nó.
  if (kind.page === "cuon") {
    [...doc.querySelectorAll<HTMLElement>(".to")].forEach((el, i) => {
      const n = String(i);
      const tall = String(Math.ceil(el.offsetHeight / PX_PER_MM) + 2);
      el.style.setProperty("page", `p${n}`);
      css += `@page p${n}{size:${String(kind.width)}mm ${tall}mm;margin:0}`;
    });
  }
  style.textContent = css;
  doc.head.append(style);
}

/** Khung xem trước, cũng chính là thứ đem in (`printFrame`). sandbox không cho chạy mã trong mẫu. */
export function PrintPreview({
  kind,
  values,
  frame,
  className,
  title = "Xem trước bản in",
  onOver,
}: {
  kind: PrintKind;
  values: readonly Values[];
  frame?: RefObject<HTMLIFrameElement | null>;
  className?: string;
  title?: string;
  /** Gọi mỗi lần vẽ xong: nội dung có tràn khổ giấy không. */
  onOver?: (over: boolean) => void;
}) {
  const own = useRef<HTMLIFrameElement>(null);
  const ref = frame ?? own;
  const top = useRef(0);
  const html = printDoc(kind, values);
  // Khung sắp tải lại vì nội dung đổi: nhớ chỗ đang cuộn tới.
  useLayoutEffect(() => {
    top.current = ref.current?.contentWindow?.scrollY ?? 0;
  }, [html, ref]);
  return (
    <iframe
      ref={ref}
      title={title}
      sandbox="allow-same-origin allow-modals"
      srcDoc={html}
      className={cn("h-[65dvh] min-h-96 w-full rounded-lg border lg:h-[calc(100dvh-13.5rem)]", className)}
      onLoad={(e) => {
        onOver?.(sheetFits(e.currentTarget, kind.page).some((x) => x !== "vua"));
        fitFrame(e.currentTarget, kind);
        e.currentTarget.contentWindow?.scrollTo(0, top.current);
      }}
    />
  );
}

export const printFrame = (f: HTMLIFrameElement | null) => {
  f?.contentWindow?.focus();
  f?.contentWindow?.print();
};

/** In ngay không qua bản xem trước: khung nằm ngoài màn hình, tải xong là mở hộp in của trình duyệt. Đổi `n` là in lần nữa. */
export function PrintNow({ n, kind, html }: { n: number; kind: PrintKind; html: string }) {
  return (
    <iframe
      key={n}
      title="Bản in"
      aria-hidden
      tabIndex={-1}
      sandbox="allow-same-origin allow-modals"
      srcDoc={html}
      // Ngoài màn hình chứ không ẩn hẳn: khung ẩn không có kích thước nên không đo được chiều dài giấy cuộn.
      className="pointer-events-none fixed top-0 left-[-2000px] h-screen w-[900px]"
      onLoad={(e) => {
        fitFrame(e.currentTarget, kind);
        printFrame(e.currentTarget);
      }}
    />
  );
}

/** Hình tờ giấy vẽ đúng tỷ lệ giữa các khổ, để chọn bằng mắt. */
export function Paper({ kind }: { kind: PrintKind }) {
  // Giấy cuộn không có chiều dài cố định: vẽ một phiếu thường gặp.
  const [w = 80, h = 150] = kind.page === "cuon" ? [] : kind.page.split(" ").map((x) => parseInt(x, 10));
  const bill = (n: number) => (
    <span key={n} className="flex min-h-0 flex-col gap-0.5 p-1">
      <span className="h-0.5 w-2/3 bg-current" />
      <span className="h-0.5 bg-current opacity-50" />
      <span className="min-h-0 flex-1 bg-current opacity-15" />
    </span>
  );
  return (
    <span className="flex h-14 items-center justify-center" aria-hidden>
      <span
        className={cn(
          "grid rounded-xs border border-current bg-background",
          kind.perSheet === 4 && "grid-cols-2 grid-rows-2",
        )}
        style={{ width: w * 0.18, height: h * 0.18 }}
      >
        {Array.from({ length: kind.perSheet }, (_, n) => bill(n))}
      </span>
    </span>
  );
}
