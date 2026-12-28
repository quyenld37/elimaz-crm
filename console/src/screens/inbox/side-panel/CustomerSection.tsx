// Khối Khách của tab Thông tin: tên, SĐT, số liệu, Thao tác, thêm SĐT tại chỗ. Block là khung chung của các khối.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { ChevronDown, Copy, Phone, Plus } from "lucide-react";
import { toast } from "sonner";
import {
  addCustomerIdentity,
  listCustomerCalls,
  setCustomerDoNotContact,
  type ConversationCustomerCard,
  type ConversationDetail,
} from "../../../api";
import { ApiError, unwrap } from "../../../app/errors";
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
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import {
  Fact,
  INPUT,
  LockedItem,
  Money,
  StatusBadge,
  cleanPhone,
  displayPhone,
  failToast,
  formatCount,
  formatDate,
} from "../../../shared/khung";
import { isMasked } from "../../../shared/phone";
import { idem, refreshConversation } from "../conversation/messageWrites";
import { CallDialog } from "./CallDialog";
import { customerPrivate } from "./infoRules";
import { callsKey, cardKey } from "./keys";
import { outcomeText } from "./labels";

export function Block({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-3 p-4">
      <div className="flex items-center gap-2">
        <h3 className="mr-auto text-base font-semibold">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function CustomerSection({
  card,
  detail,
  can,
}: {
  card: ConversationCustomerCard;
  detail: ConversationDetail;
  can: (p: string) => boolean;
}) {
  const qc = useQueryClient();
  const info = card.customer;
  const conversationId = detail.conversation.id;
  const secret = customerPrivate(info, can("customer.read"));
  const canWrite = can("customer.write");
  const canDetail = can("customer.detail");
  const [dialog, setDialog] = useState(false);
  const calls = useQuery({
    queryKey: callsKey(conversationId),
    queryFn: () => unwrap(listCustomerCalls({ path: { id: info.rootId }, query: { limit: 1 } })),
    enabled: secret !== null,
    meta: { realtimeEntity: conversationId },
  });
  const dnc = useWriteAction((key, b: { id: string; on: boolean }) =>
    unwrap(setCustomerDoNotContact({ path: { id: b.id }, body: { on: b.on }, headers: idem(key) })),
  );
  const toggleDnc = async () => {
    const on = !info.doNotContact;
    const r = await dnc.run({ id: info.rootId, on });
    if (r.ok) toast.success(on ? "Đã đặt không liên hệ" : "Đã bỏ không liên hệ");
    else failToast("Chưa đổi được cờ không liên hệ", r.error);
    void qc.invalidateQueries({ queryKey: cardKey(conversationId) });
    refreshConversation(qc, conversationId);
  };
  const last = calls.data?.items[0];
  const phone = secret?.phones.find((p) => !isMasked(p));
  const newLead = detail.conversation.newLead === true;

  return (
    <Block
      title="Khách"
      aside={
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="max-md:h-11" disabled={dnc.pending}>
              {dnc.pending && <Spinner />} Thao tác <ChevronDown />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            {phone !== undefined && (
              <DropdownMenuItem asChild className="py-1.5 max-md:py-2.5">
                <a href={`tel:${cleanPhone(phone)}`}>Gọi điện</a>
              </DropdownMenuItem>
            )}
            {can("conversation.reply") && (
              <DropdownMenuItem
                className="py-1.5 max-md:py-2.5"
                onSelect={() => {
                  setDialog(true);
                }}
              >
                Ghi kết quả cuộc gọi
              </DropdownMenuItem>
            )}
            {canWrite && (
              <DropdownMenuItem className="py-1.5 max-md:py-2.5" onSelect={() => void toggleDnc()}>
                {info.doNotContact ? "Bỏ không liên hệ" : "Đặt không liên hệ"}
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <LockedItem text="Gộp khách" />
            <LockedItem text="Xem hai hồ sơ trùng" />
          </DropdownMenuContent>
        </DropdownMenu>
      }
    >
      <div className="flex flex-col gap-1.5">
        <p className="truncate text-sm font-semibold" title={info.name}>
          {info.name}
        </p>
        {(info.doNotContact || newLead || secret?.oftenReturns === true) && (
          <div className="flex flex-wrap gap-1.5">
            {info.doNotContact && <StatusBadge hue="red">Không liên hệ</StatusBadge>}
            {secret?.oftenReturns === true && <StatusBadge hue="orange">Hay hoàn</StatusBadge>}
            {newLead && <StatusBadge hue="violet">Khách tiềm năng mới</StatusBadge>}
          </div>
        )}
        {secret !== null && (
          <>
            {secret.phones.map((p) =>
              // Số đang che: không gọi, không sao chép được.
              isMasked(p) ? (
                <p key={p} className="text-sm tabular-nums">
                  {displayPhone(p)}
                </p>
              ) : (
                <div key={p} className="flex items-center gap-1">
                  <Button asChild variant="link" className="h-auto px-0 text-primary-strong tabular-nums max-md:h-11">
                    <a href={`tel:${cleanPhone(p)}`}>
                      <Phone /> {displayPhone(p)}
                    </a>
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="max-md:size-11"
                    aria-label={`Sao chép số ${displayPhone(p)}`}
                    onClick={() => {
                      navigator.clipboard.writeText(p).then(
                        () => toast.success("Đã sao chép số điện thoại"),
                        () => {
                          failToast("Chưa sao chép được", "Trình duyệt không cho sao chép");
                        },
                      );
                    }}
                  >
                    <Copy />
                  </Button>
                </div>
              ),
            )}
            {secret.phones.length === 0 && (
              <AddPhone customerId={info.rootId} conversationId={conversationId} canWrite={canWrite} />
            )}
          </>
        )}
      </div>
      {secret !== null && (
        <>
          {secret.orderCount === 0 && last === undefined && !calls.isError ? (
            <p className="text-sm text-foreground-mid">Chưa mua lần nào</p>
          ) : (
            <dl className="grid grid-cols-2 gap-x-3 gap-y-2">
              <Fact {...STAT} label="Số đơn · tỷ lệ hoàn">
                {formatCount(secret.orderCount)} · {secret.returnRate}
              </Fact>
              <Fact {...STAT} label="Đã chi">
                <Money value={secret.totalSpent} />
              </Fact>
              <Fact {...STAT} label="Mua gần nhất">
                {secret.lastOrderAt === undefined ? "Chưa mua" : formatDate(secret.lastOrderAt)}
              </Fact>
              <Fact {...STAT} label="Gọi gần nhất">
                {calls.data === undefined ? (
                  calls.isError ? (
                    "Chưa tải được"
                  ) : (
                    <Skeleton className="h-4 w-24" />
                  )
                ) : last === undefined ? (
                  "Chưa gọi"
                ) : (
                  `${formatDate(last.createdAt)} · ${outcomeText(last.outcome)}`
                )}
              </Fact>
            </dl>
          )}
          {canDetail && (
            <Button asChild variant="outline" size="sm" className="self-start max-md:h-11">
              <Link to={`/khach/${info.rootId}`}>Mở hồ sơ</Link>
            </Button>
          )}
        </>
      )}
      {dialog && (
        <CallDialog
          customerId={info.rootId}
          customerName={info.name}
          conversationId={conversationId}
          onClose={() => {
            setDialog(false);
          }}
        />
      )}
    </Block>
  );
}

const STAT = {
  className: "min-w-0",
  labelClassName: "text-xs text-muted-foreground",
  valueClassName: "text-sm tabular-nums",
};

/** Khách chưa có SĐT: thêm tại chỗ. Số đã thuộc hồ sơ khác thì chỉ báo và cho mở hồ sơ đó. */
function AddPhone({
  customerId,
  conversationId,
  canWrite,
}: {
  customerId: string;
  conversationId: string;
  canWrite: boolean;
}) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const write = useWriteAction((key, b: { id: string; value: string }) =>
    unwrap(addCustomerIdentity({ path: { id: b.id }, body: { kind: "phone", value: b.value }, headers: idem(key) })),
  );
  const e = write.error;
  const owner = e instanceof ApiError && e.code === "identity_taken" ? e.details.ownerId : undefined;
  if (!canWrite) return <p className="text-xs text-muted-foreground">Chưa có số điện thoại</p>;
  if (!open) {
    return (
      <Button
        variant="outline"
        size="sm"
        className="self-start max-md:h-11"
        onClick={() => {
          setOpen(true);
        }}
      >
        <Plus /> Thêm SĐT
      </Button>
    );
  }
  const save = async () => {
    const value = cleanPhone(text);
    if (value === "") return;
    const r = await write.run({ id: customerId, value });
    if (!r.ok) return;
    toast.success("Đã thêm SĐT");
    await qc.invalidateQueries({ queryKey: cardKey(conversationId) });
  };
  // Hai nút nằm ngoài Field để không nhuộm đỏ theo ô khi có lỗi.
  return (
    <div className="flex flex-col gap-2">
      <Field className="gap-1.5" data-invalid={write.message !== null}>
        <FieldLabel htmlFor="chat-sdt">Số điện thoại</FieldLabel>
        <Input
          id="chat-sdt"
          inputMode="tel"
          autoComplete="off"
          autoFocus
          maxLength={20}
          placeholder="VD: 0912 345 678"
          className={INPUT}
          disabled={write.pending}
          aria-invalid={write.message !== null}
          value={text}
          onChange={(ev) => {
            setText(ev.target.value);
            write.reset();
          }}
          onKeyDown={(ev) => {
            if (ev.key === "Enter") void save();
          }}
        />
        {typeof owner === "string" ? (
          <FieldError>
            SĐT này đã có ở hồ sơ khác.{" "}
            <Link to={`/khach/${owner}`} className="font-semibold underline">
              Mở hồ sơ đó
            </Link>
          </FieldError>
        ) : (
          write.message !== null && <FieldError>{write.message}</FieldError>
        )}
      </Field>
      <div className="flex justify-end gap-2">
        <Button
          variant="outline"
          className="max-md:h-11"
          disabled={write.pending}
          onClick={() => {
            setOpen(false);
            setText("");
            write.reset();
          }}
        >
          Hủy
        </Button>
        <Button
          variant="secondary"
          className="max-md:h-11"
          disabled={write.pending || text.trim() === ""}
          onClick={() => void save()}
        >
          {write.pending && <Spinner />} Lưu
        </Button>
      </div>
    </div>
  );
}
