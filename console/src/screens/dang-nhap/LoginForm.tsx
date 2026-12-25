// Ô tên đăng nhập, mật khẩu: dùng ở trang đăng nhập và hộp đăng nhập lại. Gửi xong (đúng hay sai) thì xóa ô mật khẩu.
import { useRef, useState } from "react";
import { LogIn } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { login } from "../../app/authApi";
import { loginMessage } from "../../app/session";
import { INPUT } from "../../shared/khung";
import { PasswordField } from "../../shared/PasswordField";

export const TEXT_FORGOT = "Quên mật khẩu? Nhờ người quản lý đặt lại";

/** `onDone` chạy sau khi máy chủ nhận; ném lỗi thì báo ngay dưới ô. */
export function LoginForm({ onDone }: { onDone: () => Promise<void> | void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);

  const submit = async () => {
    if (sending.current) return;
    if (username.trim() === "" || password === "") {
      setError("Nhập tên đăng nhập và mật khẩu");
      return;
    }
    sending.current = true;
    setBusy(true);
    setError(undefined);
    setPassword("");
    try {
      await login({ username: username.trim(), password });
      await onDone();
    } catch (e) {
      setError(loginMessage(e));
    }
    sending.current = false;
    setBusy(false);
  };

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <Field className="gap-1.5">
        <FieldLabel htmlFor="dn-ten">Tên đăng nhập</FieldLabel>
        <Input
          id="dn-ten"
          name="username"
          className={INPUT}
          placeholder="Nhập tên đăng nhập"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={50}
          autoFocus
          disabled={busy}
          value={username}
          onChange={(e) => {
            setUsername(e.target.value);
          }}
        />
      </Field>
      <PasswordField
        id="dn-mat-khau"
        name="password"
        label="Mật khẩu"
        placeholder="Nhập mật khẩu"
        autoComplete="current-password"
        disabled={busy}
        value={password}
        onChange={(e) => {
          setPassword(e.target.value);
        }}
      />
      {error !== undefined && <FieldError>{error}</FieldError>}
      <Button type="submit" className="h-10 max-md:h-11" disabled={busy}>
        {busy ? <Spinner /> : <LogIn />} Đăng nhập
      </Button>
      <p className="text-center text-xs text-muted-foreground">{TEXT_FORGOT}</p>
    </form>
  );
}
