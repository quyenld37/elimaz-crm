// Sửa thông tin tài khoản (mở từ tên người dùng ở menu): tên, email, SĐT, đổi mật khẩu; đăng nhập 2 lớp khóa.
// Chỉ có khi đăng nhập bằng mật khẩu (app/router.tsx).
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { KeyRound, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { changeMyPassword, getMyAccount, updateMyAccount, type MyAccount } from "../../app/authApi";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import {
  INPUT,
  ListPending,
  LockedItems,
  PageHeader,
  Section,
  TextField,
  failToast,
  useLeaveBlock,
  useLeaveGuard,
} from "../../shared/khung";
import { PasswordField } from "../../shared/PasswordField";
import { NO_PASSWORDS, passwordErrors, profileErrors, serverErrors, type Passwords } from "./accountRules";

const KEY = queryKey("identity.account");

export function AccountPage() {
  const account = useQuery({ queryKey: KEY, queryFn: getMyAccount });
  return (
    <div className="flex w-full max-w-3xl flex-col gap-6 p-4 md:p-6">
      <PageHeader title="Sửa thông tin tài khoản" />
      {account.data === undefined ? (
        <ListPending list={account} what="thông tin tài khoản" />
      ) : (
        <>
          <Profile saved={account.data} />
          <Password username={account.data.username} />
          <Section title="Đăng nhập 2 lớp">
            <LockedItems items={["Đăng nhập 2 lớp (mã OTP)"]} />
          </Section>
        </>
      )}
    </div>
  );
}

function Profile({ saved }: { saved: MyAccount }) {
  const qc = useQueryClient();
  const [draft, setDraft] = useState(saved);
  const [tried, setTried] = useState(false);
  const write = useWriteAction(updateMyAccount);
  const leave = useLeaveGuard("Thông tin tài khoản");
  useLeaveBlock(leave);
  leave.setDirty(JSON.stringify(draft) !== JSON.stringify(saved));
  const errors = tried ? profileErrors(draft) : {};

  const save = async () => {
    setTried(true);
    if (Object.keys(profileErrors(draft)).length > 0 || write.pending) return;
    const { displayName, email, phone } = draft;
    const r = await write.run({ displayName: displayName.trim(), email: email.trim(), phone: phone.trim() });
    if (!r.ok) {
      failToast("Chưa lưu được thông tin", r.error);
      return;
    }
    setDraft(r.data);
    qc.setQueryData(KEY, r.data);
    // Tên ở menu và danh sách nhân viên đổi theo.
    void qc.invalidateQueries({ queryKey: queryKey("identity.staff") });
    void qc.invalidateQueries({ queryKey: queryKey("identity.me") });
    toast.success("Đã lưu thông tin");
  };
  const set = (patch: Partial<MyAccount>) => {
    setDraft((d) => ({ ...d, ...patch }));
  };

  return (
    <Section title="Thông tin" className="flex flex-col gap-4">
      <div className="grid items-start gap-4 md:grid-cols-2">
        <Field className="gap-1.5">
          <FieldLabel htmlFor="tk-ten-dang-nhap">Tên đăng nhập</FieldLabel>
          <Input
            id="tk-ten-dang-nhap"
            className={cn(INPUT, "bg-muted")}
            autoComplete="username"
            readOnly
            value={saved.username}
          />
        </Field>
        <TextField
          id="tk-ten"
          label="Tên đầy đủ *"
          placeholder="VD: Trần Thị A"
          autoComplete="name"
          maxLength={100}
          disabled={write.pending}
          error={errors.displayName}
          value={draft.displayName}
          onChange={(e) => {
            set({ displayName: e.target.value });
          }}
        />
        <TextField
          id="tk-email"
          label="Email"
          type="email"
          placeholder="VD: ten@cuahang.vn"
          autoComplete="email"
          maxLength={200}
          disabled={write.pending}
          error={errors.email}
          value={draft.email}
          onChange={(e) => {
            set({ email: e.target.value });
          }}
        />
        <TextField
          id="tk-sdt"
          label="Số điện thoại"
          inputMode="tel"
          placeholder="VD: 0987 112 233"
          autoComplete="tel"
          maxLength={20}
          disabled={write.pending}
          error={errors.phone}
          value={draft.phone}
          onChange={(e) => {
            set({ phone: e.target.value });
          }}
        />
      </div>
      <Button className="h-10 self-end max-md:h-11" disabled={write.pending} onClick={() => void save()}>
        {write.pending ? <Spinner /> : <Save />} Lưu
      </Button>
      {leave.ask}
    </Section>
  );
}

function Password({ username }: { username: string }) {
  const [draft, setDraft] = useState<Passwords>(NO_PASSWORDS);
  const [errors, setErrors] = useState<Partial<Passwords>>({});
  const write = useWriteAction(changeMyPassword);
  const set = (patch: Partial<Passwords>) => {
    setDraft((d) => ({ ...d, ...patch }));
  };

  const save = async () => {
    if (write.pending) return;
    const found = passwordErrors(draft, username);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    const { current, next } = draft;
    setDraft(NO_PASSWORDS);
    const r = await write.run({ current, next });
    if (r.ok) {
      toast.success("Đã đổi mật khẩu");
      return;
    }
    const fields = serverErrors(r.error);
    setErrors(fields ?? {});
    failToast("Chưa đổi được mật khẩu", fields === null ? r.error : (fields.current ?? fields.next));
  };

  return (
    <Section title="Đổi mật khẩu">
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {/* Cho trình quản lý mật khẩu biết mật khẩu mới là của tài khoản nào. */}
        <div className="sr-only" aria-hidden>
          <Input tabIndex={-1} autoComplete="username" readOnly value={username} />
        </div>
        <PasswordField
          id="tk-mk-cu"
          label="Mật khẩu hiện tại *"
          placeholder="Nhập mật khẩu đang dùng"
          autoComplete="current-password"
          disabled={write.pending}
          error={errors.current}
          value={draft.current}
          onChange={(e) => {
            set({ current: e.target.value });
          }}
        />
        <PasswordField
          id="tk-mk-moi"
          label="Mật khẩu mới *"
          placeholder="Ít nhất 12 ký tự"
          autoComplete="new-password"
          disabled={write.pending}
          error={errors.next}
          value={draft.next}
          onChange={(e) => {
            set({ next: e.target.value });
          }}
        />
        <PasswordField
          id="tk-mk-lai"
          label="Nhập lại mật khẩu mới *"
          placeholder="Nhập lại đúng mật khẩu mới"
          autoComplete="new-password"
          disabled={write.pending}
          error={errors.again}
          value={draft.again}
          onChange={(e) => {
            set({ again: e.target.value });
          }}
        />
        <Button type="submit" variant="secondary" className="h-10 self-end max-md:h-11" disabled={write.pending}>
          {write.pending ? <Spinner /> : <KeyRound />} Đổi mật khẩu
        </Button>
      </form>
    </Section>
  );
}
