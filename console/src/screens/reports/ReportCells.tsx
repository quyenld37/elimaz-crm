// Ô của bảng báo cáo: số (âm thì chữ đỏ), tên và mã sản phẩm.
import { Link } from "react-router";
import { cn } from "cn";
import { formatCount, Money } from "../../shared/khung";

export function AmountCell({ value }: { value: number }) {
  return <Money value={value} {...(value < 0 ? { className: "text-destructive" } : {})} />;
}

export function CountCell({ value }: { value: number }) {
  return <span className={cn(value < 0 && "text-destructive")}>{formatCount(value)}</span>;
}

/** Tên và mã sản phẩm; `to` là đường mở sản phẩm, không có thì chỉ hiện chữ. */
export function ProductCell({ name, sku, to }: { name: string; sku: string; to: string | undefined }) {
  const text = <span className="line-clamp-3 font-semibold break-words">{name}</span>;
  return (
    <span className="flex flex-col">
      {to === undefined ? (
        text
      ) : (
        <Link to={to} className="text-primary-strong hover:underline">
          {text}
        </Link>
      )}
      <span className="text-xs break-all text-foreground-mid tabular-nums">{sku}</span>
    </span>
  );
}
