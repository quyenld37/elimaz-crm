// Bộ lọc của danh sách: nút mở bảng chọn (Trang, Trạng thái, Người phụ trách, Nhãn, Loại) và hàng chip của bộ lọc đang
// bật, bấm x để bỏ. "Của tôi", "Chưa nhận", "Chưa đọc" đã hiện ở nút lọc nhanh nên không lặp thành chip.
import { useQueries, useQuery } from "@tanstack/react-query";
import { SlidersHorizontal, X } from "lucide-react";
import { listAssignableUsers, listConversationTags, type ChannelAccount } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { PickField } from "../../shared/khung";
import { DEFAULT_FILTERS, KIND_OPTIONS, STATUS_OPTIONS, type InboxFilters } from "./inboxRules";
import { platformOf, type PlatformChoice } from "./platform";

const ANY = "all";
/** Plan việc 1: ô Trạng thái chỉ ba mục. */
const STATUSES = STATUS_OPTIONS.filter(([k]) => k === "open" || k === "pending" || k === "all");

const useTags = () =>
  useQuery({ queryKey: queryKey("conversation.tags"), queryFn: () => unwrap(listConversationTags()) }).data?.items ??
  [];

/** Người nhận được hội thoại của các page này (gộp, không trùng). */
function useAssignees(accounts: readonly ChannelAccount[]) {
  return useQueries({
    queries: accounts.map((a) => ({
      queryKey: queryKey("conversation.assignable", a.id),
      queryFn: () => unwrap(listAssignableUsers({ path: { id: a.id } })),
    })),
    combine: (results) => [...new Map(results.flatMap((r) => r.data?.items ?? []).map((u) => [u.id, u])).values()],
  });
}

interface Props {
  filters: InboxFilters;
  accounts: readonly ChannelAccount[];
  onChange: (patch: Partial<InboxFilters>) => void;
}

export function FilterButton({ platform, ...props }: Props & { platform: PlatformChoice }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="icon-lg" className="max-md:size-11" aria-label="Bộ lọc">
          <SlidersHorizontal />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-72 flex-col gap-3">
        <Fields {...props} accounts={props.accounts.filter((a) => platform === "all" || platformOf(a) === platform)} />
      </PopoverContent>
    </Popover>
  );
}

/** Chỉ dựng khi mở bảng, để màn không gọi danh sách người trước khi cần. */
function Fields({ filters, accounts, onChange }: Props) {
  const tags = useTags();
  const staff = useAssignees(accounts);
  const pick = (v: string) => (v === ANY ? "" : v);
  return (
    <>
      <PickField
        label="Trang"
        empty="Mọi trang"
        value={filters.page || ANY}
        options={[{ id: ANY, name: "Mọi trang" }, ...accounts]}
        disabled={false}
        onChange={(v) => {
          onChange({ page: pick(v) });
        }}
      />
      <PickField
        label="Trạng thái"
        empty="Chọn trạng thái"
        value={filters.status}
        options={STATUSES.map(([id, name]) => ({ id, name }))}
        disabled={false}
        onChange={(v) => {
          onChange({ status: STATUS_OPTIONS.find(([k]) => k === v)?.[0] ?? DEFAULT_FILTERS.status });
        }}
      />
      <PickField
        label="Người phụ trách"
        empty="Mọi người"
        value={filters.assignee || ANY}
        options={[
          { id: ANY, name: "Mọi người" },
          { id: "me", name: "Tôi" },
          { id: "none", name: "Chưa ai nhận" },
          ...staff,
        ]}
        disabled={false}
        onChange={(v) => {
          onChange({ assignee: pick(v) });
        }}
      />
      <PickField
        label="Nhãn"
        empty="Mọi nhãn"
        value={filters.tag || ANY}
        options={[{ id: ANY, name: "Mọi nhãn" }, ...tags]}
        disabled={false}
        onChange={(v) => {
          onChange({ tag: pick(v) });
        }}
      />
      <PickField
        label="Loại"
        empty="Tin và bình luận"
        value={filters.kind}
        options={KIND_OPTIONS.map(([id, name]) => ({ id, name }))}
        disabled={false}
        onChange={(v) => {
          onChange({ kind: KIND_OPTIONS.find(([k]) => k === v)?.[0] ?? DEFAULT_FILTERS.kind });
        }}
      />
    </>
  );
}

export function FilterChips({ filters, accounts, onChange }: Props) {
  const tags = useTags();
  const person = filters.assignee !== "" && filters.assignee !== "me" && filters.assignee !== "none";
  const staff = useAssignees(person ? accounts : []);
  const chips: { key: string; text: string; clear: Partial<InboxFilters> }[] = [];
  if (filters.page !== "") {
    const text = accounts.find((a) => a.id === filters.page)?.name ?? "Một trang";
    chips.push({ key: "page", text, clear: { page: "" } });
  }
  if (filters.status !== DEFAULT_FILTERS.status) {
    const text = STATUS_OPTIONS.find(([k]) => k === filters.status)?.[1] ?? filters.status;
    chips.push({ key: "status", text, clear: { status: DEFAULT_FILTERS.status } });
  }
  if (person) {
    const text = staff.find((u) => u.id === filters.assignee)?.name ?? "Một nhân viên";
    chips.push({ key: "assignee", text, clear: { assignee: "" } });
  }
  if (filters.tag !== "") {
    const text = tags.find((t) => t.id === filters.tag)?.name ?? "Một nhãn";
    chips.push({ key: "tag", text, clear: { tag: "" } });
  }
  if (filters.kind !== DEFAULT_FILTERS.kind) {
    const text = KIND_OPTIONS.find(([k]) => k === filters.kind)?.[1] ?? filters.kind;
    chips.push({ key: "kind", text, clear: { kind: DEFAULT_FILTERS.kind } });
  }
  if (chips.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {chips.map((c) => (
        <Button
          key={c.key}
          variant="secondary"
          size="sm"
          className="max-w-full text-xs max-md:h-11"
          aria-label={`Bỏ lọc ${c.text}`}
          onClick={() => {
            onChange(c.clear);
          }}
        >
          <span className="truncate">{c.text}</span>
          <X />
        </Button>
      ))}
    </div>
  );
}
