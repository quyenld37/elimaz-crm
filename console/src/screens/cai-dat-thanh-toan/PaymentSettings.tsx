// Màn Tài khoản ngân hàng: tài khoản nhận tiền qua SePay, địa chỉ webhook, hạn thanh toán, hai công tắc
// (docs/plan/thanh-toan-truc-tuyen.md, việc 1). Kiểm tra kết nối: máy chủ hỏi SePay ở việc nền, màn hỏi lại tài khoản tới khi
// lần kiểm có kết quả.
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Landmark, Pencil, Plus, RefreshCw, Save, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import {
  checkPaymentAccount,
  getPaymentSettings,
  listPaymentAccounts,
  putPaymentSettings,
  type PaymentAccount,
  type PaymentSettings as Settings,
  type PutPaymentSettingsRequest,
} from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  EmptyBlock,
  ErrorBlock,
  INPUT,
  LoadingLines,
  LockedItems,
  Section,
  StatusBadge,
  failToast,
  isConflict,
} from "../../shared/khung";
import { SettingsPage } from "../../shared/SettingsPage";
import { BankAccountForm } from "./BankAccountForm";
import {
  CHECK_POLL,
  CHECK_WAIT,
  canEnable,
  checkDone,
  checkText,
  connectionLine,
  payError,
  validateExpiry,
  webhookMissing,
} from "./payRules";

const ACCOUNTS = queryKey("cash.payment_account", "list");
const SETTINGS = queryKey("cash.payment_settings");
const LATER = ["MoMo", "Thêm tài khoản thứ hai", "Nhà cung cấp khác"];

export function PaymentSettings() {
  return (
    <SettingsPage title="Tài khoản ngân hàng" className="max-w-4xl">
      {() => <Blocks />}
    </SettingsPage>
  );
}

function Blocks() {
  const accounts = useQuery({ queryKey: ACCOUNTS, queryFn: async () => (await unwrap(listPaymentAccounts())).items });
  const settings = useQuery({ queryKey: SETTINGS, queryFn: () => unwrap(getPaymentSettings()) });
  return (
    <>
      <Accounts list={accounts.data} error={accounts.error} onReload={accounts.refetch} />
      {settings.data !== undefined && accounts.data !== undefined ? (
        <Switches saved={settings.data} account={accounts.data[0]} />
      ) : settings.isError && settings.data === undefined ? (
        <ErrorBlock error={settings.error} what="cài đặt thanh toán" onRetry={() => void settings.refetch()} />
      ) : (
        !accounts.isError && <LoadingLines />
      )}
      <LockedItems items={LATER} />
    </>
  );
}

function Accounts({
  list,
  error,
  onReload,
}: {
  list: readonly PaymentAccount[] | undefined;
  error: unknown;
  onReload: () => unknown;
}) {
  /** null: đóng; "": thêm mới; còn lại là mã tài khoản đang sửa. */
  const [editing, setEditing] = useState<string | null>(null);
  const full = list !== undefined && list.length > 0;
  return (
    <Section
      title="Tài khoản nhận tiền"
      className="flex flex-col gap-4"
      aside={
        <Button
          size="sm"
          className="max-md:h-11"
          disabled={list === undefined || full}
          onClick={() => {
            setEditing("");
          }}
        >
          <Plus /> Thêm mới
        </Button>
      }
    >
      {list === undefined ? (
        error === null ? (
          <LoadingLines />
        ) : (
          <ErrorBlock error={error} what="tài khoản nhận tiền" onRetry={() => void onReload()} />
        )
      ) : !full ? (
        <EmptyBlock icon={Landmark} title="Chưa nối" text="Thêm tài khoản ngân hàng nhận tiền để bắt đầu." />
      ) : (
        list.map((a) => (
          <Account
            key={a.id}
            account={a}
            onEdit={() => {
              setEditing(a.id);
            }}
            onReload={onReload}
          />
        ))
      )}
      {full && <p className="text-small text-muted-foreground">Đợt này dùng một tài khoản.</p>}
      {editing !== null && (
        <BankAccountForm
          account={list?.find((a) => a.id === editing)}
          onClose={() => {
            setEditing(null);
          }}
          onDone={onReload}
        />
      )}
    </Section>
  );
}

function Account({
  account: a,
  onEdit,
  onReload,
}: {
  account: PaymentAccount;
  onEdit: () => void;
  onReload: () => unknown;
}) {
  // Đang chờ kết quả lần kiểm vừa bấm: giờ kiểm trước lúc bấm ("" là chưa kiểm lần nào); null: không chờ.
  const [waiting, setWaiting] = useState<string | null>(null);
  const [late, setLate] = useState(false);
  const check = useWriteAction((key, b: { id: string }) =>
    unwrap(checkPaymentAccount({ path: { id: b.id }, headers: { "Idempotency-Key": key } })),
  );
  // Có kết quả mới (giờ kiểm đổi) là hết chờ, không cần đặt lại state.
  const pending = waiting !== null && !checkDone(a, waiting === "" ? undefined : waiting);
  const checking = check.pending || pending;
  useEffect(() => {
    if (!pending) return;
    const poll = setInterval(() => void onReload(), CHECK_POLL);
    const stop = setTimeout(() => {
      setWaiting(null);
      setLate(true);
    }, CHECK_WAIT);
    return () => {
      clearInterval(poll);
      clearTimeout(stop);
    };
  }, [pending, onReload]);
  const runCheck = async () => {
    setLate(false);
    const r = await check.run({ id: a.id });
    if (r.ok) setWaiting(a.lastCheckAt ?? "");
    else failToast("Chưa kiểm được kết nối", r.error);
  };
  const status = (
    <StatusBadge hue={a.status === "active" ? "green" : "gray"}>
      {a.status === "active" ? "Đang dùng" : "Tạm dừng"}
    </StatusBadge>
  );
  const result = checking || a.lastCheckResult === "ok" ? null : checkText(a);

  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-lg border max-md:hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Ngân hàng</TableHead>
              <TableHead>Số tài khoản</TableHead>
              <TableHead>Chủ tài khoản</TableHead>
              <TableHead>Trạng thái</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell>{a.bankName}</TableCell>
              <TableCell className="tabular-nums">{a.accountNumber}</TableCell>
              <TableCell className="whitespace-normal break-words">{a.accountName}</TableCell>
              <TableCell>{status}</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </div>
      <div className="flex flex-col gap-1 rounded-lg border p-3 md:hidden">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold">{a.bankName}</span>
          {status}
        </div>
        <span className="tabular-nums">{a.accountNumber}</span>
        <span className="text-small break-words text-foreground-mid">{a.accountName}</span>
      </div>
      <div className="flex flex-col gap-1">
        <p className="font-semibold">{connectionLine(a, new Date())}</p>
        <p className="text-small text-foreground-mid">
          {a.hasApiKey && a.hasWebhookKey ? "Đã có khóa" : "Chưa đủ khóa"}
        </p>
        {result !== null && <p className="text-small text-destructive">{result}</p>}
        {checking && <p className="text-small text-foreground-mid">Đang kiểm kết nối với SePay…</p>}
        {late && !checking && (
          <p className="text-small text-st-amber-fg">Chưa có kết quả, bấm Kiểm tra kết nối lại sau ít phút.</p>
        )}
      </div>
      {webhookMissing(a) && (
        <p className="flex items-start gap-2 rounded-lg bg-st-amber-bg px-3 py-2 text-small text-st-amber-fg">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          Chưa thấy SePay gọi về, kiểm lại địa chỉ webhook.
        </p>
      )}
      {/* Máy chủ trả địa chỉ đầy đủ (tên miền nhận webhook khác tên miền CRM): hiện nguyên, không tự ghép. */}
      <Webhook url={a.webhookUrl} />
      <div className="flex flex-wrap gap-2 max-md:[&>*]:h-11 max-md:[&>*]:flex-1">
        <Button variant="outline" size="sm" disabled={checking || !a.hasApiKey} onClick={() => void runCheck()}>
          {checking ? <Spinner /> : <RefreshCw />} Kiểm tra kết nối
        </Button>
        <Button variant="outline" size="sm" onClick={onEdit}>
          <Pencil /> Sửa
        </Button>
      </div>
      {!a.hasApiKey && <p className="text-xs text-muted-foreground">Nhập khóa API rồi mới kiểm được kết nối.</p>}
    </div>
  );
}

function Webhook({ url }: { url: string }) {
  const copy = () => {
    void navigator.clipboard.writeText(url).then(
      () => toast.success("Đã chép địa chỉ nhận webhook"),
      () => {
        failToast("Chưa sao chép được", "Trình duyệt không cho sao chép, chọn chữ rồi chép tay");
      },
    );
  };
  return (
    <Field className="gap-1.5">
      <FieldLabel htmlFor="tt-webhook-url">Địa chỉ nhận webhook</FieldLabel>
      <InputGroup className={INPUT}>
        <InputGroupInput id="tt-webhook-url" readOnly value={url} />
        <InputGroupAddon align="inline-end">
          <Button variant="ghost" size="sm" onClick={copy}>
            <Copy /> Chép
          </Button>
        </InputGroupAddon>
      </InputGroup>
      <FieldDescription>Dán vào trang SePay.</FieldDescription>
    </Field>
  );
}

const TOGGLES = [
  { key: "webCheckoutEnabled", id: "tt-web", text: "Nhận chuyển khoản QR trên web" },
  { key: "orderLinkEnabled", id: "tt-link", text: "Cho tạo link thanh toán trên đơn" },
] as const;

function Switches({ saved, account }: { saved: Settings; account: PaymentAccount | undefined }) {
  const qc = useQueryClient();
  const save = useWriteAction((key, body: PutPaymentSettingsRequest) =>
    unwrap(putPaymentSettings({ body, headers: { "Idempotency-Key": key } })),
  );
  const [draft, setDraft] = useState<string | null>(null);
  const minutes = draft ?? String(saved.expiresMinutes);
  const error = validateExpiry(minutes);
  const dirty = minutes !== String(saved.expiresMinutes);
  const able = canEnable(account);

  const write = async (patch: Partial<Settings>, done: string) => {
    const r = await save.run({ ...saved, ...patch });
    if (r.ok) {
      qc.setQueryData(SETTINGS, r.data);
      if (patch.expiresMinutes !== undefined) setDraft(null);
      toast.success(done);
      return;
    }
    // Người khác vừa đổi: tải bản mới, giữ số đang gõ.
    if (isConflict(r.error)) await qc.invalidateQueries({ queryKey: SETTINGS });
    failToast("Chưa lưu được cài đặt thanh toán", payError(r.error));
  };

  return (
    <Section title="Bật ở đâu" className="flex flex-col gap-4">
      {TOGGLES.map((t) => (
        <div key={t.key} className="flex min-h-9 items-center justify-between gap-4">
          <Label htmlFor={t.id} className="font-normal">
            {t.text}
          </Label>
          <Switch
            id={t.id}
            checked={saved[t.key]}
            // Đang bật thì luôn tắt được.
            disabled={save.pending || (!able.ok && !saved[t.key])}
            onCheckedChange={(on) => {
              void write({ [t.key]: on }, `${on ? "Đã bật" : "Đã tắt"}: ${t.text}`);
            }}
          />
        </div>
      ))}
      {!able.ok && <p className="text-small text-st-amber-fg">{able.why}.</p>}
      <Field className="gap-1.5" data-invalid={error !== undefined}>
        <FieldLabel htmlFor="tt-expires">Hạn thanh toán</FieldLabel>
        <div className="flex gap-2">
          <InputGroup className={`${INPUT} max-w-40`}>
            <InputGroupInput
              id="tt-expires"
              inputMode="numeric"
              placeholder="30"
              maxLength={3}
              className="text-right tabular-nums"
              disabled={save.pending}
              aria-invalid={error !== undefined}
              value={minutes}
              onChange={(e) => {
                setDraft(e.target.value);
              }}
            />
            <InputGroupAddon align="inline-end">phút</InputGroupAddon>
          </InputGroup>
          <Button
            className="h-9 max-md:h-11"
            disabled={!dirty || error !== undefined || save.pending}
            onClick={() => void write({ expiresMinutes: Number(minutes) }, "Đã lưu hạn thanh toán")}
          >
            {save.pending ? <Spinner /> : <Save />} Lưu
          </Button>
        </div>
        {error !== undefined && <FieldError>{error}</FieldError>}
        <FieldDescription>Chỉ áp cho đơn tạo sau khi đổi.</FieldDescription>
      </Field>
    </Section>
  );
}
