// Thêm và sửa khách (plan docs/plan/khach-hang.md việc 3), khung to mở bằng ?sua=moi hoặc ?sua=<mã nội bộ>.
// Thêm mới gửi một lệnh tạo. Sửa: SĐT và địa chỉ lưu ngay khi bấm; nút Lưu gửi họ tên, ngày sinh (chỉ ô đã đổi) rồi ghi
// chú. Ghi một nửa thì nói phần nào đã lưu; bấm Lưu lại chỉ gửi phần còn thiếu.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, Save, TriangleAlert, X } from "lucide-react";
import { toast } from "sonner";
import { addCustomerNote, createCustomer, getCustomer, updateCustomer, type Customer } from "../../api";
import { ApiError, errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { AreaField } from "../../shared/AreaField";
import {
  ErrorBlock,
  FullDialog,
  INPUT,
  LockedItems,
  Section,
  cleanPhone,
  displayPhone,
  failToast,
  isConflict,
  useLeaveGuard,
} from "../../shared/khung";
import { AddressList, type AddressEditor } from "./AddressList";
import { keepNoteDraft } from "./CustomerNotes";
import {
  EMPTY_DRAFT,
  addressInput,
  birthdayText,
  buildCreate,
  buildUpdate,
  mergeDraft,
  normalizePhone,
  validateAddress,
  validateBirthday,
  validateCustomer,
  validatePhone,
  type AddressDraft,
  type CustomerDraft,
  type ProfileDraft,
} from "./customerFormRules";
import { sendCustomerOp, type CustomerOp } from "./customerWrites";
import { PhoneList } from "./PhoneList";
import { PhoneTaken, ownerOf } from "./PhoneTaken";

interface Props {
  onClose: () => void;
  /** Mở popup của một khách: khách vừa thêm, hoặc khách đang giữ SĐT. */
  onOpen: (id: string) => void;
}

export function CustomerForm({ id, onClose, onOpen }: Props & { id: string | undefined }) {
  const leave = useLeaveGuard("Khách");
  /** Form đang ghi: chưa cho đóng. */
  const busy = useRef(false);
  const close = () => {
    if (!busy.current) leave.guard(onClose);
  };
  const open = (next: string) => {
    leave.guard(() => {
      onOpen(next);
    });
  };
  const title = id === undefined ? "Thêm khách hàng" : "Sửa khách hàng";
  const report = (dirty: boolean, saving: boolean) => {
    leave.setDirty(dirty);
    busy.current = saving;
  };
  const inner = { onClose: close, onOpen: open, report };
  return (
    <FullDialog title={title} text="Nhập thông tin khách rồi lưu" onClose={close}>
      <div className="flex shrink-0 items-center gap-4 border-b bg-background px-4 py-2.5 md:px-6">
        <h2 className="text-2xl font-bold tracking-tight max-md:text-base">{title}</h2>
        <Button variant="ghost" size="icon-lg" className="ml-auto" aria-label="Đóng" onClick={close}>
          <X />
        </Button>
      </div>
      {id === undefined ? <NewCustomer {...inner} onSaved={onOpen} /> : <EditLoader id={id} {...inner} />}
      {leave.ask}
    </FullDialog>
  );
}

interface Inner extends Props {
  /** Báo cho khung: còn chữ chưa lưu, đang ghi. Gọi (false, false) trước khi tự đóng form. */
  report: (dirty: boolean, busy: boolean) => void;
}

function useReport({ report }: Inner, dirty: boolean, busy: boolean) {
  useEffect(() => {
    report(dirty, busy);
  });
}

/**
 * Mỗi lúc một lần Lưu. Lưu xong thì không nhận thêm: đường link đổi chậm một nhịp, cú bấm thứ hai còn trúng nút và sẽ
 * gửi lại bằng khóa mới. `run` trả true khi đã xong hẳn.
 */
function useOnce() {
  const taken = useRef(false);
  return (run: () => Promise<boolean>) => async () => {
    if (taken.current) return;
    taken.current = true;
    taken.current = await run();
  };
}

const useRefreshCustomers = () => {
  const qc = useQueryClient();
  return () => void qc.invalidateQueries({ queryKey: queryKey("customer.changed") });
};

function Text({
  id,
  label,
  error,
  ...input
}: { id: string; label: string; error?: string | undefined } & React.ComponentProps<typeof Input>) {
  return (
    <Field className="gap-1.5" data-invalid={error !== undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input id={id} autoComplete="off" className={INPUT} aria-invalid={error !== undefined} {...input} />
      {error !== undefined && <FieldError>{error}</FieldError>}
    </Field>
  );
}

function NoteSection({
  value,
  disabled,
  onChange,
}: {
  value: string;
  disabled: boolean;
  onChange: (v: string) => void;
}) {
  return (
    <Section title="Thông tin">
      <Field className="gap-1.5">
        <FieldLabel htmlFor="kh-ghi-chu">Ghi chú</FieldLabel>
        <Textarea
          id="kh-ghi-chu"
          rows={3}
          maxLength={4000}
          placeholder="VD: khách thích form rộng, giao giờ hành chính"
          disabled={disabled}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
          }}
        />
      </Field>
    </Section>
  );
}

const LOCKED = [
  ["Khách hàng", ["Loại", "Nhóm", "Mã", "Email", "Giới tính", "Facebook", "Khách giới thiệu", "Nhân viên bán hàng"]],
  ["Thông tin", ["Tên công ty", "Mã số thuế", "Địa chỉ công ty", "Căn cước"]],
  ["Nhãn", ["Nhãn"]],
] as const;

function MoreFields() {
  return (
    <Collapsible className="flex flex-col gap-3">
      <CollapsibleTrigger asChild>
        <Button variant="ghost" className="group self-start max-md:h-11">
          Hiện thêm thông tin
          <ChevronDown className="transition-transform group-data-[state=open]:rotate-180" />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <Section title="Sẽ làm sau" className="flex flex-col gap-4">
          {LOCKED.map(([group, items]) => (
            <div key={group} className="flex flex-col gap-1.5">
              <span className="text-small font-semibold text-foreground-mid">{group}</span>
              <LockedItems items={items} />
            </div>
          ))}
        </Section>
      </CollapsibleContent>
    </Collapsible>
  );
}

function Body({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-4 md:gap-6 md:p-6">{children}</div>
    </div>
  );
}

function Footer({
  failed,
  busy,
  onCancel,
  onSave,
}: {
  failed: string | null;
  busy: boolean;
  onCancel: () => void;
  onSave: () => void;
}) {
  return (
    <footer className="shrink-0 border-t bg-background px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:px-6">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-3">
        {failed !== null && (
          <p role="alert" className="rounded-lg bg-st-red-bg px-3 py-2 text-st-red-fg">
            {failed}
          </p>
        )}
        <div className="flex justify-end gap-2 max-md:[&>*]:flex-1">
          <Button variant="outline" size="lg" className="h-11 px-4" disabled={busy} onClick={onCancel}>
            Hủy
          </Button>
          <Button size="lg" className="h-11 px-6 md:min-w-32" disabled={busy} onClick={onSave}>
            {busy ? <Spinner /> : <Save />} Lưu
          </Button>
        </div>
      </div>
    </footer>
  );
}

const warnUnfinished = () => {
  toast.warning("Chưa lưu được khách", { description: "Còn ô chưa đúng, xem chữ đỏ ở từng ô." });
};

const useNoteWrite = () =>
  useWriteAction((key, b: { id: string; body: string }) =>
    unwrap(addCustomerNote({ path: { id: b.id }, body: { body: b.body }, headers: { "Idempotency-Key": key } })),
  );

function NewCustomer(p: Inner & { onSaved: (id: string) => void }) {
  const [draft, setDraft] = useState<CustomerDraft>(EMPTY_DRAFT);
  const [wardName, setWardName] = useState("");
  const [noteText, setNoteText] = useState("");
  const [tried, setTried] = useState(false);
  const refresh = useRefreshCustomers();
  const create = useWriteAction((key, body: ReturnType<typeof buildCreate>) =>
    unwrap(createCustomer({ body, headers: { "Idempotency-Key": key } })),
  );
  const note = useNoteWrite();
  const busy = create.pending || note.pending;
  useReport(p, JSON.stringify(draft) !== JSON.stringify(EMPTY_DRAFT) || noteText.trim() !== "", busy);

  const errors = validateCustomer(draft, new Date());
  const shown = tried ? errors : {};
  // Lỗi của máy chủ về SĐT chỉ đúng với số đã gửi.
  const [sentPhone, setSentPhone] = useState("");
  const same = cleanPhone(draft.phone) === sentPhone;
  const owner = same ? ownerOf(create.error) : null;
  const set = (patch: Partial<CustomerDraft>) => {
    setDraft((d) => ({ ...d, ...patch }));
  };

  const once = useOnce();
  const save = once(async () => {
    setTried(true);
    if (Object.keys(errors).length > 0) {
      warnUnfinished();
      return false;
    }
    setSentPhone(cleanPhone(draft.phone));
    const r = await create.run(buildCreate(draft));
    if (!r.ok) {
      failToast("Chưa thêm được khách", r.error);
      return false;
    }
    const body = noteText.trim();
    const n = body === "" ? null : await note.run({ id: r.data.id, body });
    p.report(false, false);
    refresh();
    if (n !== null && !n.ok) {
      keepNoteDraft(r.data.id, body);
      toast.warning("Đã thêm khách, chưa lưu được ghi chú", {
        description: "Chữ ghi chú còn ở ô Ghi chú của khách, xem lại rồi bấm Lưu ghi chú.",
        duration: 10_000,
      });
    } else toast.success("Đã thêm khách");
    p.onSaved(r.data.id);
    return true;
  });

  return (
    <>
      <Body>
        <Section title="Khách hàng" className="flex flex-col gap-3">
          <Text
            id="kh-ten"
            label="Họ tên *"
            placeholder="Nhập họ tên khách"
            maxLength={120}
            disabled={busy}
            error={shown.fullName}
            value={draft.fullName}
            onChange={(e) => {
              set({ fullName: e.target.value });
            }}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Text
              id="kh-sdt"
              label="Số điện thoại *"
              placeholder="VD: 0912 345 678"
              inputMode="tel"
              maxLength={20}
              disabled={busy}
              error={shown.phone}
              value={draft.phone}
              onChange={(e) => {
                set({ phone: e.target.value });
              }}
            />
            <Text
              id="kh-sinh"
              label="Ngày sinh"
              placeholder="ngày/tháng/năm, VD: 20/10/1995"
              inputMode="numeric"
              maxLength={10}
              disabled={busy}
              error={shown.birthday}
              value={draft.birthday}
              onChange={(e) => {
                set({ birthday: e.target.value });
              }}
            />
          </div>
          {owner !== null && <PhoneTaken ownerId={owner} onOpen={p.onOpen} />}
          <div className="grid gap-3 sm:grid-cols-2">
            <AreaField
              label="Tỉnh, thành phố"
              value={draft.provinceCode}
              disabled={busy}
              error={shown.address !== undefined && draft.provinceCode === "" ? "Chọn tỉnh, thành phố" : undefined}
              onChange={(u) => {
                set({ provinceCode: u.code, wardCode: "" });
                setWardName("");
              }}
            />
            <AreaField
              label="Xã, phường"
              parent={draft.provinceCode}
              value={draft.wardCode}
              valueName={wardName}
              disabled={busy || draft.provinceCode === ""}
              error={shown.address !== undefined && draft.wardCode === "" ? "Chọn xã, phường" : undefined}
              onChange={(u) => {
                set({ wardCode: u.code });
                setWardName(u.name);
              }}
            />
          </div>
          <Text
            id="kh-dia-chi"
            label="Địa chỉ"
            placeholder="Số nhà, tên đường"
            maxLength={500}
            disabled={busy}
            error={shown.address}
            value={draft.line}
            onChange={(e) => {
              set({ line: e.target.value });
            }}
          />
        </Section>
        <NoteSection value={noteText} disabled={busy} onChange={setNoteText} />
        <MoreFields />
      </Body>
      <Footer
        failed={create.error !== null && owner === null && same ? create.message : null}
        busy={busy}
        onCancel={p.onClose}
        onSave={() => void save()}
      />
    </>
  );
}

function EditLoader({ id, ...p }: Inner & { id: string }) {
  const q = useQuery({
    queryKey: queryKey("customer.changed", "detail", id),
    meta: { realtimeEntity: id },
    queryFn: () => unwrap(getCustomer({ path: { id } })),
    // Sửa trên bản mới nhất, không trên bản còn nhớ.
    refetchOnMount: "always",
  });
  if (q.data !== undefined && q.isFetchedAfterMount) {
    if (q.data.deletedAt === undefined) return <EditCustomer key={q.data.id} customer={q.data} {...p} />;
    return <p className="p-6 text-muted-foreground">Khách đã bị xóa, không sửa được.</p>;
  }
  if (q.isError) return <ErrorBlock error={q.error} what="khách này" onRetry={() => void q.refetch()} />;
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-6" role="status" aria-label="Đang tải">
      <Skeleton className="h-64 rounded-xl" />
      <Skeleton className="h-32 rounded-xl" />
    </div>
  );
}

const profileOf = (c: Customer): ProfileDraft => ({ fullName: c.fullName, birthday: birthdayText(c.birthday) });

const draftOf = (a: Customer["addresses"][number]): AddressDraft => ({
  name: a.address.name,
  phone: a.address.phone === "" ? "" : displayPhone(a.address.phone),
  line: a.address.line,
  provinceCode: a.address.provinceCode ?? "",
  wardCode: a.address.wardCode ?? "",
  wardName: a.address.wardName ?? "",
});

const FIELD_NAME: Readonly<Record<keyof ProfileDraft, string>> = { fullName: "họ tên", birthday: "ngày sinh" };

function EditCustomer({ customer, ...p }: Inner & { customer: Customer }) {
  const id = customer.id;
  const qc = useQueryClient();
  const refresh = useRefreshCustomers();
  // `base` là bản mà các ô đang sửa trên đó; `shown` là bản mới nhất form biết (SĐT, địa chỉ vẽ từ đây).
  const [shown, setShown] = useState(customer);
  const [base, setBase] = useState(customer);
  const [draft, setDraft] = useState(() => profileOf(customer));
  const [noteText, setNoteText] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [phoneError, setPhoneError] = useState<string>();
  const [editor, setEditor] = useState<AddressEditor | null>(null);
  const [tried, setTried] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const update = useWriteAction((key, body: NonNullable<ReturnType<typeof buildUpdate>>) =>
    unwrap(updateCustomer({ path: { id }, body, headers: { "Idempotency-Key": key } })),
  );
  const note = useNoteWrite();
  const write = useWriteAction(sendCustomerOp);
  const [reloading, setReloading] = useState(false);
  const saving = update.pending || note.pending;
  const busy = saving || write.pending || reloading;

  const changed =
    buildUpdate(profileOf(base), draft, base.version) !== null ||
    validateBirthday(draft.birthday, new Date()) !== undefined;
  const editing = editor !== null && !sameAddress(editor);
  useReport(p, changed || editing || noteText.trim() !== "" || newPhone.trim() !== "", busy);

  /** Nhận bản máy chủ trả về: ô người khác đổi thì lấy bản mới, ô chỉ mình đổi giữ nguyên. */
  const adopt = (c: Customer) => {
    qc.setQueryData(queryKey("customer.changed", "detail", id), c);
    const merged = mergeDraft(draft, profileOf(base), profileOf(c));
    setDraft(merged.draft);
    setShown(c);
    setBase(c);
    refresh();
    return merged.dropped;
  };

  /** Người khác vừa sửa: tải bản mới, không đè. */
  const reload = async () => {
    setReloading(true);
    try {
      const c = await unwrap(getCustomer({ path: { id } }));
      const lost = adopt(c);
      if (editor?.id !== undefined) {
        const a = c.addresses.find((x) => x.id === editor.id);
        if (a === undefined) setEditor(null);
        else {
          const next = draftOf(a);
          setEditor({
            ...editor,
            version: a.version,
            base: next,
            draft: mergeDraft(editor.draft, editor.base, next).draft,
          });
        }
      }
      setNotice(
        "Người khác vừa sửa khách này. Đã tải bản mới, không ghi đè." +
          (lost.length === 0 ? "" : ` Ô ${lost.map((k) => FIELD_NAME[k]).join(", ")} đã lấy theo bản mới.`) +
          " Xem lại rồi lưu nếu còn muốn sửa.",
      );
    } catch (e) {
      setFailed(`Người khác vừa sửa khách này nhưng chưa tải được bản mới. ${errorMessage(e)}`);
    } finally {
      setReloading(false);
    }
  };

  const clearMessages = () => {
    setFailed(null);
    setNotice(null);
  };

  /** Một lệnh SĐT, địa chỉ. true: đã lưu. */
  const send = async (op: CustomerOp, title: string, ok: string) => {
    clearMessages();
    const r = await write.run(op);
    if (r.ok) {
      adopt(r.data);
      toast.success(ok);
      return true;
    }
    if (isConflict(r.error) || (r.error instanceof ApiError && r.error.status === 404)) await reload();
    else if (ownerOf(r.error) === null) setFailed(`${title}. ${errorMessage(r.error)}`);
    failToast(title, r.error);
    return false;
  };

  const addPhone = async () => {
    const value = cleanPhone(newPhone);
    if (value === "") return;
    const known = shown.identities.some((i) => i.kind === "phone" && normalizePhone(i.value) === normalizePhone(value));
    const bad = validatePhone(value) ?? (known ? "Khách đã có SĐT này" : undefined);
    setPhoneError(bad);
    if (bad !== undefined) return;
    if (await send({ id, kind: "add-phone", value }, "Chưa thêm được SĐT", "Đã thêm SĐT")) setNewPhone("");
  };
  const owner = ownerOf(write.error);

  const addressErrors = editor?.tried === true ? validateAddress(editor.draft) : {};
  const saveAddress = async () => {
    if (editor === null) return;
    setEditor({ ...editor, tried: true });
    if (Object.keys(validateAddress(editor.draft)).length > 0) return;
    const address = addressInput(editor.draft);
    const op: CustomerOp =
      editor.id === undefined
        ? { id, kind: "add-address", address, isDefault: editor.isDefault }
        : { id, kind: "edit-address", addressId: editor.id, version: editor.version, address };
    if (await send(op, "Chưa lưu được địa chỉ", "Đã lưu địa chỉ")) setEditor(null);
  };

  const birthdayError = validateBirthday(draft.birthday, new Date());
  const nameError = draft.fullName.trim() === "" ? "Nhập họ tên" : undefined;

  const once = useOnce();
  const save = once(async () => {
    setTried(true);
    clearMessages();
    if (nameError !== undefined || birthdayError !== undefined) {
      warnUnfinished();
      return false;
    }
    if (editing || newPhone.trim() !== "") {
      toast.warning("Chưa lưu được khách", {
        description: editing
          ? "Địa chỉ đang nhập dở: bấm Lưu địa chỉ hoặc Hủy địa chỉ."
          : "SĐT đang nhập dở: bấm Thêm SĐT hoặc xóa chữ trong ô.",
      });
      return false;
    }
    const patch = buildUpdate(profileOf(base), draft, base.version);
    const body = noteText.trim();
    if (patch !== null) {
      const r = await update.run(patch);
      if (!r.ok) {
        if (isConflict(r.error)) await reload();
        else setFailed(errorMessage(r.error));
        failToast("Chưa lưu được khách", r.error);
        return false;
      }
      adopt(r.data);
    }
    if (body !== "") {
      const r = await note.run({ id, body });
      if (!r.ok) {
        const title = patch === null ? "Chưa lưu được ghi chú" : "Đã lưu thông tin khách, chưa lưu được ghi chú";
        setFailed(`${title}. ${errorMessage(r.error)}`);
        failToast(title, r.error);
        return false;
      }
    }
    p.report(false, false);
    refresh();
    if (patch !== null || body !== "") toast.success("Đã lưu khách");
    p.onClose();
    return true;
  });

  return (
    <>
      <Body>
        {notice !== null && (
          <Alert role="alert">
            <TriangleAlert />
            <AlertDescription className="text-foreground">{notice}</AlertDescription>
          </Alert>
        )}
        <Section title="Khách hàng" className="flex flex-col gap-4">
          <p className="text-xs text-muted-foreground">
            SĐT và địa chỉ lưu ngay khi bấm. Họ tên, ngày sinh, ghi chú lưu khi bấm Lưu.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Text
              id="kh-ten"
              label="Họ tên *"
              placeholder="Nhập họ tên khách"
              maxLength={120}
              disabled={busy}
              error={tried ? nameError : undefined}
              value={draft.fullName}
              onChange={(e) => {
                setDraft({ ...draft, fullName: e.target.value });
              }}
            />
            <Text
              id="kh-sinh"
              label="Ngày sinh"
              placeholder="ngày/tháng/năm, VD: 20/10/1995"
              inputMode="numeric"
              maxLength={10}
              disabled={busy}
              error={tried ? birthdayError : undefined}
              value={draft.birthday}
              onChange={(e) => {
                setDraft({ ...draft, birthday: e.target.value });
              }}
            />
          </div>
          <PhoneList
            customer={shown}
            text={newPhone}
            error={phoneError}
            disabled={busy}
            onText={(v) => {
              setNewPhone(v);
              setPhoneError(undefined);
              write.reset();
            }}
            onAdd={() => void addPhone()}
            onRemove={(identityId) =>
              void send({ id, kind: "remove-phone", identityId }, "Chưa bỏ được SĐT", "Đã bỏ SĐT")
            }
          />
          {owner !== null && <PhoneTaken ownerId={owner} onOpen={p.onOpen} />}
          <AddressList
            customer={shown}
            editor={editor}
            errors={addressErrors}
            disabled={busy}
            saving={write.pending}
            onNew={() => {
              const phone = shown.identities.find((i) => i.kind === "phone")?.value;
              const d: AddressDraft = {
                name: shown.fullName,
                phone: phone === undefined ? "" : displayPhone(phone),
                line: "",
                provinceCode: "",
                wardCode: "",
                wardName: "",
              };
              setEditor({ version: 0, draft: d, base: d, isDefault: false, tried: false });
            }}
            onEdit={(a) => {
              const d = draftOf(a);
              setEditor({ id: a.id, version: a.version, draft: d, base: d, isDefault: a.isDefault, tried: false });
            }}
            onChange={setEditor}
            onSave={() => void saveAddress()}
            onDefault={(a) =>
              void send(
                { id, kind: "default-address", addressId: a.id, version: a.version },
                "Chưa đặt được mặc định",
                "Đã đặt địa chỉ mặc định",
              )
            }
            onDelete={(a) =>
              void send({ id, kind: "delete-address", addressId: a.id }, "Chưa xóa được địa chỉ", "Đã xóa địa chỉ")
            }
          />
        </Section>
        <NoteSection value={noteText} disabled={busy} onChange={setNoteText} />
        <MoreFields />
      </Body>
      <Footer failed={failed} busy={busy} onCancel={p.onClose} onSave={() => void save()} />
    </>
  );
}

const sameAddress = (e: AddressEditor) =>
  JSON.stringify(addressInput(e.draft)) === JSON.stringify(addressInput(e.base));
