// Bộ lọc của danh sách hội thoại (Task 725; chức năng từ màn cũ 41cddb47 Filters): ô tìm (tên, SĐT, nội dung; gửi sau
// khi ngừng gõ 0,3 giây), nút phễu mở Popover gồm Tài khoản kênh, Trạng thái, Người phụ trách, Nhãn, Bỏ lọc (số trên nút
// là số lọc đang bật); hàng lọc nhanh cuộn ngang: Mọi tin, Chưa đọc n, Của tôi, Tin nhắn, Bình luận, Chưa nhận.
import { Filter, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ChannelAccount, ConversationCounts, ConversationTag, StaffMember } from "../../api";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Toggle } from "@/components/ui/toggle";
import {
  accountChip,
  DEFAULT_FILTERS,
  isDefault,
  searchable,
  STATUS_OPTIONS,
  unreadText,
  type InboxFilters,
} from "./inboxRules";

/** Ô chọn không nhận chuỗi rỗng: giá trị đứng thay "mọi …". */
const ALL = "*";
const SEARCH_MS = 300;

export interface FiltersProps {
  value: InboxFilters;
  onChange: (f: InboxFilters) => void;
  tags: readonly ConversationTag[];
  /** Nhân viên khác để chọn (rỗng khi người xem không có quyền xem danh sách nhân viên). */
  staff: readonly StaffMember[];
  unreadTotal?: number | undefined;
  accounts: readonly ChannelAccount[];
  counts: ConversationCounts | undefined;
}

function Pick(p: {
  id: string;
  label: string;
  value: string;
  options: readonly { value: string; label: string }[];
  onChange: (v: string) => void;
}) {
  return (
    <Field>
      <FieldLabel htmlFor={p.id}>{p.label}</FieldLabel>
      <Select value={p.value} onValueChange={p.onChange}>
        <SelectTrigger id={p.id} className="w-full min-w-0">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {p.options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

export function Filters({ value, onChange, tags, staff, unreadTotal, accounts, counts }: FiltersProps) {
  const [text, setText] = useState(value.q);
  // URL đổi sang chữ khác (Bỏ lọc, quay lại trang) thì ô theo; chữ đang gõ chưa gửi thì giữ.
  const [seen, setSeen] = useState(value.q);
  if (seen !== value.q) {
    setSeen(value.q);
    setText(value.q);
  }
  const latest = useRef({ value, onChange });
  useEffect(() => {
    latest.current = { value, onChange };
  });
  useEffect(() => {
    if (text === latest.current.value.q) return;
    const t = setTimeout(() => {
      latest.current.onChange({ ...latest.current.value, q: text });
    }, SEARCH_MS);
    return () => {
      clearTimeout(t);
    };
  }, [text]);

  const set = (p: Partial<InboxFilters>) => {
    onChange({ ...value, ...p });
  };
  const active =
    (value.page === "" ? 0 : 1) +
    (value.status === DEFAULT_FILTERS.status ? 0 : 1) +
    (value.assignee === "" || value.assignee === "me" || value.assignee === "none" ? 0 : 1) +
    (value.tag === "" ? 0 : 1);
  const short = value.q.trim() !== "" && !searchable(value.q);
  const pageUnread = (id: string) => counts?.byPage.find((c) => c.pageId === id)?.unread ?? 0;
  const pageLabel = (a: ChannelAccount) =>
    [a.name, accountChip(a), pageUnread(a.id) > 0 ? `${unreadText(pageUnread(a.id))} chưa đọc` : null]
      .filter((x) => x !== null)
      .join(" · ");
  const notMine = value.assignee === "me" || value.assignee === "none" ? "" : value.assignee;
  const quickAll = !value.unread && value.assignee !== "me" && value.assignee !== "none" && value.kind === "all";
  const quick = (label: string, on: boolean, next: Partial<InboxFilters>, n?: number) => (
    <Toggle
      key={label}
      variant="outline"
      size="sm"
      pressed={on}
      className="flex-none data-[state=on]:border-primary data-[state=on]:bg-primary-soft"
      onPressedChange={() => {
        set(next);
      }}
    >
      {label}
      {n !== undefined && n > 0 && <span className="tabular-nums">{unreadText(n)}</span>}
    </Toggle>
  );
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex min-w-0 items-center gap-2">
        <InputGroup className="h-ctl min-w-0 flex-1">
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput
            aria-label="Tìm theo tên, SĐT hoặc nội dung"
            placeholder="Tên khách, SĐT, nội dung"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
            }}
          />
        </InputGroup>
        <Popover>
          <PopoverTrigger asChild>
            <Button
              variant="outline"
              size="icon"
              className="relative size-ctl shrink-0"
              aria-label={active > 0 ? `Bộ lọc, đang bật ${String(active)}` : "Bộ lọc"}
            >
              <Filter />
              {active > 0 && (
                <span className="absolute -top-1.5 -right-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-2xs font-semibold text-primary-foreground">
                  {active}
                </span>
              )}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="flex w-80 flex-col gap-3">
            {accounts.length > 0 && (
              <Pick
                id="loc-trang"
                label="Tài khoản kênh"
                value={value.page === "" ? ALL : value.page}
                options={[
                  { value: ALL, label: "Mọi tài khoản" },
                  ...accounts.map((a) => ({ value: a.id, label: pageLabel(a) })),
                ]}
                onChange={(v) => {
                  set({ page: v === ALL ? "" : v });
                }}
              />
            )}
            <Pick
              id="loc-trang-thai"
              label="Trạng thái"
              value={value.status}
              options={STATUS_OPTIONS.map(([k, label]) => ({ value: k, label }))}
              onChange={(v) => {
                const st = STATUS_OPTIONS.find(([k]) => k === v);
                if (st !== undefined) set({ status: st[0] });
              }}
            />
            <Pick
              id="loc-nguoi"
              label="Người phụ trách"
              value={value.assignee === "" ? ALL : value.assignee}
              options={[
                { value: ALL, label: "Mọi người" },
                { value: "me", label: "Của tôi" },
                { value: "none", label: "Chưa ai nhận" },
                ...staff.map((u) => ({ value: u.id, label: u.displayName })),
              ]}
              onChange={(v) => {
                set({ assignee: v === ALL ? "" : v });
              }}
            />
            <Pick
              id="loc-nhan"
              label="Nhãn"
              value={value.tag === "" ? ALL : value.tag}
              options={[{ value: ALL, label: "Mọi nhãn" }, ...tags.map((t) => ({ value: t.id, label: t.name }))]}
              onChange={(v) => {
                set({ tag: v === ALL ? "" : v });
              }}
            />
            {!isDefault(value) && (
              <Button
                variant="ghost"
                onClick={() => {
                  onChange(DEFAULT_FILTERS);
                }}
              >
                Bỏ lọc
              </Button>
            )}
          </PopoverContent>
        </Popover>
      </div>
      {short && <p className="text-xs text-muted-foreground">Nhập từ 2 chữ của tên hoặc từ 4 số cuối SĐT.</p>}
      <div className="flex gap-1.5 overflow-x-auto [scrollbar-width:none]" role="group" aria-label="Lọc nhanh">
        {quick("Mọi tin", quickAll, { unread: false, followUp: false, kind: "all", assignee: notMine })}
        {quick("Chưa đọc", value.unread, { unread: !value.unread }, unreadTotal)}
        {quick("Của tôi", value.assignee === "me", { assignee: value.assignee === "me" ? "" : "me" })}
        {quick("Tin nhắn", value.kind === "inbox", { kind: value.kind === "inbox" ? "all" : "inbox" })}
        {quick("Bình luận", value.kind === "comment", { kind: value.kind === "comment" ? "all" : "comment" })}
        {quick("Chưa nhận", value.assignee === "none", { assignee: value.assignee === "none" ? "" : "none" })}
      </div>
    </div>
  );
}
