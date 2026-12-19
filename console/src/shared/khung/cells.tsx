// Mảnh nhỏ chống dữ liệu khó của giao diện mới (Task 716, luật CSS chống dữ liệu khó trong tệp yêu cầu 18/12): chữ một
// dòng cắt "…" và hiện đủ khi rê chuột; tên tối đa 2 dòng; chuỗi dài không dấu cách ngắt giữa chữ; tiền, mã, SĐT không
// xuống dòng và chữ số đều cột; ảnh thu nhỏ có ảnh thay thế; nhãn +N. Chỗ cố ý cắt mang `data-cat-chu` để máy dò vỡ
// (qa/do-vo.ts) biết là cố ý.
import { useState, type ReactNode } from "react";
import { ImageOff } from "lucide-react";
import { Badge, badgeVariants } from "@/components/ui/badge";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { cn } from "cn";
import { formatCount, formatMoney, maskPhone } from "./format";

/** Chữ đúng một dòng: dài thì "…"; xem đủ khi rê chuột hoặc bấm, chạm (xem CutText). Dùng trong ô bảng, cột trái, thẻ. */
export function OneLine({ text, className }: { text: string; className?: string }) {
  return <CutText text={text} className={cn("block min-w-0 truncate", className)} />;
}

/** Tên sản phẩm, tên khách: tối đa `lines` dòng (mặc định 2), chuỗi không dấu cách ngắt giữa chữ; xem đủ như OneLine. */
export function Clamp({ text, lines = 2, className }: { text: string; lines?: 2 | 3; className?: string }) {
  return (
    <CutText
      text={text}
      className={cn("block min-w-0 wrap-anywhere", lines === 2 ? "line-clamp-2" : "line-clamp-3", className)}
    />
  );
}

// Nút, liên kết, mục chọn, dòng mở được của ListDetail (`data-row`): cú bấm thuộc về chúng (chữ trong đó vẫn xem đủ
// khi rê chuột; dòng mở ra chi tiết có chữ đủ).
const CONTROL = "a, button, label, [role=button], [role=option], [role=menuitem], [role=tab], [role=link], [data-row]";

/**
 * Chữ cố ý cắt (`data-cat-chu`): rê chuột hiện đủ (title); bấm, chạm vào chữ đang thật sự bị cắt thì ô nổi hiện đủ, cú
 * bấm không đi tiếp (luật chủ shop: không gì chỉ hiện khi rê chuột). Chữ đủ, hoặc nằm trong nút, liên kết: cú bấm đi
 * tiếp như thường.
 */
function CutText({
  text,
  className,
  mono,
  always,
  children,
}: {
  text: string;
  className: string;
  mono?: boolean;
  /** Mở ô nổi cả khi chữ hiện không bị cắt (nhãn "+N": `text` là các mục bị ẩn, `children` là chữ hiện). */
  always?: boolean;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <span
          data-cat-chu=""
          title={text}
          className={className}
          onClick={(e) => {
            const el = e.currentTarget;
            const cut = always === true || el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight;
            if (!cut || el.parentElement?.closest(CONTROL) != null) return;
            e.stopPropagation();
            setOpen(true);
          }}
        >
          {children ?? text}
        </span>
      </PopoverAnchor>
      <PopoverContent
        align="start"
        className={cn(
          "w-auto max-w-[min(20rem,90vw)] text-sm wrap-anywhere whitespace-pre-line select-all",
          mono === true && "font-mono",
        )}
      >
        {text}
      </PopoverContent>
    </Popover>
  );
}

/** Chữ dài nhiều dòng hiện đủ (địa chỉ, ghi chú nhiều đoạn): giữ xuống dòng của người gõ, chuỗi dài ngắt giữa chữ. */
export function LongText({ text, className }: { text: string; className?: string }) {
  return <span className={cn("block min-w-0 whitespace-pre-line wrap-anywhere", className)}>{text}</span>;
}

const NUM = "font-mono whitespace-nowrap tabular-nums";

/** Tiền đồng: không xuống dòng, chữ số đều cột; âm (hoàn) màu đỏ. */
export function Money({ value, className }: { value: number; className?: string }) {
  return <span className={cn(NUM, value < 0 && "text-destructive", className)}>{formatMoney(value)}</span>;
}

/** Số đếm có dấu chấm nghìn, chữ số đều cột. */
export function Num({ value, className }: { value: number; className?: string }) {
  return <span className={cn(NUM, className)}>{formatCount(value)}</span>;
}

/** Mã (mã đơn, mã vận đơn, SKU): một dòng, không ngắt. `cut`: ô hẹp (cột bảng, dòng có nhãn bên cạnh) thì dài cắt
 *  "…"; xem đủ như OneLine. */
export function Code({ children, className, cut }: { children: string; className?: string; cut?: boolean }) {
  if (cut === true) return <CutText mono text={children} className={cn(NUM, "block min-w-0 truncate", className)} />;
  return <span className={cn(NUM, className)}>{children}</span>;
}

/** SĐT đã che giữa (máy chủ trả bản che; số đủ chỉ hiện ở chỗ được phép). */
export function Phone({ value, className }: { value: string; className?: string }) {
  return <span className={cn(NUM, className)}>{maskPhone(value)}</span>;
}

const THUMB = { sm: "size-8", md: "size-10", lg: "size-16" } as const;

/** Ảnh thu nhỏ vuông: ảnh dọc, ngang đều cắt giữa cho đầy ô; không có ảnh hoặc ảnh lỗi thì hiện ô xám có biểu tượng. */
export function Thumb({ src, alt, size = "md" }: { src?: string | null; alt: string; size?: keyof typeof THUMB }) {
  const [broken, setBroken] = useState(false);
  const box = cn("shrink-0 overflow-hidden rounded-md border bg-muted", THUMB[size]);
  if (src === undefined || src === null || src === "" || broken) {
    return (
      <span role="img" aria-label={`${alt} (chưa có ảnh)`} className={cn(box, "grid place-items-center")}>
        <ImageOff className="size-4 text-muted-foreground" />
      </span>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      className={cn(box, "object-cover")}
      onError={() => {
        setBroken(true);
      }}
    />
  );
}

/** Nhãn "+N" cho phần còn lại của một danh sách (món, nhãn khách); rê chuột hoặc bấm, chạm hiện các mục bị ẩn. */
export function MoreTag({ hidden }: { hidden: readonly string[] }) {
  if (hidden.length === 0) return null;
  return (
    <CutText
      always
      text={hidden.join(", ")}
      className={cn(badgeVariants({ variant: "secondary" }), "shrink-0 font-mono tabular-nums")}
    >
      +{formatCount(hidden.length)}
    </CutText>
  );
}

/** Nhãn của khách, đơn: hiện tối đa `max` nhãn (mỗi nhãn dài cắt "…"), phần còn lại gộp thành +N; chật thì xuống dòng,
 *  không bao giờ bóp nhãn hay tràn. */
export function TagLine({ tags, max = 3, className }: { tags: readonly string[]; max?: number; className?: string }) {
  const shown = tags.slice(0, max);
  return (
    <span className={cn("flex min-w-0 flex-wrap items-center gap-1", className)}>
      {shown.map((t, i) => (
        // Nhãn có thể trùng chữ (dữ liệu nhập tay): key theo vị trí, danh sách chỉ để đọc.
        <Badge key={i} variant="outline" className="max-w-40">
          <CutText text={t} className="truncate" />
        </Badge>
      ))}
      <MoreTag hidden={tags.slice(max)} />
    </span>
  );
}

/** Món đầu + "+N món khác" trên một dòng (cột Sản phẩm của bảng đơn). */
export function FirstAndMore({ first, rest }: { first: string; rest: readonly string[] }) {
  return (
    <span className="flex min-w-0 items-baseline gap-1">
      <OneLine text={first} />
      {rest.length > 0 && (
        <CutText always text={rest.join(", ")} className="shrink-0 text-muted-foreground tabular-nums">
          +{formatCount(rest.length)}
        </CutText>
      )}
    </span>
  );
}

/** Ô "tên + dòng phụ" (tên khách + SĐT, sản phẩm + mã): dòng chính cắt "…", dòng phụ chữ nhỏ. */
export function TwoRow({ main, sub, className }: { main: ReactNode; sub?: ReactNode; className?: string }) {
  return (
    <span className={cn("flex min-w-0 flex-col leading-tight", className)}>
      <span className="min-w-0 font-medium">{main}</span>
      {sub !== undefined && <span className="min-w-0 text-xs text-muted-foreground">{sub}</span>}
    </span>
  );
}
