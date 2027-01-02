// Hộp tạo khóa kết nối. Khóa đầy đủ chỉ nằm trong state của hộp này: không vào bộ đệm, đường link, bộ nhớ trình duyệt hay log;
// đóng hộp là mất. Không chắc máy chủ đã tạo chưa thì báo để người dùng xem danh sách, không tự gửi lại.
import { useLayoutEffect, useRef, useState } from "react";
import { Check, Copy, KeyRound } from "lucide-react";
import { toast } from "sonner";
import { createServiceKey, type CreateServiceKeyRequest } from "../../../api";
import { ApiError, NetworkError, unwrap } from "../../../app/errors";
import { useWriteAction } from "../../../app/idempotency";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldError, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { StarText } from "@/components/ui/label";
import { INPUT, Popup, PopupBody, PopupError, PopupFooter, useLeaveBlock, useLeaveGuard } from "../../../shared/khung";
import { KEY_PERMISSIONS, MAX_NAME, validateCreate } from "./serviceKeyRules";

/** Yêu cầu đã đi mà không rõ kết quả. Kiểu riêng để lớp ghi không coi là lỗi mạng rồi tự gửi lại. */
class MaybeCreated extends Error {}
const unclear = (e: unknown) =>
  e instanceof NetworkError ||
  (e instanceof ApiError && (e.code === "already_processed" || (e.status >= 500 && e.code !== "retry_later")));

export function NewKeyDialog({ siteId, onDone, onClose }: { siteId: string; onDone: () => void; onClose: () => void }) {
  const [name, setName] = useState("");
  const [perms, setPerms] = useState<readonly string[]>(KEY_PERMISSIONS.filter((p) => p.byDefault).map((p) => p.key));
  const [checked, setChecked] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  const create = useWriteAction(async (key, body: CreateServiceKeyRequest) => {
    try {
      return await unwrap(createServiceKey({ body, headers: { "Idempotency-Key": key } }));
    } catch (e) {
      throw unclear(e) ? new MaybeCreated() : e;
    }
  });
  const lost = create.error instanceof MaybeCreated;
  const errors = checked ? validateCreate({ name, perms }) : {};
  const leave = useLeaveGuard("Khóa", "Chưa sao chép khóa", {
    text: "Đóng là không xem lại được khóa này. Lỡ mất thì thu hồi rồi tạo khóa mới.",
    leave: "Vẫn đóng",
    stay: "Ở lại",
  });
  useLeaveBlock(leave);
  // Layout: cờ đổi cùng lúc với chữ trên màn, bấm ngay sau đó không bị hỏi thừa.
  useLayoutEffect(() => {
    leave.setDirty(secret !== null && !copied);
  });

  const submit = async () => {
    setChecked(true);
    if (Object.keys(validateCreate({ name, perms })).length > 0) return;
    const r = await create.run({
      websiteId: siteId,
      name: name.trim(),
      permissions: KEY_PERMISSIONS.map((p) => p.key).filter((p) => perms.includes(p)),
    });
    if (r.ok) setSecret(r.data.secret);
    if (r.ok || r.error instanceof MaybeCreated) onDone();
  };

  if (secret !== null) {
    const close = () => {
      leave.guard(onClose);
    };
    return (
      <>
        <Popup
          icon={KeyRound}
          title="Khóa đã tạo"
          text="Khóa chỉ hiện một lần này. Sao chép rồi dán vào cấu hình của website."
          onClose={close}
        >
          <PopupBody>
            <Field className="gap-1.5">
              <FieldLabel htmlFor="new-key">Khóa {name.trim()}</FieldLabel>
              <Input
                id="new-key"
                ref={box}
                readOnly
                autoComplete="off"
                spellCheck={false}
                className={`${INPUT} font-mono`}
                placeholder="Khóa"
                value={secret}
                onFocus={(e) => {
                  e.target.select();
                }}
                onCopy={() => {
                  setCopied(true);
                }}
              />
            </Field>
            <Button
              className="h-11 w-full"
              variant={copied ? "outline" : "default"}
              onClick={() => {
                void navigator.clipboard.writeText(secret).then(
                  () => {
                    setCopied(true);
                  },
                  () => {
                    box.current?.select();
                    toast.error("Chưa sao chép được", { description: "Khóa đã bôi đen, chép tay giúp." });
                  },
                );
              }}
            >
              {copied ? <Check /> : <Copy />} {copied ? "Đã sao chép" : "Sao chép"}
            </Button>
          </PopupBody>
          <PopupFooter cancel="Xong" onCancel={close} />
        </Popup>
        {leave.ask}
      </>
    );
  }
  return (
    <Popup
      icon={KeyRound}
      title="Tạo khóa kết nối"
      text="Mỗi nơi dùng một khóa riêng, để thu hồi được từng nơi."
      busy={create.pending}
      onClose={onClose}
    >
      <PopupBody
        onEnter={() => {
          if (!lost) void submit();
        }}
      >
        {create.error !== null && (
          <PopupError>
            {lost
              ? "Có thể đã tạo khóa nhưng không nhận được khóa. Đóng hộp này, xem danh sách, thấy khóa vừa đặt tên thì thu hồi rồi tạo khóa mới."
              : create.message}
          </PopupError>
        )}
        <Field className="gap-1.5" data-invalid={errors.name !== undefined}>
          <FieldLabel htmlFor="key-name">Tên khóa *</FieldLabel>
          <Input
            id="key-name"
            autoComplete="off"
            className={INPUT}
            placeholder="Ví dụ: Website chính"
            maxLength={MAX_NAME}
            disabled={create.pending || lost}
            aria-invalid={errors.name !== undefined}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
            }}
          />
          {errors.name !== undefined && <FieldError>{errors.name}</FieldError>}
        </Field>
        <FieldSet disabled={create.pending || lost} className="gap-1">
          <FieldLegend variant="label">
            <StarText>Được làm gì *</StarText>
          </FieldLegend>
          {KEY_PERMISSIONS.map((p) => (
            <Field key={p.key} orientation="horizontal" className="items-start gap-3 py-1.5 max-md:min-h-11">
              <Checkbox
                id={p.key}
                className="mt-0.5"
                checked={perms.includes(p.key)}
                onCheckedChange={(v) => {
                  setPerms((xs) => (v === true ? [...xs, p.key] : xs.filter((x) => x !== p.key)));
                }}
              />
              <div className="min-w-0">
                <FieldLabel htmlFor={p.key} className="font-normal">
                  {p.label}
                </FieldLabel>
                {p.hint !== undefined && <FieldDescription className="text-xs">{p.hint}</FieldDescription>}
              </div>
            </Field>
          ))}
          {errors.perms !== undefined && <FieldError>{errors.perms}</FieldError>}
        </FieldSet>
      </PopupBody>
      {lost ? (
        <PopupFooter cancel="Đóng" onCancel={onClose} />
      ) : (
        <PopupFooter confirm="Tạo khóa" busy={create.pending} onCancel={onClose} onConfirm={() => void submit()} />
      )}
    </Popup>
  );
}
