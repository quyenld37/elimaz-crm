// Tab Cần nhắn: khách có mã mà website chưa tự gửi được. Nhắn khách mở Hộp chat với lời nhắn điền sẵn, nhân viên tự gửi
// rồi bấm Đã nhắn; khách chưa nhắn shop bao giờ thì chép lời nhắn và SĐT để nhắn Zalo.
import { useState } from "react";
import { useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { Check, Copy, MessageCircle, Phone } from "lucide-react";
import { toast } from "sonner";
import type { BirthdayGift, BirthdayGiftList } from "../../api";
import { useWriteAction } from "../../app/idempotency";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  EmptyBlock,
  ListPending,
  Money,
  PickAll,
  Popup,
  PopupBody,
  cleanPhone,
  displayPhone,
  failToast,
  usePerms,
} from "../../shared/khung";
import { copyCode } from "../../shared/copyCode";
import { MARK_MAX, TODO_MAX, findChat, markMessaged, reloadBirthday } from "./birthdayApi";
import { birthdayInText, dayMonth, giftMessage, lastDay, viaText } from "./birthdayRules";

export function TodoTab({ todo, canManage }: { todo: UseQueryResult<BirthdayGiftList>; canManage: boolean }) {
  const phone = useIsMobile();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const canChat = usePerms().can("conversation.read");
  const mark = useWriteAction(markMessaged);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [finding, setFinding] = useState<string | null>(null);
  const [copying, setCopying] = useState<BirthdayGift | null>(null);

  if (todo.data === undefined) return <ListPending list={todo} what="khách cần nhắn" />;
  const items = todo.data.items;
  if (items.length === 0) {
    return (
      <EmptyBlock
        title="Không còn khách nào cần nhắn"
        text="Khách sắp sinh nhật có mã mới sẽ hiện ở đây, trừ khách đã nhận qua website."
      />
    );
  }
  // Mã vừa được nhắn ở máy khác rời danh sách thì cũng rời phần đã tích.
  const picked = items.filter((g) => ticked.has(g.code)).map((g) => g.code);
  const busy = mark.pending || finding !== null;

  const done = async (codes: string[]) => {
    const r = await mark.run(codes);
    reloadBirthday(qc);
    if (!r.ok) {
      failToast("Chưa ghi được Đã nhắn", r.error);
      return;
    }
    setTicked(new Set());
    const n = r.data.marked.length;
    if (n === 0) toast.info("Mã này đã được ghi Đã nhắn từ trước");
    else toast.success(n === 1 ? "Đã ghi Đã nhắn" : `Đã ghi Đã nhắn ${String(n)} khách`);
  };
  const message = async (g: BirthdayGift) => {
    if (!canChat) {
      setCopying(g);
      return;
    }
    setFinding(g.code);
    try {
      const chat = await findChat(g);
      if (chat === null) setCopying(g);
      else await navigate(`/inbox/${encodeURIComponent(chat)}`, { state: { loiNhanSan: giftMessage(g) } });
    } catch (e) {
      failToast("Chưa mở được Hộp chat", e);
    } finally {
      setFinding(null);
    }
  };
  const tick = (codes: readonly string[], on: boolean) => {
    const next = new Set(on ? picked : picked.filter((c) => !codes.includes(c)));
    if (on) for (const c of codes) next.add(c);
    setTicked(next);
  };
  const box = (g: BirthdayGift) => (
    <Checkbox
      aria-label={`Chọn ${g.fullName}`}
      className="max-md:size-5"
      disabled={busy}
      checked={ticked.has(g.code)}
      onCheckedChange={(v) => {
        tick([g.code], v === true);
      }}
    />
  );
  const actions = (g: BirthdayGift) => (
    <div className="flex justify-end gap-2 max-md:[&>*]:flex-1">
      <Button variant="outline" className="max-md:h-11" disabled={busy} onClick={() => void message(g)}>
        {finding === g.code ? <Spinner /> : <MessageCircle />} Nhắn khách
      </Button>
      {canManage && (
        <Button variant="outline" className="max-md:h-11" disabled={busy} onClick={() => void done([g.code])}>
          <Check /> Đã nhắn
        </Button>
      )}
    </div>
  );

  return (
    <>
      {canManage && picked.length > 0 && (
        <div className="flex shrink-0 flex-wrap items-center gap-3 border-b bg-muted px-4 py-2">
          <span className="font-semibold">Đã chọn {picked.length} khách</span>
          <Button className="max-md:h-11" disabled={busy || picked.length > MARK_MAX} onClick={() => void done(picked)}>
            {mark.pending ? <Spinner /> : <Check />} Đã nhắn
          </Button>
          {picked.length > MARK_MAX && <span className="text-destructive">Mỗi lần tối đa {MARK_MAX} khách</span>}
        </div>
      )}
      <div className="min-h-0 flex-1 md:overflow-auto [&_[data-slot=table-container]]:overflow-visible">
        {phone ? (
          <ul className="divide-y divide-input">
            {items.map((g) => (
              <li key={g.code} className="flex flex-col gap-2 p-3">
                <div className="flex items-start gap-3">
                  {canManage && <span className="flex h-6 items-center">{box(g)}</span>}
                  <div className="min-w-0 flex-1">
                    <div className="line-clamp-2 font-semibold break-words">{g.fullName}</div>
                    <div className="text-muted-foreground tabular-nums">{displayPhone(g.phone)}</div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="font-semibold">{birthdayInText(g.birthdayIn)}</div>
                    <div className="text-muted-foreground tabular-nums">{dayMonth(g)}</div>
                  </div>
                </div>
                <div className="flex flex-wrap justify-between gap-x-3 text-small text-foreground-mid tabular-nums">
                  <span>
                    {g.code} · <Money value={g.amount} />
                  </span>
                  <span>Hạn {lastDay(g.validTo)}</span>
                  <span>Nhận qua: {viaText(g)}</span>
                </div>
                {actions(g)}
              </li>
            ))}
          </ul>
        ) : (
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-muted">
              <TableRow>
                {canManage && (
                  <TableHead className="w-10 pl-4">
                    <PickAll
                      picked={picked.length}
                      total={items.length}
                      onPickAll={(on) => {
                        tick(
                          items.map((g) => g.code),
                          on,
                        );
                      }}
                    />
                  </TableHead>
                )}
                {["Khách", "Sinh nhật", "Mã", "Số tiền", "Hạn dùng", "Đồng ý nhận qua", ""].map((h) => (
                  <TableHead key={h} className="first:pl-4">
                    {h}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((g) => (
                <TableRow key={g.code} className="border-input">
                  {canManage && <TableCell className="pl-4">{box(g)}</TableCell>}
                  <TableCell className="max-w-72 whitespace-normal first:pl-4">
                    <div className="line-clamp-2 font-semibold break-words">{g.fullName}</div>
                    <div className="text-muted-foreground tabular-nums">{displayPhone(g.phone)}</div>
                  </TableCell>
                  <TableCell>
                    <div className="font-semibold">{birthdayInText(g.birthdayIn)}</div>
                    <div className="text-muted-foreground tabular-nums">{dayMonth(g)}</div>
                  </TableCell>
                  <TableCell>
                    <Button
                      variant="ghost"
                      className="-ml-2 px-2 font-semibold"
                      aria-label={`Sao chép mã ${g.code}`}
                      onClick={() => {
                        copyCode(g.code);
                      }}
                    >
                      {g.code} <Copy className="text-muted-foreground" />
                    </Button>
                  </TableCell>
                  <TableCell className="tabular-nums">
                    <Money value={g.amount} />
                  </TableCell>
                  <TableCell className="tabular-nums">{lastDay(g.validTo)}</TableCell>
                  <TableCell>{viaText(g)}</TableCell>
                  <TableCell className="pr-4">{actions(g)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {items.length >= TODO_MAX && (
          <p className="p-4 text-center text-muted-foreground">
            Đang hiện {TODO_MAX} khách đầu. Ghi Đã nhắn xong sẽ hiện tiếp.
          </p>
        )}
      </div>
      {copying !== null && (
        <CopyMessage
          g={copying}
          why={
            canChat
              ? "Khách này chưa có hội thoại trong Hộp chat. Nhắn Zalo hoặc gọi cho khách."
              : "Bạn không có quyền xem Hộp chat. Nhắn Zalo hoặc gọi cho khách."
          }
          onClose={() => {
            setCopying(null);
          }}
        />
      )}
    </>
  );
}

function CopyMessage({ g, why, onClose }: { g: BirthdayGift; why: string; onClose: () => void }) {
  const text = giftMessage(g);
  return (
    <Popup icon={MessageCircle} title={`Nhắn ${g.fullName}`} text={why} onClose={onClose}>
      <PopupBody>
        <Textarea readOnly aria-label="Lời nhắn" className="min-h-36" value={text} />
        <div className="flex gap-2 [&>*]:flex-1">
          <Button
            variant="outline"
            className="h-10 max-md:h-11"
            onClick={() => {
              copyCode(cleanPhone(displayPhone(g.phone)), "Đã sao chép SĐT");
            }}
          >
            <Phone /> Sao chép SĐT
          </Button>
          <Button
            className="h-10 max-md:h-11"
            onClick={() => {
              copyCode(text, "Đã sao chép lời nhắn");
            }}
          >
            <Copy /> Sao chép lời nhắn
          </Button>
        </div>
      </PopupBody>
    </Popup>
  );
}
