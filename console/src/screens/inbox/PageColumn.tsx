// Ô "Mọi Page ▾" nằm cùng hàng với ô tìm ở đầu cột danh sách (mockup ux-0312 C-c; trước đó C2 Task 621): chọn tài khoản kênh,
// kèm bộ lọc phụ (Trạng thái, Người phụ trách, Nhãn, Loại: `menuExtra`) ở cuối menu ▾ này, không còn nút "Bộ lọc" riêng.
// Mục đầu "Mọi kênh" (trước 04/12: "Mọi Page", mockup zalo-0412 mục 5) bỏ lọc tài khoản; mỗi tài khoản: biểu tượng chữ của kênh, tên, chip trạng thái (Mất kết nối, Đã
// ngắt, Chỉ xem; HV08) và số hội thoại chưa đọc (countConversations, trên 99 → "99+"). Bàn phím: mở bằng Enter / ↓,
// ↑ ↓ chọn, Enter chốt, Escape đóng (bộ lọc phụ chọn bằng Tab).
import { ChevronDownIcon } from "lucide-react";
import { useId, useRef, useState, type ReactNode } from "react";
import type { ChannelAccount, ConversationCounts } from "../../api";
import { useCloseOnOutside } from "../../ui/useCloseOnOutside";
import { accountChip, channelBadge, unreadText } from "./inboxRules";
import { ShadButton, SuggestList, SuggestOption } from "../../ui";

export interface PageColumnProps {
  accounts: readonly ChannelAccount[];
  counts: ConversationCounts | undefined;
  /** Tài khoản đang lọc; "" là tất cả. */
  value: string;
  onChange: (pageId: string) => void;
  /** Bộ lọc phụ dựng trong menu, dưới danh sách tài khoản. */
  menuExtra?: ReactNode;
  /** Số bộ lọc phụ đang bật (ghi cạnh tên trên nút). */
  extraCount?: number;
}

interface Option {
  id: string;
  name: string;
  badge: string;
  chip: ReturnType<typeof accountChip>;
  unread: number;
}

function Unread({ n }: { n: number }) {
  if (n <= 0) return null;
  return (
    <span className="unr" aria-label={`${String(n)} chưa đọc`}>
      {unreadText(n)}
    </span>
  );
}

export function PageColumn({ accounts, counts, value, onChange, menuExtra, extraCount = 0 }: PageColumnProps) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const unreadOf = (id: string) => counts?.byPage.find((c) => c.pageId === id)?.unread ?? 0;
  const total = accounts.reduce((n, a) => n + unreadOf(a.id), 0);
  const options: Option[] = [
    { id: "", name: "Mọi kênh", badge: "", chip: null, unread: total },
    ...accounts.map((a) => ({
      id: a.id,
      name: a.name,
      badge: channelBadge(a),
      chip: accountChip(a),
      unread: unreadOf(a.id),
    })),
  ];
  const selectedAt = Math.max(
    0,
    options.findIndex((o) => o.id === value),
  );
  const cur = options[selectedAt];

  useCloseOnOutside(open, root, () => {
    setOpen(false);
  });

  const choose = (id: string) => {
    setOpen(false);
    trigger.current?.focus();
    if (id !== value) onChange(id);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    // Phím trong bộ lọc phụ (ô chọn) là của ô đó, trừ Escape đóng menu.
    if (e.key !== "Escape" && e.target instanceof Element && e.target.closest(".pagesel-x") !== null) return;
    if (e.key === "Escape" && open) {
      e.preventDefault();
      setOpen(false);
      trigger.current?.focus();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) {
        setActive(selectedAt);
        setOpen(true);
      } else setActive((a) => (a + (e.key === "ArrowDown" ? 1 : options.length - 1)) % options.length);
    } else if (e.key === "Enter" && open) {
      e.preventDefault();
      choose(options[active]?.id ?? "");
    }
  };

  return (
    <div className="pagesel-w" ref={root} onKeyDown={onKeyDown}>
      <ShadButton
        variant="ghost"
        ref={trigger}
        type="button"
        className="inline-block h-auto min-h-0 shrink gap-0 rounded-none border-0 p-0 [font:inherit] text-left text-inherit whitespace-normal hover:bg-transparent hover:text-inherit aria-expanded:bg-transparent pagesel"
        aria-label="Tài khoản kênh"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => {
          setActive(selectedAt);
          setOpen((v) => !v);
        }}
      >
        <span className="grow ellip">{accounts.length === 0 ? "Bộ lọc" : (cur?.name ?? "")}</span>
        {extraCount > 0 && <span className="pagesel-n">{extraCount}</span>}
        <ChevronDownIcon aria-hidden="true" className="size-4 text-muted-foreground" />
      </ShadButton>
      {open && (
        <div className="pagesel-menu">
          {accounts.length > 0 && (
            <SuggestList id={listId} label="Chọn tài khoản kênh">
              {options.map((o, i) => (
                <SuggestOption
                  key={o.id}
                  tabIndex={-1}
                  selected={o.id === value}
                  className={i === active ? "pg-a is-active" : "pg-a"}
                  onMouseEnter={() => {
                    setActive(i);
                  }}
                  onClick={() => {
                    choose(o.id);
                  }}
                >
                  {o.badge !== "" && (
                    <span className="ch-ic is-sm" aria-hidden="true">
                      {o.badge}
                    </span>
                  )}
                  <span className="grow ellip">{o.name}</span>
                  {o.chip !== null && <span className={o.chip.cls}>{o.chip.text}</span>}
                  <Unread n={o.unread} />
                </SuggestOption>
              ))}
            </SuggestList>
          )}
          {menuExtra !== undefined && <div className="pagesel-x">{menuExtra}</div>}
        </div>
      )}
    </div>
  );
}
