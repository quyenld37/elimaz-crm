// Popup Thêm trang (docs/plan/hop-chat.md, việc 7): dán mã, kiểm mã, rồi nối. Mã truy cập chỉ ở bộ nhớ của popup này.
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Cable, CornerDownRight, Eye, EyeOff, KeyRound } from "lucide-react";
import { toast } from "sonner";
import { checkPancakePage, connectPancakePage, type ChannelAccount, type PancakePageCheck } from "../../api";
import { unwrap } from "../../app/errors";
import { outcomeUnknown, useWriteAction } from "../../app/idempotency";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { INPUT, Popup, PopupBody, PopupError, PopupFooter, StatusBadge, TextField } from "../../shared/khung";
import { PlatformIcon } from "../../shared/PlatformIcon";
import { PLATFORM_LABEL, platformOf } from "../../shared/platform";
import { addPageError, afterConnect, pageIdError } from "./channelRules";

const STEP = "flex gap-2";

export function AddPage({
  pages,
  onDone,
  onReload,
  onClose,
}: {
  pages: readonly ChannelAccount[];
  onDone: (page: ChannelAccount) => void;
  /** Chưa rõ máy chủ nối chưa: tải lại danh sách. */
  onReload: () => void;
  onClose: () => void;
}) {
  const [pageId, setPageId] = useState("");
  const [token, setToken] = useState("");
  const [shown, setShown] = useState(false);
  const [name, setName] = useState("");
  const [found, setFound] = useState<PancakePageCheck>();
  const id = pageId.trim();
  const secret = token.trim();
  const idError = pageIdError(id);

  const check = useMutation({
    mutationFn: () => unwrap(checkPancakePage({ body: { pageId: id, token: secret } })),
    onSuccess: (r) => {
      setFound(r);
      setName(r.name ?? "");
    },
  });
  const connect = useWriteAction((key, body: { pageId: string; token: string; name: string }) =>
    unwrap(connectPancakePage({ body, headers: { "Idempotency-Key": key } })),
  );
  const busy = check.isPending || connect.pending;
  const canCheck = id !== "" && idError === undefined && secret !== "" && !busy;
  const canConnect = name.trim() !== "" && !busy;

  const onCheck = () => {
    if (canCheck) check.mutate();
  };
  const onConnect = async () => {
    if (!canConnect) return;
    const r = await connect.run({ pageId: id, token: secret, name: name.trim() });
    if (r.ok) {
      toast.success(`Đã nối ${r.data.name}`, { description: "Tin 7 ngày gần nhất đang kéo về hộp chat." });
      onDone(r.data);
    } else if (outcomeUnknown(r.error)) onReload();
  };

  const platform = platformOf({ channel: "pancake", externalId: id });
  return (
    <Popup
      icon={Cable}
      title="Thêm trang"
      text="Trang phải có sẵn trong Pancake, gói còn hạn"
      size="md"
      busy={busy}
      dirty={pageId !== "" || token !== ""}
      onClose={onClose}
    >
      {found === undefined ? (
        <PopupBody onEnter={onCheck}>
          <div className="flex flex-col gap-2 rounded-lg bg-muted px-3 py-2.5 text-small text-foreground-mid">
            <span className="font-semibold text-foreground">Lấy mã ở Pancake</span>
            <span className={STEP}>
              <CornerDownRight className="size-4 shrink-0" /> Mở trang cần nối, vào Cài đặt → Công cụ
            </span>
            <span className={STEP}>
              <CornerDownRight className="size-4 shrink-0" /> Chép Mã trang và Mã truy cập, dán vào đây
            </span>
          </div>
          <TextField
            id="page-id"
            label="Mã trang"
            placeholder="VD: 1023456789"
            value={pageId}
            error={idError}
            disabled={busy}
            onChange={(e) => {
              setPageId(e.target.value);
            }}
          />
          <Field className="gap-1.5">
            <FieldLabel htmlFor="page-token">Mã truy cập</FieldLabel>
            <InputGroup className={INPUT}>
              <InputGroupAddon>
                <KeyRound />
              </InputGroupAddon>
              <InputGroupInput
                id="page-token"
                type={shown ? "text" : "password"}
                placeholder="Dán mã truy cập"
                autoComplete="new-password"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={4096}
                value={token}
                disabled={busy}
                onChange={(e) => {
                  setToken(e.target.value);
                }}
              />
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  size="icon-sm"
                  aria-label={shown ? "Ẩn mã truy cập" : "Hiện mã truy cập"}
                  aria-pressed={shown}
                  onClick={() => {
                    setShown((v) => !v);
                  }}
                >
                  {shown ? <EyeOff /> : <Eye />}
                </InputGroupButton>
              </InputGroupAddon>
            </InputGroup>
            <FieldDescription className="text-xs">Lưu dạng mã hóa, lưu xong không ai xem lại được</FieldDescription>
          </Field>
          {check.error !== null && <PopupError>{addPageError(check.error)}</PopupError>}
        </PopupBody>
      ) : (
        <PopupBody onEnter={() => void onConnect()}>
          <div className="flex items-center gap-3 rounded-lg border p-3">
            <Avatar className="size-11">
              <AvatarFallback className="font-semibold">
                {(name.trim() || PLATFORM_LABEL[platform]).slice(0, 1).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{name.trim() || id}</p>
              <p className="flex items-center gap-1.5 text-small text-foreground-mid">
                <PlatformIcon platform={platform} decorative className="size-4" /> {PLATFORM_LABEL[platform]} · đọc được
                hội thoại
              </p>
            </div>
            <StatusBadge hue="green">Mã đúng</StatusBadge>
          </div>
          {found.name === undefined && (
            <TextField
              id="page-name"
              label="Tên trang"
              placeholder="VD: ELIMAZ Official"
              help="Pancake chưa cho biết tên trang này"
              maxLength={200}
              value={name}
              disabled={busy}
              onChange={(e) => {
                setName(e.target.value);
              }}
            />
          )}
          <div className="flex flex-col gap-1.5 text-small text-foreground-mid">
            <span className="font-semibold text-foreground">Sau khi nối</span>
            {afterConnect(pages.find((p) => p.channel === "pancake" && p.externalId === id)).map((line) => (
              <span key={line}>{line}</span>
            ))}
          </div>
          {connect.error !== null && !connect.pending && <PopupError>{addPageError(connect.error)}</PopupError>}
        </PopupBody>
      )}
      {found === undefined ? (
        <PopupFooter confirm="Kiểm tra" busy={busy} disabled={!canCheck} onCancel={onClose} onConfirm={onCheck} />
      ) : (
        <PopupFooter
          cancel="Quay lại"
          confirm="Nối trang"
          busy={busy}
          disabled={!canConnect}
          onCancel={() => {
            setFound(undefined);
            connect.reset();
          }}
          onConfirm={() => void onConnect()}
        />
      )}
    </Popup>
  );
}
