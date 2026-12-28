// Mục Hãng giao (docs/plan/website.md, việc 4): hãng khách được chọn khi đặt hàng, hãng ưu tiên, phí dự phòng. Bật tắt và đổi
// thứ tự lưu ngay; hãng ưu tiên và phí dự phòng bấm Lưu.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLayoutEffect, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, TriangleAlert, Truck } from "lucide-react";
import { toast } from "sonner";
import {
  getWebCarrierSettings,
  listCarrierAccounts,
  reorderWebCarriers,
  saveWebCarrierSettings,
  updateCarrierAccount,
  type CarrierAccount,
  type ReorderWebCarriersRequest,
  type SaveWebCarrierSettingsRequest,
  type UpdateCarrierAccountRequest,
  type WebCarrierSettings,
} from "../../../api";
import { unwrap } from "../../../app/errors";
import { useWriteAction } from "../../../app/idempotency";
import { queryKey } from "../../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { CARRIER_STATUS, LOCKED_CARRIERS } from "../../../shared/carriers";
import {
  EmptyBlock,
  ErrorBlock,
  LoadingLines,
  LockedItems,
  MoneyInput,
  Section,
  StatusBadge,
  failToast,
  formatCount,
  formatDateTime,
  formatMoney,
  isConflict,
  useLeaveBlock,
  useLeaveGuard,
  usePerms,
} from "../../../shared/khung";
import { freshAfterConflict } from "../freshAfterConflict";
import { SaveBar } from "../SaveBar";
import type { BlockProps } from "../WebsiteShell";
import {
  blockReason,
  formOf,
  isLastActive,
  moveOrder,
  nextWebSort,
  sameForm,
  shipmentCounts,
  toRequest,
  validateForm,
  webRows,
  type WebForm,
} from "./webCarrierRules";

const settingsKey = (siteId: string) => queryKey("fulfillment.web_carrier_settings", siteId);
const ACCOUNTS = queryKey("fulfillment.carrier_account", "website");
const CHEAPEST = "none";

export function CarrierBlock({ site }: BlockProps) {
  const { can, loaded } = usePerms();
  const settings = useQuery({
    queryKey: settingsKey(site.id),
    queryFn: () => unwrap(getWebCarrierSettings({ query: { websiteId: site.id } })),
  });
  const accounts = useQuery({
    queryKey: ACCOUNTS,
    queryFn: () => unwrap(listCarrierAccounts({ query: { limit: 100 } })),
  });
  if (settings.data === undefined || accounts.data === undefined || !loaded) {
    const bad = settings.isError ? settings : accounts.isError ? accounts : undefined;
    return bad === undefined ? (
      <LoadingLines n={6} />
    ) : (
      <ErrorBlock
        error={bad.error}
        what="hãng giao"
        onRetry={() => {
          void settings.refetch();
          void accounts.refetch();
        }}
      />
    );
  }
  return (
    <Carriers
      siteId={site.id}
      settings={settings.data}
      accounts={accounts.data.items}
      canEdit={can("fulfillment.carrier_accounts.manage")}
      reload={async () => {
        const [s, a] = await Promise.all([settings.refetch(), accounts.refetch()]);
        return s.isError || a.isError ? undefined : s.data;
      }}
    />
  );
}

/** Phần đang sửa, kèm bản cài đặt lúc bắt đầu sửa để máy chủ biết có ai lưu chen vào không. */
interface Edit {
  form: WebForm;
  version: number;
}

function Carriers({
  siteId,
  settings: s,
  accounts,
  canEdit,
  reload,
}: {
  siteId: string;
  settings: WebCarrierSettings;
  accounts: readonly CarrierAccount[];
  canEdit: boolean;
  reload: () => Promise<WebCarrierSettings | undefined>;
}) {
  const qc = useQueryClient();
  const [edit, setEdit] = useState<Edit | null>(null);
  const [busy, setBusy] = useState(false);
  const update = useWriteAction((k, { id, ...body }: UpdateCarrierAccountRequest & { id: string }) =>
    unwrap(updateCarrierAccount({ path: { id }, body, headers: { "Idempotency-Key": k } })),
  );
  const reorder = useWriteAction((k, body: ReorderWebCarriersRequest) =>
    unwrap(reorderWebCarriers({ query: { websiteId: siteId }, body, headers: { "Idempotency-Key": k } })),
  );
  const save = useWriteAction((k, body: SaveWebCarrierSettingsRequest) =>
    unwrap(saveWebCarrierSettings({ query: { websiteId: siteId }, body, headers: { "Idempotency-Key": k } })),
  );
  const { shown, hidden } = webRows(accounts);
  const counts = shipmentCounts(s);
  const form = edit?.form ?? formOf(s);
  const dirty = edit !== null && !sameForm(edit.form, formOf(s));
  const choices = shown.filter((a) => a.status === "active");
  const errors = validateForm(
    form,
    choices.map((a) => a.id),
  );
  const leave = useLeaveGuard("Hãng giao", "Bỏ các thay đổi chưa lưu?", {
    text: "Hãng ưu tiên và phí dự phòng vừa sửa mà chưa bấm Lưu sẽ mất",
    leave: "Bỏ thay đổi",
  });
  useLeaveBlock(leave);
  // Layout: cờ đổi cùng lúc với chữ trên màn, bấm ngay sau đó không bị hỏi thừa.
  useLayoutEffect(() => {
    leave.setDirty(dirty);
  });

  const guard = (work: () => Promise<void>) => {
    setBusy(true);
    void work().finally(() => {
      setBusy(false);
    });
  };
  /** Bật tắt, đổi thứ tự: xong hay lỗi đều đọc lại, màn luôn theo máy chủ. */
  const now = (send: () => Promise<{ ok: true } | { ok: false; error: unknown }>, done: string, failed: string) => {
    guard(async () => {
      const r = await send();
      const fresh = await reload();
      if (r.ok) toast.success(done);
      else
        failToast(
          failed,
          isConflict(r.error)
            ? fresh === undefined
              ? "Người khác vừa sửa, nhưng chưa tải được bản mới. Tải lại trang rồi thử lại."
              : "Người khác vừa sửa. Đã tải bản mới, xem lại rồi bấm lại."
            : r.error,
        );
    });
  };
  const toggle = (a: CarrierAccount) => {
    const on = !a.showOnWeb;
    now(
      () =>
        update.run({
          id: a.id,
          version: a.version,
          showOnWeb: on,
          ...(on ? { webSort: nextWebSort(shown) } : {}),
        }),
      on ? `${a.name} đã hiện trên website` : `${a.name} đã ẩn khỏi website`,
      on ? `Chưa bật được ${a.name}` : `Chưa tắt được ${a.name}`,
    );
  };
  const move = (i: number, dir: -1 | 1) => {
    now(
      () => reorder.run({ version: s.version, accountIds: moveOrder(shown, i, dir) }),
      "Đã đổi thứ tự hãng",
      "Chưa đổi được thứ tự",
    );
  };
  const submit = async (e: Edit) => {
    const r = await save.run(toRequest(e.form, e.version));
    if (r.ok) {
      qc.setQueryData(settingsKey(siteId), r.data);
      setEdit(null);
      toast.success("Đã lưu hãng ưu tiên và phí dự phòng");
      return;
    }
    const fresh = await freshAfterConflict(r.error, "Chưa lưu được", e.version, reload);
    if (fresh === undefined) return;
    setEdit({ ...e, version: fresh.version });
    const name = accounts.find((a) => a.id === fresh.preferredAccountId)?.name ?? "hãng rẻ nhất";
    const fee = fresh.fallbackFee === undefined ? "chưa đặt" : formatMoney(fresh.fallbackFee);
    toast.info(`${fresh.updatedByName ?? "Người khác"} vừa lưu mục này`, {
      description: `Đang lưu là: ưu tiên ${name}, phí dự phòng ${fee}. Phần bạn sửa còn nguyên, bấm Lưu để thay.`,
      duration: 15_000,
    });
  };
  const change = (part: Partial<WebForm>) => {
    setEdit({ form: { ...form, ...part }, version: edit?.version ?? s.version });
  };
  // Đang sửa dở phần dưới thì khóa bật tắt và thứ tự: hai việc cùng đổi một bản cài đặt.
  const locked = busy || dirty;

  const row = (a: CarrierAccount, i: number | null) => {
    const last = i !== null && isLastActive(shown, a);
    const why = last
      ? "Phải còn ít nhất một hãng. Bật hãng khác trước rồi mới tắt hãng này."
      : a.status === "active"
        ? null
        : i === null
          ? blockReason(a)
          : "Khách chưa chọn được hãng này. Xem tài khoản ở Cài đặt, Vận chuyển.";
    const status = CARRIER_STATUS[a.status];
    return (
      <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 first:pt-0 last:pb-0">
        {i !== null && <span className="w-5 shrink-0 text-center font-semibold tabular-nums">{i + 1}</span>}
        <div className="min-w-0 grow basis-52">
          <p className="flex flex-wrap items-center gap-2">
            <span className="font-medium break-words">{a.name}</span>
            <StatusBadge hue={status.hue}>{status.text}</StatusBadge>
            {s.preferredAccountId === a.id && <StatusBadge hue="blue">Ưu tiên</StatusBadge>}
          </p>
          <p className="text-small text-muted-foreground tabular-nums">
            {formatCount(counts.get(a.id) ?? 0)} vận đơn trong 30 ngày
          </p>
          {why !== null && <p className="text-small text-foreground-mid">{why}</p>}
        </div>
        {canEdit && (
          <div className="ml-auto flex items-center gap-1">
            {i !== null && shown.length > 1 && (
              <>
                <Button
                  variant="ghost"
                  size="icon-lg"
                  className="max-md:size-11"
                  aria-label={`Đưa ${a.name} lên trước`}
                  disabled={locked || i === 0}
                  onClick={() => {
                    move(i, -1);
                  }}
                >
                  <ArrowUp />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-lg"
                  className="max-md:size-11"
                  aria-label={`Đưa ${a.name} ra sau`}
                  disabled={locked || i === shown.length - 1}
                  onClick={() => {
                    move(i, 1);
                  }}
                >
                  <ArrowDown />
                </Button>
              </>
            )}
            <Switch
              className="ml-2"
              aria-label={`Hiện ${a.name} trên website`}
              checked={i !== null}
              disabled={locked || last || (i === null && a.status !== "active")}
              onCheckedChange={() => {
                toggle(a);
              }}
            />
          </div>
        )}
      </li>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      {choices.length === 0 && (
        <Warn>Chưa có hãng nào hoạt động trên website, khách không đặt được hàng. Bật ít nhất một hãng.</Warn>
      )}
      {s.fallbackFee === undefined && (
        <Warn>Chưa có phí dự phòng: lúc hãng không báo được giá thì khách không đặt được hàng.</Warn>
      )}
      <Section title="Khách được chọn">
        {shown.length === 0 ? (
          <EmptyBlock
            icon={Truck}
            title="Chưa có hãng nào trên website"
            text={hidden.length === 0 ? "Nối hãng ở Cài đặt, Vận chuyển trước." : "Bật một hãng ở phần Chưa hiện."}
          />
        ) : (
          <ol className="divide-y">{shown.map((a, i) => row(a, i))}</ol>
        )}
        {canEdit && dirty && (
          <p className="pt-3 text-small text-foreground-mid">Lưu hoặc Hủy phần đang sửa ở dưới rồi mới đổi hãng.</p>
        )}
      </Section>
      <Section title="Chưa hiện" className="flex flex-col gap-4">
        {hidden.length > 0 && <ul className="divide-y">{hidden.map((a) => row(a, null))}</ul>}
        <LockedItems items={LOCKED_CARRIERS} />
      </Section>
      <Section title="Ưu tiên và phí dự phòng" className="grid gap-4 md:grid-cols-2">
        {canEdit ? (
          <>
            <Field className="gap-1.5" data-invalid={errors.preferred !== undefined}>
              <FieldLabel htmlFor="web-preferred">Hãng ưu tiên</FieldLabel>
              <Select
                value={form.preferred === "" ? CHEAPEST : form.preferred}
                disabled={busy}
                onValueChange={(v) => {
                  change({ preferred: v === CHEAPEST ? "" : v });
                }}
              >
                <SelectTrigger
                  id="web-preferred"
                  aria-invalid={errors.preferred !== undefined}
                  className="w-full data-[size=default]:h-9 max-md:data-[size=default]:h-11"
                >
                  <SelectValue placeholder="Chọn hãng" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={CHEAPEST} className="max-md:min-h-11">
                    Hãng rẻ nhất đứng đầu
                  </SelectItem>
                  {choices.map((a) => (
                    <SelectItem key={a.id} value={a.id} className="max-md:min-h-11">
                      {a.name}
                    </SelectItem>
                  ))}
                  {form.preferred !== "" && errors.preferred !== undefined && (
                    <SelectItem value={form.preferred} disabled>
                      {accounts.find((a) => a.id === form.preferred)?.name ?? "Hãng đã xóa"}
                    </SelectItem>
                  )}
                </SelectContent>
              </Select>
              {errors.preferred === undefined ? (
                <FieldDescription>Hãng ưu tiên luôn đứng đầu khi khách đặt hàng.</FieldDescription>
              ) : (
                <FieldError>{errors.preferred}</FieldError>
              )}
            </Field>
            <Field className="gap-1.5" data-invalid={errors.fee !== undefined}>
              <FieldLabel htmlFor="web-fee">Phí dự phòng</FieldLabel>
              <MoneyInput
                id="web-fee"
                label="Phí dự phòng"
                placeholder="30.000"
                value={form.fee}
                disabled={busy}
                invalid={errors.fee !== undefined}
                onChange={(fee) => {
                  change({ fee });
                }}
              />
              {errors.fee === undefined ? (
                <FieldDescription>Tính cho khách khi hãng không báo được giá. Ghi 0 là miễn phí.</FieldDescription>
              ) : (
                <FieldError>{errors.fee}</FieldError>
              )}
            </Field>
          </>
        ) : (
          <>
            <Field className="gap-1">
              <FieldLabel>Hãng ưu tiên</FieldLabel>
              <p className="break-words">
                {accounts.find((a) => a.id === s.preferredAccountId)?.name ?? "Hãng rẻ nhất đứng đầu"}
              </p>
            </Field>
            <Field className="gap-1">
              <FieldLabel>Phí dự phòng</FieldLabel>
              <p>
                {s.fallbackFee === undefined
                  ? "Chưa đặt"
                  : s.fallbackFee === 0
                    ? "Miễn phí"
                    : formatMoney(s.fallbackFee)}
              </p>
            </Field>
          </>
        )}
        {s.updatedAt !== undefined && (
          <p className="text-small text-muted-foreground md:col-span-2">
            {s.updatedByName ?? "Nhân viên cũ"} lưu {formatDateTime(s.updatedAt)}
          </p>
        )}
      </Section>
      {dirty && (
        <SaveBar
          reason={errors.preferred ?? errors.fee ?? null}
          busy={busy}
          onCancel={() => {
            leave.guard(() => {
              setEdit(null);
            });
          }}
          onSave={() => {
            guard(() => submit(edit));
          }}
        />
      )}
      {leave.ask}
    </div>
  );
}

function Warn({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-lg bg-st-amber-bg px-3 py-2 text-sm text-st-amber-fg">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      {children}
    </p>
  );
}
