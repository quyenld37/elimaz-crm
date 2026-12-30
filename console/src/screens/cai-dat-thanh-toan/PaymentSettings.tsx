// Màn Tài khoản ngân hàng: tài khoản nhận tiền qua SePay, địa chỉ webhook, kiểm tra kết nối, hạn thanh toán, hai công
// tắc (docs/plan/thanh-toan-truc-tuyen.md, việc 1).
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Landmark, Pencil, PlugZap, Plus, Save, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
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
import {
  checkPaymentAccount,
  getPaymentSettings,
  listPaymentAccounts,
  putPaymentSettings,
  type PayAccount,
  type PaySettings,
} from "../../shared/paymentSettings";
import { BankAccountForm } from "./BankAccountForm";
import { canEnable, checkText, connectionLine, payError, validateExpiry, webhookMissing } from "./payRules";

/** Đợi kết quả kiểm: hỏi lại sau mỗi nhịp, quá số nhịp thì thôi. */
const POLL_MS = 1_500;
const MAX_POLLS = 20;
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
  const accounts = useQuery({ queryKey: ACCOUNTS, queryFn: listPaymentAccounts });
  const settings = useQuery({ queryKey: SETTINGS, queryFn: getPaymentSettings });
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
  list: readonly PayAccount[] | undefined;
  error: unknown;
  /** Phải giữ nguyên qua các lần vẽ (refetch của truy vấn): vòng hỏi kết quả kiểm dựa vào đó. */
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
            onReload={onReload}
            onEdit={() => {
              setEditing(a.id);
            }}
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
  onReload,
  onEdit,
}: {
  account: PayAccount;
  onReload: () => unknown;
  onEdit: () => void;
}) {
  /** Đang chờ kết quả kiểm: giờ kiểm trước đó, để biết khi nào có kết quả mới. */
  const [waiting, setWaiting] = useState<{ before: string | undefined } | null>(null);
  const check = useWriteAction(checkPaymentAccount);
  const answered = waiting !== null && a.lastCheckAt !== waiting.before;

  useEffect(() => {
    if (!answered) return;
    const text = checkText(a) ?? "Đã kiểm xong";
    if (a.lastCheckResult === "ok") toast.success(text);
    else failToast("Kiểm tra kết nối", text);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- báo kết quả một lần rồi thôi đợi
    setWaiting(null);
  }, [answered, a]);

  // Hỏi lại theo nhịp tới khi có kết quả; quá số nhịp thì thôi.
  useEffect(() => {
    if (waiting === null) return;
    const ask = setInterval(onReload, POLL_MS);
    const giveUp = setTimeout(() => {
      toast.info("Chưa có kết quả kiểm", { description: "Xem lại trạng thái của tài khoản sau ít phút." });
      setWaiting(null);
    }, POLL_MS * MAX_POLLS);
    return () => {
      clearInterval(ask);
      clearTimeout(giveUp);
    };
  }, [waiting, onReload]);

  const onCheck = async () => {
    const r = await check.run(a.id);
    if (!r.ok) {
      failToast("Chưa kiểm được kết nối", r.error);
      return;
    }
    setWaiting({ before: a.lastCheckAt });
    onReload();
  };

  const status = (
    <StatusBadge hue={a.status === "active" ? "green" : "gray"}>
      {a.status === "active" ? "Đang dùng" : "Tạm dừng"}
    </StatusBadge>
  );
  const result = a.lastCheckResult === "ok" ? null : checkText(a);
  const webhook = a.webhookUrl === undefined ? undefined : new URL(a.webhookUrl, window.location.origin).href;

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
      </div>
      {webhookMissing(a) && (
        <p className="flex items-start gap-2 rounded-lg bg-st-amber-bg px-3 py-2 text-small text-st-amber-fg">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          Chưa thấy SePay gọi về, kiểm lại địa chỉ webhook.
        </p>
      )}
      {webhook !== undefined && <Webhook url={webhook} />}
      <div className="flex flex-wrap gap-2 max-md:[&>*]:h-11 max-md:[&>*]:flex-1">
        <Button
          variant="outline"
          size="sm"
          disabled={!a.hasApiKey || check.pending || waiting !== null}
          onClick={() => void onCheck()}
        >
          {waiting !== null ? <Spinner /> : <PlugZap />} Kiểm tra kết nối
        </Button>
        <Button variant="outline" size="sm" onClick={onEdit}>
          <Pencil /> Sửa
        </Button>
      </div>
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

function Switches({ saved, account }: { saved: PaySettings; account: PayAccount | undefined }) {
  const qc = useQueryClient();
  const save = useWriteAction(putPaymentSettings);
  const [draft, setDraft] = useState<string | null>(null);
  const minutes = draft ?? String(saved.expiresMinutes);
  const error = validateExpiry(minutes);
  const dirty = minutes !== String(saved.expiresMinutes);
  const able = canEnable(account);

  const write = async (patch: Partial<PaySettings>, done: string) => {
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
