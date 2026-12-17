// Bộ lọc của danh sách hội thoại (mockup hộp chat mới ux-1612, chủ shop chốt 17/12): hàng 1 là ô tìm (tên, SĐT, nội dung)
// và nút phễu mở Popover shadcn gồm Tài khoản kênh, Trạng thái, Người phụ trách, Nhãn, Bỏ lọc (số trên nút = số lọc đang
// bật; bộ lọc đang bật hiện thành thẻ có × dưới ô tìm). Hàng 2 là chip lọc nhanh cuộn ngang: Mọi tin, Chưa đọc n, Của
// tôi, Tin nhắn, Bình luận, Chưa nhận. "Khách chưa trả lời" là chip trên thanh trên (C8).
// Chữ tìm gửi sau khi ngừng gõ 300 ms (SearchField của src/ui).
import { useState } from "react";
import type { ChannelAccount, ConversationCounts, ConversationTag, StaffMember } from "../../api";
import { FunnelIcon } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button, FilterBar, Select, ShadButton, ToggleChip, type FilterChip } from "../../ui";
import {
  DEFAULT_FILTERS,
  KIND_OPTIONS,
  STATUS_OPTIONS,
  accountChip,
  isDefault,
  searchable,
  unreadText,
  type InboxFilters,
} from "./inboxRules";

/** Giá trị "mọi tài khoản" của ô chọn (ô chọn không nhận chuỗi rỗng). */
const ALL_PAGES = "*";

export interface FiltersProps {
  value: InboxFilters;
  onChange: (f: InboxFilters) => void;
  tags: readonly ConversationTag[];
  /** Nhân viên khác để chọn (rỗng khi người xem không có quyền xem danh sách nhân viên). */
  staff: readonly StaffMember[];
  /** Tổng hội thoại chưa đọc (ghi cạnh nhãn "Chưa đọc"); chưa biết thì không ghi số. */
  unreadTotal?: number | undefined;
  /** Tài khoản kênh để chọn ở ô "Mọi Page ▾" (rỗng: ô chỉ còn bộ lọc phụ). */
  accounts: readonly ChannelAccount[];
  counts: ConversationCounts | undefined;
}

/** Số bộ lọc nằm trong nút Lọc đang khác mặc định (trạng thái, người phụ trách, nhãn, loại tin). */
function panelChips(v: InboxFilters, tags: readonly ConversationTag[], staff: readonly StaffMember[]): FilterChip[] {
  const chips: FilterChip[] = [];
  if (v.status !== DEFAULT_FILTERS.status) {
    chips.push({ key: "status", label: STATUS_OPTIONS.find(([k]) => k === v.status)?.[1] ?? v.status });
  }
  // "Của tôi", "Chưa nhận" đã có nhãn lọc nhanh riêng, không lặp thành thẻ.
  if (v.assignee !== "" && v.assignee !== "me" && v.assignee !== "none") {
    chips.push({ key: "assignee", label: staff.find((u) => u.id === v.assignee)?.displayName ?? "Nhân viên" });
  }
  if (v.tag !== "") chips.push({ key: "tag", label: tags.find((t) => t.id === v.tag)?.name ?? "Nhãn" });
  if (v.kind !== "all") chips.push({ key: "kind", label: KIND_OPTIONS.find(([k]) => k === v.kind)?.[1] ?? v.kind });
  return chips;
}

export function Filters({ value, onChange, tags, staff, unreadTotal, accounts, counts }: FiltersProps) {
  // Ô tìm theo URL: bỏ lọc hay quay lại trang có q khác thì dựng lại ô với chữ mới.
  // Chỉ dựng lại khi URL đổi sang chữ khác chữ ô đã gửi (cập nhật URL có thể đến chậm hơn lần gõ).
  const [sentQ, setSentQ] = useState(value.q);
  const [seenQ, setSeenQ] = useState(value.q);
  const [gen, setGen] = useState(0);
  if (seenQ !== value.q) {
    setSeenQ(value.q);
    if (sentQ !== value.q) {
      setSentQ(value.q);
      setGen(gen + 1);
    }
  }
  const set = (p: Partial<InboxFilters>) => {
    onChange({ ...value, ...p });
  };
  const chips = panelChips(value, tags, staff);
  const quickAll = !value.unread && value.assignee !== "me" && value.assignee !== "none" && !value.followUp;
  const short = value.q.trim() !== "" && !searchable(value.q);
  const clearChip = (key: string) => {
    if (key === "status") set({ status: DEFAULT_FILTERS.status });
    else if (key === "assignee") set({ assignee: "" });
    else if (key === "tag") set({ tag: "" });
    else if (key === "kind") set({ kind: "all" });
  };
  const pageUnread = (id: string) => counts?.byPage.find((c) => c.pageId === id)?.unread ?? 0;
  const pageLabel = (a: ChannelAccount) => {
    const parts = [a.name];
    const chip = accountChip(a);
    if (chip !== null) parts.push(chip.text);
    const n = pageUnread(a.id);
    if (n > 0) parts.push(`${unreadText(n)} chưa đọc`);
    return parts.join(" · ");
  };
  const active = chips.length + (value.page === "" ? 0 : 1);
  const quick = (label: string, on: boolean, next: Partial<InboxFilters>, n?: number) => (
    <ToggleChip
      key={label}
      pressed={on}
      onClick={() => {
        set(next);
      }}
    >
      {label}
      {n !== undefined && n > 0 && <span className="tabular-nums">{unreadText(n)}</span>}
    </ToggleChip>
  );
  const notMine = value.assignee === "me" || value.assignee === "none" ? "" : value.assignee;
  return (
    <div className="grid gap-2">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <FilterBar
            key={gen}
            search={{
              label: "Tìm theo tên, SĐT hoặc nội dung",
              placeholder: "Tìm tên, SĐT, nội dung",
              defaultValue: value.q,
              onSearch: (q) => {
                setSentQ(q);
                if (value.q !== q) set({ q });
              },
            }}
            chips={chips}
            onRemoveChip={clearChip}
          />
        </div>
        <Popover>
          <PopoverTrigger asChild>
            <ShadButton
              variant="outline"
              size="icon-lg"
              className="relative size-10 shrink-0 border-rule"
              aria-label={active > 0 ? `Bộ lọc, đang bật ${String(active)}` : "Bộ lọc"}
            >
              <FunnelIcon aria-hidden="true" />
              {active > 0 && (
                <span className="absolute -top-1.5 -right-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-semibold text-paper">
                  {String(active)}
                </span>
              )}
            </ShadButton>
          </PopoverTrigger>
          <PopoverContent align="end" className="grid w-80 gap-3">
            {accounts.length > 0 && (
              <Select
                label="Tài khoản kênh"
                value={value.page === "" ? ALL_PAGES : value.page}
                options={[
                  { value: ALL_PAGES, label: "Mọi tài khoản" },
                  ...accounts.map((a) => ({ value: a.id, label: pageLabel(a) })),
                ]}
                onChange={(v) => {
                  set({ page: v === ALL_PAGES ? "" : v });
                }}
              />
            )}
            <Select
              label="Trạng thái"
              value={value.status}
              options={STATUS_OPTIONS.map(([k, label]) => ({ value: k, label }))}
              onChange={(v) => {
                const st = STATUS_OPTIONS.find(([k]) => k === v);
                if (st !== undefined) set({ status: st[0] });
              }}
            />
            <Select
              label="Người phụ trách"
              placeholder="Mọi người"
              value={value.assignee}
              options={[
                { value: "me", label: "Của tôi" },
                { value: "none", label: "Chưa ai nhận" },
                ...staff.map((u) => ({ value: u.id, label: u.displayName })),
              ]}
              onChange={(v) => {
                set({ assignee: v });
              }}
            />
            <Select
              label="Nhãn"
              placeholder="Mọi nhãn"
              value={value.tag}
              options={tags.map((t) => ({ value: t.id, label: t.name }))}
              onChange={(v) => {
                set({ tag: v });
              }}
            />
            {!isDefault(value) && (
              <Button
                variant="text"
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
      <div
        className="flex gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        role="group"
        aria-label="Lọc nhanh"
      >
        {quick("Mọi tin", quickAll && value.kind === "all", {
          unread: false,
          followUp: false,
          kind: "all",
          assignee: notMine,
        })}
        {quick("Chưa đọc", value.unread, { unread: !value.unread }, unreadTotal)}
        {quick("Của tôi", value.assignee === "me", { assignee: value.assignee === "me" ? "" : "me" })}
        {quick("Tin nhắn", value.kind === "inbox", { kind: value.kind === "inbox" ? "all" : "inbox" })}
        {quick("Bình luận", value.kind === "comment", { kind: value.kind === "comment" ? "all" : "comment" })}
        {quick("Chưa nhận", value.assignee === "none", { assignee: value.assignee === "none" ? "" : "none" })}
      </div>
    </div>
  );
}
