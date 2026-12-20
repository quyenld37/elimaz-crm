// Thẻ khách của khung phải Hộp chat (Task 725, mẫu src/mau1812/ChatScreen.tsx CustomerPanel; chức năng từ màn cũ
// 41cddb47 CustomerCard, CallResultDialog): tên, dòng "khách mới · nền tảng", nút ⋯ (Gọi điện, Ghi kết quả cuộc gọi,
// Đặt / Bỏ không liên hệ, Xem hai hồ sơ trùng), nhãn khách, SĐT, địa chỉ, mã khách, người phụ trách; hai ô số "Đã mua",
// "Đã chi"; dòng nhận/hoàn, mua gần nhất, gọi gần nhất. Số lấy nguyên từ getConversationCustomerCard (không tính lại).
// Mã khách, nhãn, địa chỉ đọc từ hồ sơ (getCustomer, chỉ khi có customer.read); SĐT chỉ có khi máy chủ trả.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MoreHorizontal } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import {
  createCallLog,
  listCustomerCalls,
  setCustomerDoNotContact,
  type CallOutcome,
  type ConversationCustomerCard,
  type CreateCallLogRequest,
  type Customer,
} from "../../../api";
import { unwrap } from "../../../app/errors";
import { useWriteAction } from "../../../app/idempotency";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "cn";
import { Clamp, FormDialog, Money, MoreTag, Num, OneLine, StatusBadge } from "../../../shared/khung";
import { RETURNS_TAG, tagTone } from "../../khach/customerRules";
import { displayPhone, shortDate } from "../../len-don/orderRules";
import { Initials } from "../parts";
import { CALL_OUTCOMES, CALL_OUTCOME_TEXT, floorPercent, localInputToIso, outcomeText } from "./labels";
import { callsKey, cardKey, remindersKey } from "./sidePanelData";

/** Lỗi của ô giờ: trống hay đã qua; null khi dùng được. */
export function timeError(v: string, now: number, empty: string): string | null {
  const iso = localInputToIso(v);
  if (iso === null) return empty;
  return Date.parse(iso) <= now ? "Giờ phải sau bây giờ." : null;
}

const MAX_CALL_NOTE = 1000;
const isOutcome = (v: string): v is CallOutcome => CALL_OUTCOMES.some((o) => o === v);

/** Ghi kết quả cuộc gọi: sáu kết quả; "Hẹn gọi lại" bắt buộc giờ (máy chủ tự tạo nhắc việc); ghi chú tùy chọn. */
function CallResultDialog(p: {
  customerId: string;
  conversationId: string;
  who: string;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const [outcome, setOutcome] = useState<CallOutcome | null>(null);
  const [at, setAt] = useState("");
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const write = useWriteAction((key, body: CreateCallLogRequest) =>
    unwrap(
      createCallLog({
        path: { id: p.customerId },
        body,
        headers: { "Idempotency-Key": key },
      }),
    ),
  );
  const save = async () => {
    if (outcome === null) {
      setErr("Chọn kết quả cuộc gọi.");
      return;
    }
    let callbackAt: string | null = null;
    if (outcome === "callback") {
      const e = timeError(at, Date.now(), "Chọn giờ gọi lại.");
      setErr(e);
      callbackAt = localInputToIso(at);
      if (e !== null || callbackAt === null) return;
    }
    const n = note.trim();
    const r = await write.run({
      outcome,
      conversationId: p.conversationId,
      ...(callbackAt === null ? {} : { callbackAt }),
      ...(n === "" ? {} : { note: n }),
    });
    if (r.ok) p.onSaved();
  };
  return (
    <FormDialog
      open
      onOpenChange={p.onOpenChange}
      title="Kết quả cuộc gọi"
      description={p.who}
      submitLabel="Lưu"
      busy={write.pending}
      error={write.message ?? undefined}
      onSubmit={() => void save()}
    >
      <RadioGroup
        aria-label="Kết quả"
        value={outcome ?? ""}
        onValueChange={(v) => {
          if (isOutcome(v)) setOutcome(v);
          setErr(null);
        }}
      >
        {CALL_OUTCOMES.map((o) => (
          <div key={o} className="flex items-center gap-2">
            <RadioGroupItem id={`kq-${o}`} value={o} />
            <Label htmlFor={`kq-${o}`}>{CALL_OUTCOME_TEXT[o]}</Label>
          </div>
        ))}
      </RadioGroup>
      {outcome === null && err !== null && <FieldError>{err}</FieldError>}
      {outcome === "callback" && (
        <Field data-invalid={err !== null}>
          <FieldLabel htmlFor="goi-lai">Gọi lại lúc *</FieldLabel>
          <Input
            id="goi-lai"
            type="datetime-local"
            value={at}
            aria-invalid={err !== null}
            onChange={(e) => {
              setAt(e.target.value);
              setErr(null);
            }}
          />
          {err !== null && <FieldError>{err}</FieldError>}
        </Field>
      )}
      <Field>
        <FieldLabel htmlFor="kq-ghi-chu">Ghi chú</FieldLabel>
        <Textarea
          id="kq-ghi-chu"
          placeholder="VD: Khách hẹn nhận hàng chiều mai"
          maxLength={MAX_CALL_NOTE}
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
          }}
        />
      </Field>
      <p className="text-xs text-muted-foreground">
        Lưu vào hồ sơ khách và hội thoại này; &quot;Hẹn gọi lại&quot; tự tạo nhắc việc cho bạn.
      </p>
    </FormDialog>
  );
}

/** Một dòng "nhãn · giá trị". */
function Row({ name, children, bad = false }: { name: string; children: ReactNode; bad?: boolean }) {
  return (
    <div className="flex items-baseline gap-2 text-sm">
      <span className="w-28 shrink-0 text-muted-foreground">{name}</span>
      <span className={cn("min-w-0 flex-1 wrap-anywhere", bad && "font-semibold text-st-red-fg")}>{children}</span>
    </div>
  );
}

/** Nhãn khách hiện tối đa ngần này, còn lại "+n". */
const MAX_CHIPS = 3;

export interface CustomerCardProps {
  card: ConversationCustomerCard;
  profile: Customer | undefined;
  canWriteCustomer: boolean;
  /** Ghi kết quả cuộc gọi cần conversation.reply trên Page. */
  canReply: boolean;
  conversationId: string;
  newLead: boolean;
  platform: string;
  /** Người phụ trách; undefined = chưa ai nhận. */
  assigneeName: string | undefined;
}

export function CustomerCard({
  card,
  profile,
  canWriteCustomer,
  canReply,
  conversationId,
  newLead,
  platform,
  assigneeName,
}: CustomerCardProps) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [callOpen, setCallOpen] = useState(false);
  const c = card.customer;
  const phone = c.phones?.[0];
  const shown = phone === undefined ? "" : displayPhone(phone);
  const tags = profile?.tags ?? [];
  const badReturns = tags.some((t) => t.tag.name === RETURNS_TAG);
  const dnc = useWriteAction((key, on: boolean) =>
    unwrap(
      setCustomerDoNotContact({
        path: { id: c.id },
        body: { on },
        headers: { "Idempotency-Key": key },
      }),
    ),
  );
  const calls = useQuery({
    queryKey: callsKey(c.id),
    queryFn: () => unwrap(listCustomerCalls({ path: { id: c.id }, query: { limit: 1 } })),
  });
  const last = calls.data?.items[0];
  const mergeWith = card.mergeSuggestionCustomerId;
  const profileLink = `/khach/${c.rootId}`;
  const address = profile?.addresses.find((a) => a.isDefault) ?? profile?.addresses.at(0);
  const addressText =
    address === undefined
      ? ""
      : [address.address.line, address.address.wardName, address.address.provinceName].filter(Boolean).join(", ");
  const missing = (
    <span className="text-muted-foreground">
      Chưa có
      {profile !== undefined && (
        <>
          {" · "}
          <Link to={profileLink} className="text-primary underline">
            Thêm
          </Link>
        </>
      )}
    </span>
  );
  const done = c.deliveredCount + c.returnedCount;
  const sub = [newLead ? "Khách tiềm năng mới" : "", platform].filter((x) => x !== "").join(" · ");
  const shownTags = tags.slice(0, c.doNotContact ? MAX_CHIPS - 1 : MAX_CHIPS);
  const rest = tags.slice(shownTags.length).map((t) => t.tag.name);

  return (
    <section aria-label="Khách" className="flex flex-col gap-4 p-4">
      <div className="flex min-w-0 items-center gap-3">
        <Initials name={c.name} className="size-11" />
        <div className="flex min-w-0 flex-1 flex-col">
          <Clamp text={c.name} className="font-semibold" />
          {sub !== "" && <OneLine text={sub} className="text-xs text-muted-foreground" />}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="Thao tác với khách">
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem asChild disabled={phone === undefined}>
              <a href={phone === undefined ? undefined : `tel:${shown.replace(/\s/gu, "")}`}>
                {phone === undefined ? "Gọi điện (chưa có SĐT)" : "Gọi điện"}
              </a>
            </DropdownMenuItem>
            {canReply && (
              <DropdownMenuItem
                onSelect={() => {
                  setCallOpen(true);
                }}
              >
                Ghi kết quả cuộc gọi
              </DropdownMenuItem>
            )}
            {canWriteCustomer && (
              <DropdownMenuItem
                disabled={dnc.pending}
                onSelect={() => {
                  void dnc.run(!c.doNotContact).then((r) => {
                    if (r.ok)
                      void qc.invalidateQueries({
                        queryKey: cardKey(conversationId),
                      });
                  });
                }}
              >
                {c.doNotContact ? "Bỏ cờ không liên hệ" : "Đặt không liên hệ"}
              </DropdownMenuItem>
            )}
            {mergeWith !== undefined && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onSelect={() => {
                    void navigate(`/khach/${c.rootId}/gop?voi=${mergeWith}`);
                  }}
                >
                  Xem hai hồ sơ trùng
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {(c.doNotContact || tags.length > 0) && (
        <div className="flex flex-wrap items-center gap-1">
          {c.doNotContact && <StatusBadge hue="amber">Không liên hệ</StatusBadge>}
          {shownTags.map((t) => (
            <StatusBadge
              key={t.tag.id}
              hue={t.tag.name === RETURNS_TAG ? "amber" : tagTone(t.tag.color)}
              className="max-w-36"
            >
              <OneLine text={t.tag.name} />
            </StatusBadge>
          ))}
          <MoreTag hidden={rest} />
        </div>
      )}
      {c.doNotContact && (
        <p className="text-xs text-muted-foreground">
          CRM không tự gửi tin hay nhắc lại; nhân viên vẫn nhắn, gọi được.
        </p>
      )}
      <div className="grid grid-cols-2 gap-2 text-sm">
        <div className="rounded-md bg-muted p-2">
          <div className="text-xs text-muted-foreground">Đã mua</div>
          <div className="font-semibold">
            <Num value={c.orderCount} /> đơn
          </div>
        </div>
        <div className="rounded-md bg-muted p-2">
          <div className="text-xs text-muted-foreground">Đã chi</div>
          <Money value={c.totalSpent} className="font-semibold" />
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Liên hệ</h3>
          {profile !== undefined && (
            <Button asChild variant="link" size="sm" className="h-auto p-0">
              <Link to={profileLink}>Mở hồ sơ</Link>
            </Button>
          )}
        </div>
        <Row name="SĐT">{phone === undefined ? missing : <span className="font-mono tabular-nums">{shown}</span>}</Row>
        <Row name="Địa chỉ">{addressText === "" ? missing : addressText}</Row>
        {profile?.code !== undefined && profile.code !== "" && <Row name="Mã khách">{profile.code}</Row>}
        <Row name="Người phụ trách">{assigneeName ?? <span className="text-muted-foreground">Chưa ai nhận</span>}</Row>
        <Row name="Nhận / hoàn" bad={badReturns}>
          {done > 0
            ? `nhận ${String(c.deliveredCount)} · hoàn ${String(c.returnedCount)} (${String(floorPercent(c.returnRateBp))}%)`
            : "—"}
        </Row>
        <Row name="Mua gần nhất">{c.lastOrderAt === undefined ? "—" : shortDate(c.lastOrderAt)}</Row>
        <Row name="Gọi gần nhất">
          {last === undefined ? "—" : `${shortDate(last.createdAt)} · ${outcomeText(last.outcome)}`}
        </Row>
      </div>
      {dnc.message !== null && (
        <p className="text-xs text-destructive" role="alert">
          {dnc.message}
        </p>
      )}
      {mergeWith !== undefined && (
        <p className="text-xs text-muted-foreground">
          {"Có 1 hồ sơ có thể trùng SĐT · "}
          <Link to={`/khach/${c.rootId}/gop?voi=${mergeWith}`} className="text-primary underline">
            So sánh
          </Link>
        </p>
      )}
      {callOpen && (
        <CallResultDialog
          customerId={c.id}
          conversationId={conversationId}
          who={[c.name, shown].filter((x) => x !== "").join(" · ")}
          onOpenChange={setCallOpen}
          onSaved={() => {
            setCallOpen(false);
            void qc.invalidateQueries({ queryKey: callsKey(c.id) });
            void qc.invalidateQueries({ queryKey: remindersKey() });
          }}
        />
      )}
    </section>
  );
}
