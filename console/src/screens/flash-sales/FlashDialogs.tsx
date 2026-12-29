// Các hộp nhỏ của một đợt: sửa món, thêm suất, và hộp hỏi lại trước khi lên lịch, đóng sớm, bỏ món, xóa đợt.
import { useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { PackagePlus, Pencil, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import type { FlashItem, FlashShortage } from "../../api";
import { useWriteAction } from "../../app/idempotency";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  PopupReload,
  TextField,
  formatCount,
  formatMoney,
  isConflict,
} from "../../shared/khung";
import { ItemFields } from "./ItemFields";
import { addSlots, reloadFlash, saveItem } from "./flashApi";
import { SLOT_MAX, between, itemDraft, itemErrors, readItem, shortagesOf } from "./flashRules";

/** Lỗi của một lệnh ghi: thiếu hàng thì ra bảng, người khác vừa đổi thì có nút tải lại. */
function WriteError({
  error,
  message,
  items,
  onClose,
}: {
  error: unknown;
  message: string | null;
  items: readonly FlashItem[];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  if (message === null) return null;
  const short = shortagesOf(error);
  if (short.length > 0) return <Shortages rows={short} items={items} />;
  if (!isConflict(error)) return <PopupError>{message}</PopupError>;
  return (
    <>
      <PopupError>Người khác vừa sửa đợt này. Tải lại rồi làm tiếp.</PopupError>
      <PopupReload
        onReload={() => {
          reloadFlash(qc);
        }}
        onClose={onClose}
      />
    </>
  );
}

function Shortages({ rows, items }: { rows: readonly FlashShortage[]; items: readonly FlashItem[] }) {
  return (
    <div className="flex flex-col gap-2">
      <PopupError>Không đủ hàng để giữ, chưa giữ món nào. Giảm số suất hoặc nhập thêm hàng.</PopupError>
      <div className="overflow-hidden rounded-lg border">
        <Table>
          <TableHeader className="bg-muted">
            <TableRow>
              <TableHead className="pl-3">Món thiếu</TableHead>
              <TableHead className="text-right">Cần</TableHead>
              <TableHead className="pr-3 text-right">Còn</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.variantId}>
                <TableCell className="pl-3 whitespace-normal">
                  {items.find((i) => i.variantId === r.variantId)?.name ?? r.sku}
                  <span className="block text-xs text-foreground-mid">{r.sku}</span>
                </TableCell>
                <TableCell className="text-right tabular-nums">{formatCount(r.need)}</TableCell>
                <TableCell className="pr-3 text-right font-semibold text-destructive tabular-nums">
                  {formatCount(r.sellable)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

/** Hỏi lại rồi mới ghi. */
export function AskWrite<B>({
  icon,
  danger = false,
  title,
  text,
  children,
  cancel = "Hủy",
  confirm,
  done,
  body,
  write: fn,
  items,
  onClose,
  onDone = onClose,
}: {
  icon: LucideIcon;
  danger?: boolean;
  title: string;
  text: string;
  children?: ReactNode;
  cancel?: string;
  confirm: string;
  /** Câu báo khi xong. */
  done: string;
  body: B;
  write: (key: string, body: B) => Promise<unknown>;
  items: readonly FlashItem[];
  onClose: () => void;
  onDone?: () => void;
}) {
  const qc = useQueryClient();
  const write = useWriteAction(fn);
  const go = async () => {
    const r = await write.run(body);
    if (!r.ok) return;
    reloadFlash(qc);
    toast.success(done);
    onDone();
  };
  return (
    <Popup
      icon={icon}
      tone={danger ? "danger" : "primary"}
      title={title}
      text={text}
      busy={write.pending}
      onClose={onClose}
    >
      <PopupBody>
        {children}
        <WriteError error={write.error} message={write.message} items={items} onClose={onClose} />
      </PopupBody>
      <PopupFooter
        cancel={cancel}
        confirm={confirm}
        icon={icon}
        danger={danger}
        focusCancel
        busy={write.pending}
        disabled={isConflict(write.error)}
        onCancel={onClose}
        onConfirm={() => void go()}
      />
    </Popup>
  );
}

export function EditItem({ saleId, item, onClose }: { saleId: string; item: FlashItem; onClose: () => void }) {
  const qc = useQueryClient();
  // Đợt tự tải lại theo giờ: giữ bản lúc mở hộp, kẻo ghi đè bản người khác vừa sửa.
  const [first] = useState(item);
  const [d, setD] = useState(() => itemDraft(item));
  const write = useWriteAction(saveItem);
  const errors = itemErrors(d, [first.listPrice]);
  const save = async () => {
    if (Object.keys(errors).length > 0) return;
    const r = await write.run({ id: saleId, itemId: first.id, version: first.version, ...readItem(d) });
    if (!r.ok) return;
    reloadFlash(qc);
    toast.success("Đã lưu món");
    onClose();
  };
  return (
    <Popup
      icon={Pencil}
      size="md"
      title="Sửa món"
      text={`${first.name}, giá thường ${formatMoney(first.listPrice)}`}
      busy={write.pending}
      dirty={JSON.stringify(d) !== JSON.stringify(itemDraft(first))}
      onClose={onClose}
    >
      <PopupBody onEnter={() => void save()}>
        <ItemFields
          d={d}
          errors={errors}
          disabled={write.pending}
          onChange={(patch) => {
            setD({ ...d, ...patch });
          }}
        />
        <WriteError error={write.error} message={write.message} items={[first]} onClose={onClose} />
      </PopupBody>
      <PopupFooter
        confirm="Lưu"
        busy={write.pending}
        disabled={isConflict(write.error)}
        onCancel={onClose}
        onConfirm={() => void save()}
      />
    </Popup>
  );
}

export function AddSlots({ saleId, item, onClose }: { saleId: string; item: FlashItem; onClose: () => void }) {
  const qc = useQueryClient();
  const [had] = useState(item.quantity);
  const [add, setAdd] = useState("");
  const [tried, setTried] = useState(false);
  const write = useWriteAction(addSlots);
  const room = SLOT_MAX - had;
  const ok = between(add, 1, room);
  const save = async () => {
    setTried(true);
    if (!ok) return;
    const r = await write.run({ id: saleId, itemId: item.id, add: Number(add), had });
    if (!r.ok) return;
    reloadFlash(qc);
    toast.success(`Đã thêm ${formatCount(Number(add))} suất`);
    onClose();
  };
  return (
    <Popup
      icon={PackagePlus}
      title="Thêm suất"
      text={`${item.name}, đang có ${formatCount(had)} suất`}
      busy={write.pending}
      dirty={add !== ""}
      onClose={onClose}
    >
      <PopupBody onEnter={() => void save()}>
        <TextField
          id="fs-them-suat"
          label="Thêm mấy suất *"
          inputMode="numeric"
          maxLength={5}
          disabled={write.pending}
          help={`Có thể bán ở kho: ${formatCount(item.sellable)}. Thêm bao nhiêu thì giữ riêng bấy nhiêu.`}
          error={tried && !ok ? `Từ 1 đến ${formatCount(room)}` : undefined}
          value={add}
          onChange={(e) => {
            setAdd(e.target.value);
          }}
        />
        <WriteError error={write.error} message={write.message} items={[item]} onClose={onClose} />
      </PopupBody>
      <PopupFooter
        confirm="Thêm suất"
        icon={PackagePlus}
        busy={write.pending}
        onCancel={onClose}
        onConfirm={() => void save()}
      />
    </Popup>
  );
}
