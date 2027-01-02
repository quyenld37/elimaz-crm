// Mảnh nhỏ dùng ở nhiều phần của Chăm sóc khách: tên và SĐT, nhãn loại việc, nhãn kết quả.
import type { ReactNode, Ref } from "react";
import { Link } from "react-router";
import { cn } from "cn";
import { StatusBadge, displayPhone, type Hue } from "../../../shared/khung";
import { isMasked } from "../../../shared/phone";
import { KIND_TEXT, contactText } from "./careRules";
import type { CareContact, CareCustomer, CareKind, CareMethod, CareResult } from "../../../api";

const KIND_HUE: Readonly<Record<CareKind, Hue>> = {
  unhappy: "red",
  returned: "orange",
  ask: "sky",
  second: "violet",
  winback: "violet",
  vip: "violet",
  sell: "violet",
  other: "gray",
};
export const KindBadge = ({ kind }: { kind: CareKind }) => (
  <StatusBadge hue={KIND_HUE[kind]}>{KIND_TEXT[kind]}</StatusBadge>
);

const CONTACT_HUE: Readonly<Record<CareContact, Hue>> = {
  reached: "green",
  no_answer: "amber",
  callback: "sky",
  wrong_number: "gray",
  declined: "gray",
};
export const ContactBadge = ({ contact, method }: { contact: CareContact; method: CareMethod }) => (
  <StatusBadge hue={CONTACT_HUE[contact]}>{contactText(contact, method)}</StatusBadge>
);

export function Phone({ c }: { c: CareCustomer }) {
  if (c.phone === undefined) return <span className="text-foreground-mid">Chưa có SĐT</span>;
  const text = <span className="tabular-nums">{displayPhone(c.phone)}</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2">
      {isMasked(c.phone) ? (
        text
      ) : (
        <a href={`tel:${c.phone}`} className="text-primary-strong hover:underline max-md:py-1">
          {text}
        </a>
      )}
      {c.wrongPhone === true && <span className="text-xs text-st-red-fg">SĐT sai</span>}
    </span>
  );
}

/** Tên và SĐT một dòng danh sách; `link`: bấm tên mở hồ sơ, tab chăm sóc. */
export function CustomerCell({ c, link }: { c: CareCustomer; link: boolean }) {
  return (
    <div className="min-w-0">
      {link ? (
        <Link to={`/khach?khach=${c.id}&the=cham-soc`} className="line-clamp-2 font-semibold hover:underline">
          {c.name}
        </Link>
      ) : (
        <span className="line-clamp-2 font-semibold">{c.name}</span>
      )}
      <Phone c={c} />
    </div>
  );
}

/** Phản hồi của khách, không hài lòng thì chữ đỏ. */
export function Reason({ r }: { r: CareResult }) {
  if (r.reasonName === undefined) return null;
  return <span className={r.happy === false ? "text-st-red-fg" : undefined}>{r.reasonName}</span>;
}

/** Khung cuộn của bảng trong các tab Chăm sóc; `stale`: đang tải trang mới, bảng cũ mờ đi. */
export function ListScroll({
  ref,
  stale,
  children,
}: {
  ref: Ref<HTMLDivElement>;
  stale: boolean;
  children: ReactNode;
}) {
  return (
    <div
      ref={ref}
      className={cn(
        "min-h-0 flex-1 transition-opacity md:overflow-y-auto [&_[data-slot=table-container]]:overflow-visible",
        stale && "pointer-events-none opacity-50",
      )}
    >
      {children}
    </div>
  );
}
