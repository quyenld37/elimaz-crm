// Thẻ khách của khung bên phải (Task 176; mockup docs/mockups/m4/khung-ben-phai.html trạng thái A, B, C; HV24, HV29;
// DH03 phía màn hình; Task 621 theo ux-2911/hop-chat.html C6): tên, mã khách, "Mở hồ sơ", nút ⋯ (Gọi điện, Ghi kết quả
// cuộc gọi, Đặt / Bỏ không liên hệ, Xem hai hồ sơ trùng), nhãn khách, SĐT, ba số Đơn / Nhận-hoàn / Đã chi. Số của M2 lấy
// nguyên từ getConversationCustomerCard (không tính lại): tỷ lệ hoàn = returnRateBp làm tròn xuống. Mã khách, nhãn khách
// ("Hay hoàn" tô đỏ ô Nhận / hoàn) đọc từ hồ sơ (getCustomer, chỉ khi có customer.read); SĐT chỉ có khi máy chủ trả
// (customer.read). Cờ "không liên hệ" bật/tắt bằng setCustomerDoNotContact khi có customer.write. Đơn gần đây là mục
// riêng (RecentOrders) ở cuối khung.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { listCustomerCalls, setCustomerDoNotContact, type ConversationCustomerCard, type Customer } from "../../../api";
import { unwrap } from "../../../app/errors";
import { useWriteAction } from "../../../app/idempotency";
import { STATUS_TEXT } from "../../don/labels";
import { tagChip } from "../../khach/customerRules";
import { displayPhone, shortDate } from "../../len-don/orderRules";
import { formatMoney } from "../../products/productRules";
import { CallResultDialog } from "./CallResultDialog";
import { floorPercent, outcomeText } from "./labels";
import { callsKey, cardKey, remindersKey } from "./sidePanelData";
import { ActionMenu, Button, type ActionMenuItem } from "../../../ui";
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

const STATUS_BY_KEY: ReadonlyMap<string, string> = new Map(Object.entries(STATUS_TEXT));
const statusText = (s: string) => STATUS_BY_KEY.get(s) ?? s;

function Stat({ name, value, hint, bad = false }: { name: string; value: string; hint?: string; bad?: boolean }) {
  return (
    <div
      className={bad ? "stat is-bad" : "stat"}
      role="group"
      aria-label={hint === undefined ? name : `${name}: ${hint}`}
    >
      <b className="v num">{value}</b>
      <span className="xs muted">{name}</span>
    </div>
  );
}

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
            {profile?.code !== undefined && profile.code !== "" && `${profile.code} · `}
            {profile === undefined ? "chưa có quyền xem hồ sơ" : <Link to={`/khach/${c.rootId}`}>Mở hồ sơ</Link>}
          </span>
        </div>
        <ActionMenu label="Thao tác với khách" items={menu} />
      </div>
      {(tags.length > 0 || newLead) && (
        <div className="lbs">
          {newLead && <span className="chip">Khách tiềm năng mới</span>}
          {tags.map((t) => (
            <span key={t.tag.id} className={tagChip(t.tag.color)}>
              {t.tag.name}
            </span>
          ))}
        </div>
      )}
      <div className="kv">
        <span className="muted">SĐT</span>
        {phone === undefined ? (
          profile === undefined ? (
            <span className="muted">chưa có SĐT</span>
          ) : (
            <Link to={`/khach/${c.rootId}`}>+ Thêm SĐT</Link>
          )
        ) : (
          <span className="num">{shown}</span>
        )}
      </div>
      <div className="stats">
        <Stat name="Đơn" value={String(c.orderCount)} />
        <Stat
          name="Nhận / hoàn"
          value={done > 0 ? `${String(c.deliveredCount)} / ${String(c.returnedCount)}` : "—"}
          {...(done > 0 ? { hint: `hoàn ${String(floorPercent(c.returnRateBp))}%` } : {})}
          bad={badReturns}
        />
        <Stat name="Đã chi" value={formatMoney(c.totalSpent)} />
      </div>
      {last !== undefined && (
        <p className="xs muted">
          {`Lần gọi trước: ${shortDate(last.createdAt)} · ${outcomeText(last.outcome)} · ${last.createdBy.name}`}
        </p>
      )}
      {c.doNotContact ? (
        <div className="box box-err small">
          <b>Không liên hệ.</b> Khách yêu cầu không gọi, không nhắn chào hàng. CRM không gửi tin tự động (tin chào, tự
          trả lời, tự nhắn lại) và không đưa khách vào danh sách nhắc lại. Nhân viên vẫn nhắn và gọi được.
        </div>
      ) : null}
      {dnc.message !== null && (
        <p className="err-text" role="alert">
          {dnc.message}
        </p>
      )}
      {mergeWith !== undefined && (
        <p className="small muted">Có thể là cùng một khách (một hồ sơ khác trùng SĐT hay thông tin). Không tự gộp.</p>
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
