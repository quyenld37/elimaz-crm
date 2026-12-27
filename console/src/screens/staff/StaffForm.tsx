// Thêm, sửa nhân viên (?sua=moi | ?sua=<mã>) và đặt lại mật khẩu. Mật khẩu chỉ nằm trong ô đang gõ: không vào đường
// link, localStorage hay log.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { KeyRound, Lock, Pencil, Save, TriangleAlert, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldError, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { createStaff, resetStaffPassword, setStaffAccess, type StaffMember } from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import {
  ErrorBlock,
  INPUT,
  TextField,
  LoadingLines,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  failToast,
  isConflict,
  useLeaveGuard,
} from "../../shared/khung";
import { validatePassword } from "../../shared/passwordRules";
import { STAFF_KEY, roleOptions, useStaffData, type StaffData } from "./staffData";
import {
  EMPTY_STAFF,
  buildAccess,
  buildCreate,
  dropsOwn,
  loginName,
  serverError,
  validateNew,
  type StaffDraft,
} from "./staffFormRules";

const TEXT_CONFLICT = "Người khác vừa sửa người này. Đã tải bản mới, xem lại rồi bấm Lưu.";

const draftOf = (row: StaffMember | undefined): StaffDraft =>
  row === undefined
    ? EMPTY_STAFF
    : { ...EMPTY_STAFF, roleKey: row.roleKey ?? "", warehouseIds: row.warehouseIds ?? [] };

const sameAccess = (a: StaffDraft, b: StaffDraft) =>
  a.roleKey === b.roleKey && [...a.warehouseIds].sort().join() === [...b.warehouseIds].sort().join();

export function StaffForm({ row, onClose }: { row: StaffMember | undefined; onClose: () => void }) {
  const source = useStaffData();
  const qc = useQueryClient();
  const leave = useLeaveGuard(row === undefined ? "Nhân viên mới" : "Nhân viên");
  // `base`: bản mà các ô đang sửa trên đó.
  const [base, setBase] = useState(row);
  const [draft, setDraft] = useState(() => draftOf(row));
  const [tried, setTried] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [sent, setSent] = useState<StaffDraft>();
  const create = useWriteAction((key, body: ReturnType<typeof buildCreate>) =>
    unwrap(createStaff({ body, headers: { "Idempotency-Key": key } })),
  );
  const edit = useWriteAction((key, b: { id: string; body: ReturnType<typeof buildAccess> }) =>
    unwrap(setStaffAccess({ path: { id: b.id }, body: b.body, headers: { "Idempotency-Key": key } })),
  );
  const write = base === undefined ? create : edit;
  const busy = write.pending;
  const dirty = !sameAccess(draft, draftOf(base)) || draft.username + draft.password + draft.displayName !== "";
  leave.setDirty(dirty);

  const all = validateNew(draft);
  const errors = !tried ? {} : base === undefined ? all : all.roleKey === undefined ? {} : { roleKey: all.roleKey };
  // Lỗi của máy chủ chỉ đúng với giá trị đã gửi.
  const server = serverError(write.error);
  const serverText = (field: "username" | "password") =>
    server?.field === field && sent?.[field] === draft[field] ? server.text : undefined;

  const set = (patch: Partial<StaffDraft>) => {
    setDraft((d) => ({ ...d, ...patch }));
  };
  const done = (text: string) => {
    leave.setDirty(false);
    toast.success(text);
    void qc.invalidateQueries({ queryKey: STAFF_KEY });
    onClose();
  };

  const send = async () => {
    setConfirming(false);
    setSent(draft);
    setConflict(false);
    if (base === undefined) {
      const r = await create.run(buildCreate(draft));
      if (r.ok) done("Đã thêm nhân viên");
      else failToast("Chưa thêm được nhân viên", serverError(r.error)?.text ?? r.error);
      return;
    }
    const r = await edit.run({ id: base.id, body: buildAccess(draft, base.version) });
    if (r.ok) {
      done("Đã lưu nhóm quyền và kho");
      return;
    }
    failToast("Chưa lưu được", isConflict(r.error) ? TEXT_CONFLICT : r.error);
    if (isConflict(r.error) || (r.error instanceof ApiError && r.error.status === 404)) {
      // Không đè: lấy bản mới rồi để người dùng xem lại.
      const next = await source.fresh(base.id);
      if (next === undefined) {
        leave.setDirty(false);
        onClose();
        return;
      }
      setBase(next);
      setDraft(draftOf(next));
      setConflict(true);
      edit.reset();
    }
  };

  const save = () => {
    setTried(true);
    if (base === undefined) {
      if (Object.keys(all).length === 0) void send();
      return;
    }
    if (draft.roleKey === "") return;
    if (sameAccess(draft, draftOf(base))) {
      onClose();
    } else if (dropsOwn(base, draft.roleKey)) setConfirming(true);
    else void send();
  };

  const close = () => {
    leave.guard(onClose);
  };

  return (
    <Popup
      icon={base === undefined ? UserPlus : Pencil}
      title={base === undefined ? "Tạo mới tài khoản" : "Sửa nhân viên"}
      text={
        base === undefined
          ? "Người này đăng nhập bằng tên đăng nhập và mật khẩu"
          : [base.displayName, loginName(base)].filter(Boolean).join(" · ")
      }
      busy={busy}
      onClose={close}
    >
      <PopupBody className="gap-4">
        {source.data === undefined ? (
          source.error !== undefined ? (
            <ErrorBlock error={source.error} what="nhóm quyền và kho" onRetry={source.retry} />
          ) : (
            <LoadingLines />
          )
        ) : (
          <>
            {conflict && (
              <Alert className="border-st-amber-line bg-st-amber-bg text-st-amber-fg">
                <TriangleAlert />
                <AlertDescription className="text-st-amber-fg">{TEXT_CONFLICT}</AlertDescription>
              </Alert>
            )}
            <Access data={source.data} draft={draft} busy={busy} error={errors.roleKey} onChange={set} />
            {base === undefined && (
              <>
                <TextField
                  id="nv-dang-nhap"
                  label="Tên đăng nhập *"
                  placeholder="VD: thu.kho"
                  maxLength={50}
                  autoCapitalize="none"
                  spellCheck={false}
                  disabled={busy}
                  error={errors.username ?? serverText("username")}
                  value={draft.username}
                  onChange={(e) => {
                    set({ username: e.target.value });
                  }}
                />
                <TextField
                  id="nv-mat-khau"
                  type="password"
                  label="Mật khẩu *"
                  placeholder="Ít nhất 12 ký tự"
                  autoComplete="new-password"
                  maxLength={128}
                  disabled={busy}
                  error={errors.password ?? serverText("password")}
                  value={draft.password}
                  onChange={(e) => {
                    set({ password: e.target.value });
                  }}
                />
                <TextField
                  id="nv-ten"
                  label="Tên đầy đủ *"
                  placeholder="Nhập tên nhân viên"
                  maxLength={120}
                  disabled={busy}
                  error={errors.displayName}
                  value={draft.displayName}
                  onChange={(e) => {
                    set({ displayName: e.target.value });
                  }}
                />
                <p className="text-small text-foreground-mid">
                  Nhân viên tự vào "Sửa thông tin tài khoản" để đổi mật khẩu, thêm email, SĐT.
                </p>
              </>
            )}
          </>
        )}
        {write.error !== null && server === null && !isConflict(write.error) && (
          <PopupError>{write.message}</PopupError>
        )}
      </PopupBody>
      <PopupFooter
        confirm="Lưu"
        icon={Save}
        busy={busy}
        disabled={source.data === undefined}
        onCancel={close}
        onConfirm={save}
      />
      {confirming && base !== undefined && (
        <Popup
          icon={TriangleAlert}
          tone="warning"
          title="Quyền riêng của người này sẽ bị xóa"
          text={`${base.displayName} sẽ dùng quyền của nhóm mới`}
          onClose={() => {
            setConfirming(false);
          }}
        >
          <PopupFooter
            confirm="Đổi nhóm"
            onCancel={() => {
              setConfirming(false);
            }}
            onConfirm={() => void send()}
          />
        </Popup>
      )}
      {leave.ask}
    </Popup>
  );
}

/** Ba ô đầu của form Nhanh: Phân quyền, Cửa hàng (kho), Phòng ban (khóa). */
function Access({
  data,
  draft,
  busy,
  error,
  onChange,
}: {
  data: StaffData;
  draft: StaffDraft;
  busy: boolean;
  error: string | undefined;
  onChange: (patch: Partial<StaffDraft>) => void;
}) {
  // Kho đã đóng chỉ hiện khi người này đang được gán, để còn bỏ được.
  // Không xem được kho mà người này đang có kho: lưu thì giữ nguyên, không nói câu "tất cả kho".
  const kept = data.warehouses === null && draft.warehouseIds.length > 0;
  const warehouses = (data.warehouses ?? []).filter((w) => w.status === "active" || draft.warehouseIds.includes(w.id));
  return (
    <>
      <Field className="gap-1.5" data-invalid={error !== undefined}>
        <FieldLabel htmlFor="nv-nhom">Phân quyền *</FieldLabel>
        <Select
          value={draft.roleKey}
          disabled={busy}
          onValueChange={(v) => {
            onChange({ roleKey: v });
          }}
        >
          <SelectTrigger id="nv-nhom" aria-invalid={error !== undefined} className="w-full data-[size=default]:h-9">
            <SelectValue placeholder="Chọn nhóm quyền" />
          </SelectTrigger>
          <SelectContent>
            {roleOptions(data.roles).map((r) => (
              <SelectItem key={r.key} value={r.key}>
                {r.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {error !== undefined && <FieldError>{error}</FieldError>}
      </Field>
      <FieldSet className="gap-1.5">
        <FieldLegend variant="label" className="mb-0">
          Cửa hàng
        </FieldLegend>
        <div className="flex max-h-36 flex-col overflow-y-auto rounded-lg border border-input px-3 py-1">
          {data.warehouses === null && (
            <p className="py-2 text-foreground-mid">
              Bạn chưa được cấp quyền xem danh sách kho{kept && ". Kho đã giao giữ nguyên"}
            </p>
          )}
          {warehouses.map((w) => (
            <Label key={w.id} className="min-h-9 shrink-0 font-normal">
              <Checkbox
                checked={draft.warehouseIds.includes(w.id)}
                disabled={busy}
                onCheckedChange={(on) => {
                  onChange({
                    warehouseIds:
                      on === true ? [...draft.warehouseIds, w.id] : draft.warehouseIds.filter((x) => x !== w.id),
                  });
                }}
              />
              {w.name}
            </Label>
          ))}
        </div>
        {!kept && <FieldDescription className="text-xs">Không chọn kho nào: làm việc ở tất cả kho.</FieldDescription>}
      </FieldSet>
      <Field className="gap-1.5">
        <FieldLabel htmlFor="nv-phong">
          Phòng ban <Lock aria-label="Đang khóa, sẽ làm sau" className="size-3.5" />
        </FieldLabel>
        <Input id="nv-phong" className={INPUT} placeholder="Chọn phòng ban" disabled />
      </Field>
    </>
  );
}

export function ResetPassword({ row, onClose }: { row: StaffMember; onClose: () => void }) {
  const [password, setPassword] = useState("");
  const [tried, setTried] = useState(false);
  const [sent, setSent] = useState("");
  const write = useWriteAction((key, b: { id: string; password: string }) =>
    unwrap(
      resetStaffPassword({ path: { id: b.id }, body: { password: b.password }, headers: { "Idempotency-Key": key } }),
    ),
  );
  const server = serverError(write.error);
  const error =
    (tried ? validatePassword(password, row.username ?? "") : undefined) ??
    (sent === password ? server?.text : undefined);
  const save = async () => {
    setTried(true);
    if (validatePassword(password, row.username ?? "") !== undefined) return;
    setSent(password);
    const r = await write.run({ id: row.id, password });
    if (!r.ok) {
      failToast("Chưa đặt lại được mật khẩu", serverError(r.error)?.text ?? r.error);
      return;
    }
    toast.success("Đã đặt lại mật khẩu");
    onClose();
  };
  return (
    <Popup
      icon={KeyRound}
      tone="warning"
      title="Đặt lại mật khẩu"
      text={[row.displayName, loginName(row)].filter(Boolean).join(" · ")}
      busy={write.pending}
      onClose={onClose}
    >
      <PopupBody className="gap-3">
        <TextField
          id="nv-mat-khau-moi"
          type="password"
          label="Mật khẩu mới *"
          placeholder="Ít nhất 12 ký tự"
          autoComplete="new-password"
          maxLength={128}
          disabled={write.pending}
          error={error}
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
          }}
        />
        <p className="text-small text-foreground-mid">
          Người này bị đăng xuất khỏi mọi máy và phải đăng nhập bằng mật khẩu mới.
        </p>
        {write.error !== null && server === null && <PopupError>{write.message}</PopupError>}
      </PopupBody>
      <PopupFooter
        confirm="Đặt lại"
        icon={KeyRound}
        busy={write.pending}
        onCancel={onClose}
        onConfirm={() => void save()}
      />
    </Popup>
  );
}
