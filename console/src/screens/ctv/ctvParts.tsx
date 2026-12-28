// Mảnh nhỏ các popup, bảng của màn CTV dùng chung.
import type { ReactNode } from "react";
import type { Affiliate, AffiliateTier } from "../../api";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "cn";
import { INPUT } from "../../shared/khung";
import { OPEN_TIERS, TIER_TEXT } from "./ctvRules";

/** Dải tên và mã CTV ở đầu thân popup. */
export function WhoBox({ a }: { a: Affiliate }) {
  return (
    <div className="rounded-lg bg-muted px-3 py-2">
      <span className="font-semibold">{a.fullName}</span>
      <span className="text-foreground-mid tabular-nums"> · {a.code ?? "Chưa có mã"}</span>
    </div>
  );
}

/** Ô chọn nhóm CTV; `children`: mục thêm ở cuối (vd. nhóm đang khóa). */
export function TierSelect({
  id,
  label = "Nhóm",
  className = INPUT,
  value,
  disabled,
  onChange,
  children,
}: {
  id: string;
  label?: string;
  /** Chiều cao ô. */
  className?: string;
  value: AffiliateTier;
  disabled: boolean;
  onChange: (tier: (typeof OPEN_TIERS)[number]) => void;
  children?: ReactNode;
}) {
  return (
    <Field className="gap-1.5">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Select
        value={value}
        disabled={disabled}
        onValueChange={(v) => {
          const hit = OPEN_TIERS.find((t) => t === v);
          if (hit !== undefined) onChange(hit);
        }}
      >
        <SelectTrigger id={id} className={`w-full ${className}`}>
          <SelectValue placeholder="Chọn nhóm" />
        </SelectTrigger>
        <SelectContent>
          {OPEN_TIERS.map((t) => (
            <SelectItem key={t} value={t}>
              {TIER_TEXT[t]}
            </SelectItem>
          ))}
          {children}
        </SelectContent>
      </Select>
    </Field>
  );
}

/** Nút chữ trong dòng để mở dòng đó (bàn phím cũng mở được). */
export function OpenLink({
  id,
  onOpen,
  className,
  children,
}: {
  id: string;
  onOpen: (id: string) => void;
  className: string;
  children: ReactNode;
}) {
  return (
    <Button
      variant="link"
      className={cn("h-auto p-0", className)}
      onClick={() => {
        onOpen(id);
      }}
    >
      {children}
    </Button>
  );
}

/** Khung xương của khung to: dải số ở trên, thân ở dưới. */
export function DialogSkeleton() {
  return (
    <div className="flex flex-col gap-4" role="status" aria-label="Đang tải">
      <Skeleton className="h-24 rounded-xl" />
      <Skeleton className="h-80 rounded-xl" />
    </div>
  );
}
