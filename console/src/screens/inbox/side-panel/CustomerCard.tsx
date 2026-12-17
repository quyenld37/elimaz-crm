// Thẻ khách của khung bên phải (Task 176; mockup docs/mockups/m4/khung-ben-phai.html trạng thái A, B, C; HV24, HV29;
// DH03 phía màn hình; Task 621 theo ux-2911/hop-chat.html C6): tên, mã khách, "Mở hồ sơ", nút ⋯ (Gọi điện, Ghi kết quả
// cuộc gọi, Đặt / Bỏ không liên hệ, Xem hai hồ sơ trùng), nhãn khách, SĐT, ba số Đơn / Nhận-hoàn / Đã chi. Số của M2 lấy
// nguyên từ getConversationCustomerCard (không tính lại): tỷ lệ hoàn = returnRateBp làm tròn xuống. Mã khách, nhãn khách
// ("Hay hoàn" tô đỏ ô Nhận / hoàn) đọc từ hồ sơ (getCustomer, chỉ khi có customer.read); SĐT chỉ có khi máy chủ trả
// (customer.read). Cờ "không liên hệ" bật/tắt bằng setCustomerDoNotContact khi có customer.write. Đơn gần đây là mục
// riêng (RecentOrders) ở cuối khung.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { listCustomerCalls, setCustomerDoNotContact, type ConversationCustomerCard, type Customer } from "../../../api";
import { unwrap } from "../../../app/errors";
import { useWriteAction } from "../../../app/idempotency";
import { STATUS_TEXT } from "../../don/labels";
import { displayPhone, shortDate } from "../../len-don/orderRules";
import { formatMoney } from "../../products/productRules";
import { CallResultDialog } from "./CallResultDialog";
import { floorPercent, outcomeText } from "./labels";
import { callsKey, cardKey, remindersKey } from "./sidePanelData";
import { ActionMenu, type ActionMenuItem, Button, ShadButton, StatusChip, type Tone } from "../../../ui";
import { initial } from "../inboxRules";
import { RETURNS_TAG } from "../../khach/customerRules";

export interface CustomerCardProps {
  card: ConversationCustomerCard;
  /** Hồ sơ khách (getCustomer) khi người xem có customer.read: mã, nhãn khách. */
  profile?: Customer | undefined;
  canWriteCustomer: boolean;
  /** Ghi kết quả cuộc gọi cần conversation.reply trên Page của hội thoại. */
  canReply?: boolean;
  /** Hội thoại của thẻ (tải lại thẻ sau khi đổi cờ); không có thì không tải lại. */
  conversationId?: string;
  /** Khách tiềm năng mới (CH08, ConversationSummary.newLead, Task 501): chip trước nhãn khách. */
  newLead?: boolean;
}

/**
 * Tông chip của nhãn khách (ux-0312, một kiểu chip StatusChip cho mọi nhãn): màu nóng (đỏ, cam, hồng) và "Hay hoàn" là
 * "cần chú ý" (vàng, không đỏ: Luật Một Màu Một Nghĩa), xanh lá/ngọc là tốt, còn lại là chip be thường.
 */
function tagTone(name: string, color: string): Tone {
  if (name === RETURNS_TAG || color === "red" || color === "orange" || color === "pink") return "attention";
  if (color === "green" || color === "teal") return "success";
  return "current";
}

const STATUS_BY_KEY: ReadonlyMap<string, string> = new Map(Object.entries(STATUS_TEXT));
const statusText = (s: string) => STATUS_BY_KEY.get(s) ?? s;

/** Một dòng số liệu "nhãn · giá trị" (ux-0312 C-g). */
function Row({ name, value, bad = false }: { name: string; value: string; bad?: boolean }) {
  return (
    <div className={bad ? "kv is-bad" : "kv"}>
      <span className="muted">{name}</span>
      <span className="num">{value}</span>
    </div>
  );
}

/** Nhãn hiện tối đa ngần này chip, còn lại gom "+n" (bấm mở hết). */
const MAX_CHIPS = 3;

export function CustomerCard({
  card,
  profile,
  canWriteCustomer,
  canReply = false,
  conversationId,
  newLead = false,
}: CustomerCardProps) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [callOpen, setCallOpen] = useState(false);
  const [allTags, setAllTags] = useState(false);
  const [dncOpen, setDncOpen] = useState(false);
  const c = card.customer;
  const phone = c.phones?.[0];
  const shown = phone === undefined ? "" : displayPhone(phone);
  const done = c.deliveredCount + c.returnedCount;
  const tags = profile?.tags ?? [];
  const badReturns = tags.some((t) => t.tag.name === RETURNS_TAG);
  const dnc = useWriteAction((key, on: boolean) =>
    unwrap(setCustomerDoNotContact({ path: { id: c.id }, body: { on }, headers: { "Idempotency-Key": key } })),
  );
  const calls = useQuery({
    queryKey: callsKey(c.id),
    queryFn: () => unwrap(listCustomerCalls({ path: { id: c.id }, query: { limit: 1 } })),
  });
  const last = calls.data?.items[0];
  const toggle = async (on: boolean) => {
    const r = await dnc.run(on);
    if (!r.ok || conversationId === undefined) return;
    void qc.invalidateQueries({ queryKey: cardKey(conversationId) });
  };

  const menu: ActionMenuItem[] = [];
  menu.push(
    phone === undefined
      ? { label: "Gọi điện", onSelect: () => undefined, disabledReason: "chưa có SĐT" }
      : {
          label: "Gọi điện",
          onSelect: () => {
            window.location.href = `tel:${shown.replace(/\s/g, "")}`;
          },
        },
  );
  if (canReply) {
    menu.push({
      label: "Ghi kết quả cuộc gọi",
      onSelect: () => {
        setCallOpen(true);
      },
    });
  }
  if (canWriteCustomer) {
    menu.push({
      label: c.doNotContact ? "Bỏ cờ không liên hệ" : "Đặt không liên hệ",
      ...(dnc.pending ? { disabledReason: "đang lưu" } : {}),
      onSelect: () => {
        void toggle(!c.doNotContact);
      },
    });
  }
  const mergeWith = card.mergeSuggestionCustomerId;
  if (mergeWith !== undefined) {
    menu.push({
      label: "Xem hai hồ sơ trùng",
      onSelect: () => {
        void navigate(`/khach/${c.rootId}/gop?voi=${mergeWith}`);
      },
    });
  }

  return (
    <div className="cust">
      <div className="cust-h">
        <span className="av" aria-hidden="true">
          {initial(c.name)}
        </span>
        <div className="cust-n">
          <b className="ellip">{c.name}</b>
          <span className="xs muted ellip">
            {phone !== undefined && (
              <>
                <span className="num">{shown}</span>
                {" · "}
              </>
            )}
            {profile === undefined ? (
              phone === undefined && "chưa có SĐT"
            ) : phone === undefined ? (
              <Link to={`/khach/${c.rootId}`}>+ Thêm SĐT</Link>
            ) : (
              <Link to={`/khach/${c.rootId}`}>Mở hồ sơ</Link>
            )}
            {profile?.code !== undefined && profile.code !== "" && ` · ${profile.code}`}
          </span>
        </div>
        <ActionMenu label="Thao tác với khách" items={menu} />
      </div>
      <ChipRow
        doNotContact={c.doNotContact}
        dncOpen={dncOpen}
        onDnc={() => {
          setDncOpen(!dncOpen);
        }}
        newLead={newLead}
        tags={tags}
        all={allTags}
        onAll={() => {
          setAllTags(true);
        }}
      />
      {c.doNotContact && dncOpen && (
        <p className="small muted">CRM không tự gửi tin hay nhắc lại; nhân viên vẫn nhắn, gọi được.</p>
      )}
      <div className="stats">
        <Row
          name="Đơn"
          value={
            done > 0
              ? `${String(c.orderCount)} · hoàn ${String(c.returnedCount)} (${String(floorPercent(c.returnRateBp))}%)`
              : String(c.orderCount)
          }
          bad={badReturns}
        />
        <Row name="Đã chi" value={formatMoney(c.totalSpent)} />
        <Row name="Mua gần nhất" value={c.lastOrderAt === undefined ? "—" : shortDate(c.lastOrderAt)} />
        <Row
          name="Gọi gần nhất"
          value={last === undefined ? "—" : `${shortDate(last.createdAt)} · ${outcomeText(last.outcome)}`}
        />
      </div>
      {dnc.message !== null && (
        <p className="err-text" role="alert">
          {dnc.message}
        </p>
      )}
      {mergeWith !== undefined && (
        <p className="small muted">
          {"Có 1 hồ sơ có thể trùng SĐT · "}
          <Link to={`/khach/${c.rootId}/gop?voi=${mergeWith}`}>So sánh</Link>
        </p>
      )}
      {callOpen && conversationId !== undefined && (
        <CallResultDialog
          customerId={c.id}
          conversationId={conversationId}
          who={[c.name, shown].filter((x) => x !== "").join(" · ")}
          onClose={() => {
            setCallOpen(false);
          }}
          onSaved={() => {
            setCallOpen(false);
            void qc.invalidateQueries({ queryKey: callsKey(c.id) });
            void qc.invalidateQueries({ queryKey: remindersKey() });
          }}
        />
      )}
    </div>
  );
}

function ChipRow({
  doNotContact,
  dncOpen,
  onDnc,
  newLead,
  tags,
  all,
  onAll,
}: {
  doNotContact: boolean;
  dncOpen: boolean;
  onDnc: () => void;
  newLead: boolean;
  tags: readonly { tag: { id: string; name: string; color: string } }[];
  all: boolean;
  onAll: () => void;
}) {
  const items: { key: string; node: ReactNode }[] = [];
  // Việc cần chú ý đi trước (vàng): "Không liên hệ", "Hay hoàn"; rồi khách mới, rồi nhãn còn lại.
  if (doNotContact) {
    items.push({
      key: "dnc",
      node: (
        <ShadButton
          variant="ghost"
          type="button"
          className="inline-block h-auto min-h-0 shrink gap-0 rounded-none border-0 p-0 [font:inherit] text-left text-inherit whitespace-normal hover:bg-transparent hover:text-inherit aria-expanded:bg-transparent chip-btn"
          aria-expanded={dncOpen}
          onClick={onDnc}
        >
          <StatusChip tone="attention">
            <span className="ellip">Không liên hệ</span>
          </StatusChip>
        </ShadButton>
      ),
    });
  }
  const sorted = [...tags].sort(
    (x, y) =>
      Number(tagTone(y.tag.name, y.tag.color) === "attention") -
      Number(tagTone(x.tag.name, x.tag.color) === "attention"),
  );
  if (newLead)
    items.push({
      key: "new",
      node: (
        <StatusChip tone="new">
          <span className="ellip">Khách tiềm năng mới</span>
        </StatusChip>
      ),
    });
  for (const t of sorted) {
    items.push({
      key: t.tag.id,
      node: (
        <StatusChip tone={tagTone(t.tag.name, t.tag.color)}>
          <span className="ellip" title={t.tag.name}>
            {t.tag.name}
          </span>
        </StatusChip>
      ),
    });
  }
  if (items.length === 0) return null;
  // Cột chỉ rộng ~280px: có chip "Không liên hệ" (rộng) thì chỉ thêm một chip nữa, rồi "+n".
  const shown = all ? items : items.slice(0, doNotContact ? MAX_CHIPS - 1 : MAX_CHIPS);
  const rest = items.length - shown.length;
  return (
    <div className="lbs">
      {shown.map((i) => (
        <Fragment key={i.key}>{i.node}</Fragment>
      ))}
      {rest > 0 && (
        <ShadButton
          variant="ghost"
          type="button"
          className="inline-block h-auto min-h-0 shrink gap-0 rounded-none border-0 p-0 [font:inherit] text-left text-inherit whitespace-normal hover:bg-transparent hover:text-inherit aria-expanded:bg-transparent chip-btn"
          aria-label={`Xem thêm ${String(rest)} nhãn`}
          onClick={onAll}
        >
          <StatusChip tone="current">{`+${String(rest)}`}</StatusChip>
        </ShadButton>
      )}
    </div>
  );
}

/** Mục "Đơn gần đây" ở cuối khung khách. */
export function RecentOrders({ card, canOpenProfile }: { card: ConversationCustomerCard; canOpenProfile: boolean }) {
  const c = card.customer;
  return (
    <section className="sec" aria-label="Đơn gần đây">
      <div className="sec-h">
        <h3>Đơn gần đây</h3>
        {canOpenProfile && c.orderCount > card.recentOrders.length && (
          <Button variant="text" to={`/khach/${c.rootId}`}>
            {`Xem cả ${String(c.orderCount)} đơn`}
          </Button>
        )}
      </div>
      {card.recentOrders.length === 0 ? (
        <p className="small muted">Chưa có đơn.</p>
      ) : (
        <ul className="olines" aria-label="Đơn gần đây">
          {card.recentOrders.map((o) => (
            <li key={o.id}>
              <Link to={`/don/${o.id}`}>{`${o.code} · ${shortDate(o.createdAt)} · ${statusText(o.status)}`}</Link>
              <span className="money">{formatMoney(o.grandTotal)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
