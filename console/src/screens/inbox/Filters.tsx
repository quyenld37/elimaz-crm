// Bộ lọc của danh sách hội thoại (mockup inbox.html trạng thái A, B; HV06 đã sửa; Task 563; Task 621; ux-0312 C-c): MỘT hàng
// gồm ô tìm tên hoặc SĐT khách và ô "Mọi Page ▾" (PageColumn); không còn nút "Bộ lọc": Trạng thái, người phụ trách, nhãn, loại
// tin nằm cuối menu ▾ đó, bộ lọc đang bật hiện thành thẻ có × dưới hàng. Dưới là 4 nhãn lọc nhanh một dòng (Tất cả, Chưa đọc,
// Của tôi, Chưa nhận). "Khách chưa trả lời" là chip trên thanh trên (C8). "Bỏ lọc" nằm trong menu khi khác mặc định.
// Chữ tìm gửi sau khi ngừng gõ 300 ms (SearchField của src/ui).
import { useState } from "react";
import type { ChannelAccount, ConversationCounts, ConversationTag, StaffMember } from "../../api";
import { Button, Count, FilterBar, Select, type FilterChip } from "../../ui";
import { PageColumn } from "./PageColumn";
import { DEFAULT_FILTERS, KIND_OPTIONS, STATUS_OPTIONS, isDefault, searchable, type InboxFilters } from "./inboxRules";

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
  return (
    <div className="stack-sm">
      <FilterBar
        key={gen}
        search={{
          label: "Tìm theo tên hoặc SĐT khách",
          placeholder: "Tìm tên, 4 số cuối SĐT",
          defaultValue: value.q,
          onSearch: (q) => {
            setSentQ(q);
            if (value.q !== q) set({ q });
          },
        }}
        chips={chips}
        onRemoveChip={clearChip}
        extra={
          <PageColumn
            accounts={accounts}
            counts={counts}
            value={value.page}
            onChange={(page) => {
              set({ page });
            }}
            extraCount={chips.length}
            menuExtra={
              <div className="f-panel">
                <Select
                  label="Trạng thái"
                  value={value.status}
                  options={STATUS_OPTIONS.map(([k, label]) => ({ value: k, label }))}
                  onChange={(v) => {
                    const s = STATUS_OPTIONS.find(([k]) => k === v);
                    if (s !== undefined) set({ status: s[0] });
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
                <Select
                  label="Loại"
                  value={value.kind}
                  options={KIND_OPTIONS.map(([k, label]) => ({ value: k, label }))}
                  onChange={(v) => {
                    const k = KIND_OPTIONS.find(([x]) => x === v);
                    if (k !== undefined) set({ kind: k[0] });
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
              </div>
            }
          />
        }
      />
      {short && <p className="small muted">Nhập từ 2 chữ của tên hoặc từ 4 số cuối SĐT.</p>}
      <div className="q-chips" role="group" aria-label="Lọc nhanh">
        <Button
          size="sm"
          aria-pressed={quickAll}
          onClick={() => {
            set({
              unread: false,
              followUp: false,
              assignee: value.assignee === "me" || value.assignee === "none" ? "" : value.assignee,
            });
          }}
        >
          Tất cả
        </Button>
        <Button
          size="sm"
          aria-pressed={value.unread}
          onClick={() => {
            set({ unread: !value.unread });
          }}
        >
          Chưa đọc
          {unreadTotal !== undefined && unreadTotal > 0 && (
            <>
              {" "}
              <Count n={unreadTotal} />
            </>
          )}
        </Button>
        <Button
          size="sm"
          aria-pressed={value.assignee === "me"}
          onClick={() => {
            set({ assignee: value.assignee === "me" ? "" : "me" });
          }}
        >
          Của tôi
        </Button>
        <Button
          size="sm"
          aria-pressed={value.assignee === "none"}
          onClick={() => {
            set({ assignee: value.assignee === "none" ? "" : "none" });
          }}
        >
          Chưa nhận
        </Button>
      </div>
    </div>
  );
}
