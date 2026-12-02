// Chọn tài khoản kênh trên đầu cột danh sách (C2, Task 621: một ô chọn có số chưa đọc, thay danh sách luôn mở của HV03).
// "tài khoản kênh" thay "Page" để sau này Zalo OA, TikTok vào cùng danh sách. Mục đầu "Tất cả tài khoản" cộng mọi số; mỗi
// tài khoản: biểu tượng chữ của kênh, tên, chip trạng thái (Mất kết nối, Đã ngắt, Chỉ xem; HV08) và số hội thoại chưa
// đọc (countConversations, trên 99 → "99+"). Bàn phím: mở bằng Enter / ↓, ↑ ↓ chọn, Enter chốt, Escape đóng.
import { useId, useRef, useState } from "react";
import type { ChannelAccount, ConversationCounts } from "../../api";
import { useCloseOnOutside } from "../../ui/useCloseOnOutside";
import { accountChip, channelBadge, unreadText } from "./inboxRules";

export interface PageColumnProps {
  accounts: readonly ChannelAccount[];
  counts: ConversationCounts | undefined;
  /** Tài khoản đang lọc; "" là tất cả. */
  value: string;
  onChange: (pageId: string) => void;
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

export function PageColumn({ accounts, counts, value, onChange }: PageColumnProps) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const unreadOf = (id: string) => counts?.byPage.find((c) => c.pageId === id)?.unread ?? 0;
  const total = accounts.reduce((n, a) => n + unreadOf(a.id), 0);
  const options: Option[] = [
    { id: "", name: "Tất cả tài khoản", badge: "", chip: null, unread: total },
    ...accounts.map((a) => ({
      id: a.id,
      name: a.name,
      badge: channelBadge(a.channel),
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
      <button
        ref={trigger}
        type="button"
        className="pagesel"
        aria-label="Tài khoản kênh"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => {
          setActive(selectedAt);
          setOpen((v) => !v);
        }}
      >
        {cur?.badge !== "" && cur !== undefined && (
          <span className="ch-ic is-sm" aria-hidden="true">
            {cur.badge}
          </span>
        )}
        <span className="grow ellip">{cur?.name ?? ""}</span>
        {total > 0 ? <Unread n={total} /> : counts !== undefined && <span className="xs muted">đã đọc hết</span>}
        <span className="muted" aria-hidden="true">
          ▾
        </span>
      </button>
      {open && (
        <div className="pagesel-menu" role="listbox" id={listId} aria-label="Chọn tài khoản kênh">
          {options.map((o, i) => (
            <div
              key={o.id}
              role="option"
              tabIndex={-1}
              aria-selected={o.id === value}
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
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
