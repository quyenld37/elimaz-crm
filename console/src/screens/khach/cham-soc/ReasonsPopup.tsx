// Cài đặt: phản hồi của khách (việc 5). Mỗi thay đổi lưu ngay; mục đã dùng không xóa được, chỉ tắt.
import { useState } from "react";
import { ArrowDown, ArrowUp, ListChecks, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { useWriteAction } from "../../../app/idempotency";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  ListPending,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  StatusBadge,
  TextField,
  failToast,
} from "../../../shared/khung";
import { orderCareReasons, saveCareReason } from "./careApi";
import { moved, reasonError } from "./careRules";
import type { CareReason } from "../../../api";
import { useCareReasons, useCareReload } from "./useCare";

const NEW: CareReason = { id: "", name: "", happy: false, active: true };

export function ReasonsPopup({ onClose }: { onClose: () => void }) {
  const q = useCareReasons();
  const reload = useCareReload();
  const [edit, setEdit] = useState<CareReason | null>(null);
  const save = useWriteAction(saveCareReason);
  const order = useWriteAction(orderCareReasons);
  const items = q.data?.items ?? [];
  const busy = save.pending || order.pending || q.isFetching;
  const move = async (i: number, step: -1 | 1) => {
    const r = await order.run({ ids: moved(items, i, step).map((x) => x.id) });
    if (!r.ok) failToast("Chưa đổi được thứ tự", r.error);
    void reload();
  };
  const toggle = async (r: CareReason) => {
    const done = await save.run({ ...r, active: !r.active });
    if (done.ok) toast.success(`${r.active ? "Đã tắt" : "Đã bật"} ${r.name}`);
    else failToast("Chưa đổi được", done.error);
    void reload();
  };
  return (
    <Popup icon={ListChecks} title="Phản hồi của khách" text="Các nút ở phần Khách nói gì" size="md" onClose={onClose}>
      <PopupBody className="gap-3">
        {q.data === undefined ? (
          <ListPending list={q} what="danh sách phản hồi" />
        ) : (
          <ul className="divide-y rounded-lg border">
            {items.map((r, i) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 pr-3 pl-2">
                <span className="flex">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="max-md:size-9"
                    aria-label={`Đưa ${r.name} lên`}
                    disabled={busy || i === 0}
                    onClick={() => void move(i, -1)}
                  >
                    <ArrowUp />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="max-md:size-9"
                    aria-label={`Đưa ${r.name} xuống`}
                    disabled={busy || i === items.length - 1}
                    onClick={() => void move(i, 1)}
                  >
                    <ArrowDown />
                  </Button>
                </span>
                <span className="min-w-0 flex-1 basis-28 font-semibold break-words">{r.name}</span>
                <StatusBadge hue={r.happy ? "green" : "red"}>{r.happy ? "Hài lòng" : "Không hài lòng"}</StatusBadge>
                <span className="ml-auto flex items-center gap-2">
                  <Switch
                    aria-label={`Đang dùng ${r.name}`}
                    checked={r.active}
                    disabled={busy}
                    onCheckedChange={() => void toggle(r)}
                  />
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="max-md:size-9"
                    aria-label={`Sửa ${r.name}`}
                    onClick={() => {
                      setEdit(r);
                    }}
                  >
                    <Pencil />
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        )}
        <Button
          variant="outline"
          className="self-start max-md:h-11"
          disabled={q.data === undefined}
          onClick={() => {
            setEdit(NEW);
          }}
        >
          <Plus /> Thêm phản hồi
        </Button>
        <p className="text-small text-foreground-mid">
          Mục đã dùng thì không xóa được, chỉ tắt, để lịch sử không mất chữ.
        </p>
      </PopupBody>
      <PopupFooter cancel="Đóng" onCancel={onClose} />
      {edit !== null && (
        <ReasonForm
          r={edit}
          all={items}
          onClose={() => {
            setEdit(null);
          }}
        />
      )}
    </Popup>
  );
}

function ReasonForm({ r, all, onClose }: { r: CareReason; all: readonly CareReason[]; onClose: () => void }) {
  const reload = useCareReload();
  const [name, setName] = useState(r.name);
  const [happy, setHappy] = useState(r.happy);
  const [tried, setTried] = useState(false);
  const save = useWriteAction(saveCareReason);
  const error = reasonError(name, all, r.id);
  const submit = async () => {
    setTried(true);
    if (error !== undefined) return;
    const { id, ...rest } = r;
    const done = await save.run({ ...rest, name: name.trim(), happy, ...(id === "" ? {} : { id }) });
    if (!done.ok) return;
    toast.success(id === "" ? "Đã thêm phản hồi" : "Đã lưu phản hồi");
    void reload();
    onClose();
  };
  const send = () => void submit();
  return (
    <Popup
      icon={ListChecks}
      title={r.id === "" ? "Thêm phản hồi" : "Sửa phản hồi"}
      text="Hiện khi ghi kết quả Gặp được"
      busy={save.pending}
      dirty={name !== r.name || happy !== r.happy}
      onClose={onClose}
    >
      <PopupBody onEnter={send}>
        <TextField
          id="cs-ten-phan-hoi"
          label="Tên *"
          placeholder="VD: Màu khác ảnh"
          maxLength={40}
          disabled={save.pending}
          value={name}
          error={tried ? error : undefined}
          onChange={(e) => {
            setName(e.target.value);
          }}
        />
        <Label className="justify-between gap-4 rounded-lg border px-3 py-2.5 max-md:min-h-11">
          <span>
            Khách hài lòng
            <span className="mt-0.5 block text-small font-normal text-foreground-mid">
              Tắt: chọn mục này thì thêm việc Xử lý không hài lòng
            </span>
          </span>
          <Switch checked={happy} disabled={save.pending} onCheckedChange={setHappy} />
        </Label>
        {save.message !== null && <PopupError>{save.message}</PopupError>}
      </PopupBody>
      <PopupFooter confirm="Lưu" busy={save.pending} onCancel={onClose} onConfirm={send} />
    </Popup>
  );
}
