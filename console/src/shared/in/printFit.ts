// Đo từng phiếu có vừa khổ giấy không, trên chính bản dựng sẽ đem in: mẫu shop sửa được, tên hàng dài ngắn khác nhau nên
// không đếm số món.
import { useEffect, useState } from "react";
import { printDoc, type PrintKey, type PrintKind, type Values } from "./printTemplates";

export const PX_PER_MM = 96 / 25.4;
/** Sai số làm tròn khi đo. */
const SLACK_PX = 2;
/** Đo không xong trong chừng này thì thôi, để nút In không kẹt. */
const LIMIT_MS = 5000;

/** vua: trọn trong một tờ. dai: sang tờ sau, không mất chữ. cat: có phần bị cắt, không in ra. */
export type Fit = "vua" | "dai" | "cat";
/** Khổ → kết quả từng phiếu, cùng thứ tự với `values`. Khổ không đo được thì không có. */
export type Fits = Partial<Record<PrintKey, readonly Fit[]>>;

/** Đo trước fitFrame: fitFrame thu nhỏ khung. */
export function sheetFits(f: HTMLIFrameElement, page: string): Fit[] {
  const doc = f.contentDocument;
  const win = doc?.defaultView;
  if (doc === null || win === null || win === undefined) return [];
  const tall = page === "cuon" ? Infinity : parseInt(page.split(" ")[1] ?? "", 10) * PX_PER_MM;
  const cut = (el: HTMLElement) =>
    (el.scrollWidth > el.clientWidth + SLACK_PX || el.scrollHeight > el.clientHeight + SLACK_PX) &&
    win.getComputedStyle(el).overflow === "hidden";
  return [...doc.querySelectorAll<HTMLElement>(".to")].map((sheet) => {
    if (cut(sheet) || [...sheet.querySelectorAll<HTMLElement>("*:not(svg, svg *)")].some(cut)) return "cat";
    return sheet.offsetHeight > tall + SLACK_PX ? "dai" : "vua";
  });
}

function measure(html: string, page: string, signal: AbortSignal): Promise<Fit[]> {
  return new Promise((done) => {
    const f = document.createElement("iframe");
    const end = (r: Fit[]) => {
      f.remove();
      done(r);
    };
    signal.addEventListener("abort", () => {
      end([]);
    });
    f.setAttribute("sandbox", "allow-same-origin");
    f.setAttribute("aria-hidden", "true");
    f.title = "Đo bản in";
    f.tabIndex = -1;
    // Ngoài màn hình chứ không ẩn hẳn: khung ẩn không có kích thước nên không đo được.
    f.style.cssText = "position:fixed;top:0;left:-200vw;width:900px;height:100vh;pointer-events:none";
    f.addEventListener("load", () => {
      try {
        end(sheetFits(f, page));
      } catch {
        end([]);
      }
    });
    f.srcdoc = html;
    document.body.append(f);
  });
}

const SPLIT = "\u0000";

/** undefined: đang đo. Lỗi hay quá lâu thì trả phần đo được, nơi gọi không báo gì cho khổ thiếu. */
export function useFits(kinds: readonly PrintKind[], values: readonly Values[]): Fits | undefined {
  const [found, setFound] = useState<{ of: string; list: readonly Fit[][] } | null>(null);
  // Mỗi phiếu một tờ, một bản: tờ thứ i là phiếu thứ i. Chuỗi này đổi thì mới đo lại.
  const of = kinds.flatMap((k) => [k.page, printDoc({ ...k, perSheet: 1, copies: 1 }, values)]).join(SPLIT);
  useEffect(() => {
    if (of === "") return;
    const stop = new AbortController();
    const timer = setTimeout(() => {
      stop.abort();
    }, LIMIT_MS);
    let live = true;
    const run = async () => {
      const parts = of.split(SPLIT);
      const list: Fit[][] = [];
      for (let i = 0; i + 1 < parts.length && !stop.signal.aborted; i += 2) {
        list.push(await measure(parts[i + 1] ?? "", parts[i] ?? "", stop.signal));
      }
      clearTimeout(timer);
      if (live) setFound({ of, list });
    };
    void run();
    return () => {
      live = false;
      clearTimeout(timer);
      stop.abort();
    };
  }, [of]);
  if (found?.of !== of) return undefined;
  const fits: Fits = {};
  kinds.forEach((k, i) => {
    const r = found.list[i];
    if (r !== undefined && r.length > 0) fits[k.key] = r;
  });
  return fits;
}
