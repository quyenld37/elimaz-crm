// Màn Đã chốt, thiếu địa chỉ (kế hoạch M4 Task 177; mockup docs/mockups/m4/thieu-dia-chi.html, HV49–HV51 kèm sửa
// HV49 ở "Kết luận duyệt"). listPendingDrafts của một phiên (Task 173), xếp hết hạn gần nhất trước; "Nhắc" từng dòng và
// "Nhắc tất cả" (remindPendingDrafts với mẫu xin địa chỉ của Page) hiện kết quả từng đơn kèm lý do máy chủ viết;
// đơn chưa nhắc được hiện lý do thật (canRemind.reason). Khách đã trả lời → "Mở hội thoại để hoàn tất" (hộp thư của
// khách hay hội thoại comment do máy chủ trả, Task 501; thay cách tìm của tệp task 177 Quyết định 6).
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import {
  getMe,
  getPageSettings,
  listReplyTemplates,
  remindPendingDrafts,
  type PendingDraft,
  type RemindOutcome,
} from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { hasPermission } from "../../app/nav";
import { queryKey } from "../../app/queryClient";
import { formatMoney } from "../products/productRules";
import { PENDING_KEY } from "./ClaimPanel";
import { askChip, hourMinute, itemsText, sessionTitle } from "./liveRules";
import { useNow, usePages, useSelectedSession } from "./LivePage";
import { SessionPicker } from "./SessionPicker";
import "../don/don.css";
import "./live.css";
import {
  Button,
  DataTable,
  EmptyState,
  ErrorState,
  LoadingState,
  Notice,
  StatTile,
  StatTiles,
  confirm,
} from "../../ui";

/** Câu khi Page chưa chọn mẫu xin địa chỉ (remindPendingDrafts đòi templateId). */
export const TEXT_NO_TEMPLATE = "Page chưa chọn mẫu xin địa chỉ (Cài đặt hộp chat).";

interface RemindBody {
  sessionId: string;
  orderIds: string[] | null;
  templateId: string;
}

const byExpiry = (a: PendingDraft, b: PendingDraft) =>
  (a.expiresAt === undefined ? Infinity : Date.parse(a.expiresAt)) -
  (b.expiresAt === undefined ? Infinity : Date.parse(b.expiresAt));

/** "20:01 ngày mai", "còn 35 phút" (dưới 1 giờ, chữ đỏ), "20:01 24/11". */
function expiryText(iso: string | undefined, now: number): { text: string; soon: boolean } {
  if (iso === undefined) return { text: "—", soon: false };
  const t = Date.parse(iso);
  const left = t - now;
  if (left <= 0) return { text: "đã quá hạn", soon: true };
  if (left < 3_600_000) return { text: `còn ${String(Math.max(1, Math.floor(left / 60_000)))} phút`, soon: true };
  const day = (ms: number) => new Date(ms + 7 * 3_600_000).toISOString().slice(0, 10);
  if (day(t) === day(now)) return { text: hourMinute(iso), soon: false };
  if (day(t) === day(now + 86_400_000)) return { text: `${hourMinute(iso)} ngày mai`, soon: false };
  const d = day(t);
  return { text: `${hourMinute(iso)} ${d.slice(8, 10)}/${d.slice(5, 7)}`, soon: false };
}

/**
 * "Mở hội thoại để hoàn tất": hộp thư của khách trên Page của phiên (máy chủ trả inboxConversationId, Task 501 — nơi
 * khách gửi địa chỉ), chưa có hộp thư → hội thoại comment của lần chốt (conversationId). Khung bên phải hai hội thoại
 * đều có đơn nháp của khách (đọc theo nhóm khách).
 */
function OpenConversation({ d }: { d: PendingDraft }) {
  return (
    <div className="act" style={{ justifyItems: "end" }}>
      <Button variant="primary" to={`/inbox/${d.inboxConversationId ?? d.conversationId}`}>
        Mở hội thoại để hoàn tất
      </Button>
    </div>
  );
}

export function PendingDraftsPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const me = useQuery({ queryKey: queryKey("identity.me"), queryFn: () => unwrap(getMe()) });
  const canOperate = hasPermission(me.data?.grants ?? [], "live.operate");
  const { sessions, list, s, drafts } = useSelectedSession();
  const now = useNow(60_000);
  const [repliedOnly, setRepliedOnly] = useState(false);
  const [outcomes, setOutcomes] = useState<{ all: boolean; results: RemindOutcome[] } | null>(null);
  const settings = useQuery({
    queryKey: queryKey("conversation.page-settings", s?.pageId),
    queryFn: () => unwrap(getPageSettings({ path: { id: s?.pageId ?? "" } })),
    enabled: s !== undefined,
  });
  const templateId = settings.data?.askAddressTemplateId;
  const tpls = useQuery({
    queryKey: queryKey("conversation.reply-templates", s?.pageId),
    queryFn: () => unwrap(listReplyTemplates({ query: { pageId: s?.pageId ?? "" } })),
    enabled: s !== undefined && templateId !== undefined,
  });
  const templateTitle = tpls.data?.items.find((x) => x.id === templateId)?.title ?? "Xin địa chỉ live";
  const write = useWriteAction((key, b: RemindBody) =>
    unwrap(
      remindPendingDrafts({
        path: { id: b.sessionId },
        body: { templateId: b.templateId, ...(b.orderIds === null ? {} : { orderIds: b.orderIds }) },
        headers: { "Idempotency-Key": key },
      }),
    ),
  );

  const remind = async (orderIds: string[] | null) => {
    if (s === undefined || templateId === undefined) return;
    if (orderIds === null) {
      const ok = await confirm({
        title: `Nhắc ${String(items.length)} khách gửi địa chỉ?`,
        body: `Mỗi khách nhận một tin riêng theo mẫu "${templateTitle}". CRM tự bỏ qua đơn vừa nhắc trong 60 phút và khách không nhắn được.`,
        confirmLabel: `Nhắc ${String(items.length)} khách`,
        cancelLabel: "Không",
      });
      if (!ok) return;
    }
    const r = await write.run({ sessionId: s.id, orderIds, templateId });
    if (!r.ok) return;
    setOutcomes({ all: orderIds === null, results: r.data.results });
    void qc.invalidateQueries({ queryKey: [PENDING_KEY] });
  };

  const items = [...(drafts.data?.items ?? [])].sort(byExpiry);
  const shown = (repliedOnly ? items.filter((d) => d.customerRepliedAfterAsk) : items)
    .slice()
    .sort((a, b) => Number(b.customerRepliedAfterAsk) - Number(a.customerRepliedAfterAsk) || byExpiry(a, b));
  const repliedCount = items.filter((d) => d.customerRepliedAfterAsk).length;
  const codeOf = (id: string) => items.find((d) => d.orderId === id);
  const rowOutcome = (id: string) =>
    outcomes?.all === false ? outcomes.results.find((o) => o.orderId === id) : undefined;
  const noRemind = !canOperate
    ? "Cần quyền chốt đơn từ comment Live."
    : templateId === undefined && settings.isSuccess
      ? TEXT_NO_TEMPLATE
      : null;

  const pickSession = (id: string) => {
    setOutcomes(null);
    void navigate(`/live/${id}/thieu-dia-chi`);
  };
  const pages = usePages();
  const header = (
    <div className="live-head">
      <h1>Đã chốt, thiếu địa chỉ</h1>
      <SessionPicker
        sessions={list}
        selectedId={s?.id ?? null}
        pageName={pages.name}
        pages={pages.items}
        canStart={canOperate}
        onPick={pickSession}
      />
      <Button variant="secondary" to={s === undefined ? "/live" : `/live/${s.id}`}>
        Về Live
      </Button>
    </div>
  );

  if (sessions.isSuccess && s === undefined) {
    return (
      <div className="stack live-page">
        {header}
        <EmptyState
          title={list.length === 0 ? "Chưa có phiên live hôm nay" : "Không thấy phiên này trong các phiên hôm nay"}
          action={{ label: "Về Live", to: "/live" }}
        />
      </div>
    );
  }

  const skipped = outcomes?.all === true ? outcomes.results.filter((o) => o.outcome === "skipped") : [];
  const queued = outcomes?.all === true ? outcomes.results.length - skipped.length : 0;

  return (
    <div className="stack live-page">
      {header}
      {drafts.isError && (
        <ErrorState
          title="Chưa tải được đơn nháp"
          message="Thử lại sau ít giây."
          onRetry={() => void drafts.refetch()}
        />
      )}
      <LoadingState active={drafts.isPending && s !== undefined} label="Đang tải đơn nháp" kind="lines" />
      {drafts.data !== undefined && (
        <div className="row-between">
          <StatTiles label="Số đơn của phiên">
            <StatTile label="Còn nháp" value={items.length} />
            <StatTile
              label="Khách đã trả lời"
              value={repliedCount}
              pressed={repliedOnly}
              onClick={() => {
                setRepliedOnly(!repliedOnly);
              }}
            />
            <StatTile label="Đã xác nhận" value={drafts.data.confirmedCount} />
            <StatTile label="Hết hạn, đã hủy" value={drafts.data.expiredCount} />
          </StatTiles>
          {items.length > 0 && (
            <div className="act">
              <Button
                variant="primary"
                disabled={noRemind !== null || write.pending || templateId === undefined}
                onClick={() => void remind(null)}
              >
                {`Nhắc tất cả (${String(items.length)})`}
              </Button>
              <span className="reason">{noRemind ?? "Bỏ qua đơn vừa nhắc trong 60 phút."}</span>
            </div>
          )}
        </div>
      )}
      {write.message !== null && <Notice tone="err">{write.message}</Notice>}
      {outcomes?.all === true && (
        <Notice
          tone="ok"
          title={`Đã xếp ${String(queued)} tin nhắc`}
          action={{
            label: "Đóng",
            onClick: () => {
              setOutcomes(null);
            },
          }}
        >
          {skipped.length > 0 && `Bỏ qua ${String(skipped.length)}. Lý do từng đơn ghi ở cột Xin địa chỉ.`}
        </Notice>
      )}
      {outcomes?.all === true && skipped.length > 0 && (
        <ul className="olines res">
          {skipped.map((o) => {
            const d = codeOf(o.orderId);
            return (
              <li key={o.orderId}>
                <span>{d === undefined ? o.orderId : `${d.orderCode} · ${d.customer.name}`}</span>
                <span className="small muted">{o.reason ?? "Bỏ qua"}</span>
              </li>
            );
          })}
        </ul>
      )}
      {drafts.data !== undefined && drafts.data.expiredCount > 0 && (
        <Notice
          tone="info"
          title={`${String(drafts.data.expiredCount)} đơn nháp quá hạn đã tự hủy`}
          action={{ label: "Xem đơn", onClick: () => void navigate("/don") }}
        >
          Vì khách không gửi địa chỉ kịp hạn. Hàng đã trả về "có thể bán"; lý do "Hết hạn đơn nháp" ghi ở từng đơn.
        </Notice>
      )}
      {drafts.data !== undefined && items.length === 0 && (
        <EmptyState
          title="Không còn đơn nào thiếu địa chỉ"
          text={
            s === undefined
              ? undefined
              : `Phiên "${sessionTitle(s)}": ${String(drafts.data.confirmedCount)} đơn đã xác nhận, ${String(drafts.data.expiredCount)} hết hạn.`
          }
          action={{ label: "Về Live", to: s === undefined ? "/live" : `/live/${s.id}` }}
        />
      )}
      {shown.length > 0 && s !== undefined && (
        <DataTable
          caption="Đơn nháp thiếu địa chỉ"
          rows={shown}
          rowKey={(d) => d.orderId}
          rowClass={(d) => (askChip(d.ask).cls.includes("chip-err") ? "is-err" : undefined)}
          columns={[
            {
              key: "who",
              header: "Khách · đơn",
              cell: (d) => (
                <span className="stack-sm" style={{ gap: 0, minWidth: 0 }}>
                  <b className="ellip">{d.customer.name}</b>
                  <span className="xs muted num">{`${d.orderCode} · chốt ${hourMinute(d.claimedAt)} · ${d.claimedBy.name}`}</span>
                </span>
              ),
            },
            { key: "items", header: "Món", cell: (d) => itemsText(d.items) },
            {
              key: "total",
              header: "Tổng",
              align: "right",
              cell: (d) => <span className="money">{formatMoney(d.grandTotal)}</span>,
            },
            {
              key: "exp",
              header: "Hết hạn",
              align: "right",
              cell: (d) => {
                const exp = expiryText(d.expiresAt, now);
                return exp.soon ? <span className="err-text bold">{exp.text}</span> : exp.text;
              },
            },
            {
              key: "ask",
              header: "Xin địa chỉ",
              cell: (d) => {
                const chip = askChip(d.ask);
                return (
                  <span className="stack-sm" style={{ gap: 0 }}>
                    <span className={chip.cls}>{chip.label}</span>
                    {chip.reason !== null && <span className="xs">{chip.reason}</span>}
                  </span>
                );
              },
            },
            {
              key: "reply",
              header: "Khách trả lời",
              cell: (d) =>
                d.customerRepliedAfterAsk ? (
                  <span className="chip chip-ok">Đã trả lời</span>
                ) : (
                  <span className="muted small">Chưa</span>
                ),
            },
            {
              key: "act",
              header: <span className="sr-only">Thao tác</span>,
              cell: (d) => {
                if (d.customerRepliedAfterAsk) return <OpenConversation d={d} />;
                const o = rowOutcome(d.orderId);
                const why = noRemind ?? (d.canRemind.allowed ? null : (d.canRemind.reason ?? "Chưa nhắc được"));
                return (
                  <div className="act" style={{ justifyItems: "end" }}>
                    <Button
                      variant="text"
                      aria-label={`Nhắc ${d.orderCode}`}
                      disabled={why !== null || write.pending}
                      onClick={() => void remind([d.orderId])}
                    >
                      Nhắc
                    </Button>
                    {o !== undefined ? (
                      <span className="reason">
                        {o.outcome === "queued" ? "Đã xếp tin nhắc" : (o.reason ?? "Bỏ qua")}
                      </span>
                    ) : (
                      why !== null && <span className="reason">{why}</span>
                    )}
                  </div>
                );
              },
            },
          ]}
        />
      )}
    </div>
  );
}
