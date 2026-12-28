// Mục Cài đặt website (docs/plan/website.md, việc 6): thông tin ở chân trang và trang chính sách của website. Người khác vừa
// lưu thì đọc bản mới, giữ phần đang gõ và chỉ ra ô cả hai cùng sửa.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLayoutEffect, useState } from "react";
import { toast } from "sonner";
import { getWebsiteSettings, saveWebsiteSettings, type WebsiteSettings } from "../../../api";
import { ApiError, unwrap } from "../../../app/errors";
import { useWriteAction } from "../../../app/idempotency";
import { queryKey } from "../../../app/queryClient";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  DateField,
  ErrorBlock,
  INPUT,
  LoadingLines,
  LockedItems,
  Section,
  dayText,
  useLeaveBlock,
  useLeaveGuard,
} from "../../../shared/khung";
import { freshAfterConflict } from "../freshAfterConflict";
import { SaveBar } from "../SaveBar";
import type { BlockProps } from "../WebsiteShell";
import {
  GROUPS,
  TEXT_MAX,
  changed,
  clashes,
  settingsErrors,
  toRequest,
  type Patch,
  type TextField,
} from "./settingsRules";

const LOCKED = ["Mốc miễn phí giao hàng", "Trang chính sách", "Mã theo dõi quảng cáo", "Tiêu đề và ảnh chia sẻ"];

export function SettingsBlock({ site }: BlockProps) {
  const key = queryKey("platform.websites", site.id, "settings");
  const settings = useQuery({ queryKey: key, queryFn: () => unwrap(getWebsiteSettings({ path: { id: site.id } })) });
  if (settings.data === undefined)
    return settings.isError ? (
      <ErrorBlock error={settings.error} what="cài đặt website" onRetry={() => void settings.refetch()} />
    ) : (
      <LoadingLines n={9} />
    );
  return (
    <Settings
      siteId={site.id}
      data={settings.data}
      queryKeyOf={key}
      reload={async () => {
        const r = await settings.refetch();
        return r.isError ? undefined : r.data;
      }}
    />
  );
}

/** Các ô đã sửa, bản lúc bắt đầu sửa, và bản mới nhất người dùng đã được báo. */
interface Edit {
  patch: Patch;
  base: WebsiteSettings;
  version: number;
}

function Settings({
  siteId,
  data,
  queryKeyOf: key,
  reload,
}: {
  siteId: string;
  data: WebsiteSettings;
  queryKeyOf: readonly unknown[];
  reload: () => Promise<WebsiteSettings | undefined>;
}) {
  const qc = useQueryClient();
  const [edit, setEdit] = useState<Edit | null>(null);
  const [busy, setBusy] = useState(false);
  // Ô máy chủ từ chối (ký tự lạ, link hỏng mà màn không bắt được); sửa ô đó thì hết báo.
  const [refused, setRefused] = useState<string | null>(null);
  const save = useWriteAction((k, body: WebsiteSettings) =>
    unwrap(saveWebsiteSettings({ path: { id: siteId }, body, headers: { "Idempotency-Key": k } })),
  );
  const form: WebsiteSettings = { ...data, ...edit?.patch };
  const dirty = edit !== null && changed(edit.patch, data).length > 0;
  const errors = settingsErrors(form);
  const clash = edit === null ? [] : clashes(edit.base, edit.patch, data);
  const leave = useLeaveGuard("Cài đặt website", "Bỏ các thay đổi chưa lưu?", {
    text: "Các ô vừa sửa mà chưa bấm Lưu sẽ mất",
    leave: "Bỏ thay đổi",
  });
  useLeaveBlock(leave);
  // Layout: cờ đổi cùng lúc với chữ trên màn, bấm ngay sau đó không bị hỏi thừa.
  useLayoutEffect(() => {
    leave.setDirty(dirty);
  });
  const change = (patch: Patch) => {
    if (refused !== null && refused in patch) setRefused(null);
    setEdit((e) => ({
      patch: { ...e?.patch, ...patch },
      base: e?.base ?? data,
      version: e?.version ?? data.version,
    }));
  };
  const submit = async (e: Edit) => {
    const r = await save.run(toRequest(form, e.version));
    if (r.ok) {
      qc.setQueryData(key, r.data);
      setEdit(null);
      toast.success("Đã lưu cài đặt website");
      return;
    }
    if (r.error instanceof ApiError && typeof r.error.details.websiteField === "string")
      setRefused(r.error.details.websiteField);
    const fresh = await freshAfterConflict(r.error, "Chưa lưu được cài đặt", e.version, reload);
    if (fresh === undefined) return;
    setEdit({ ...e, version: fresh.version });
    const both = clashes(e.base, e.patch, fresh).length;
    toast.info("Người khác vừa lưu cài đặt website", {
      description:
        both === 0
          ? "Đã tải bản mới, phần bạn sửa còn nguyên. Kiểm lại rồi bấm Lưu."
          : `Có ${String(both)} ô cả hai cùng sửa, xem dòng nhắc dưới ô. Bấm Lưu để dùng chữ của bạn.`,
      duration: 10_000,
    });
  };

  const field = (f: TextField) => {
    const id = `web-${f.key}`;
    const error = errors[f.key] ?? (refused === f.key ? "Ô này chưa hợp lệ, gõ lại giúp" : undefined);
    const other = clash.includes(f.key) ? data[f.key] : undefined;
    return (
      <Field key={f.key} className="gap-1.5" data-invalid={error !== undefined}>
        <FieldLabel htmlFor={id}>{f.label}</FieldLabel>
        {f.kind === "date" ? (
          <DateField
            id={id}
            label={f.label}
            placeholder={f.placeholder}
            value={form[f.key]}
            disabled={busy}
            clearable
            onChange={(v) => {
              change({ [f.key]: v });
            }}
          />
        ) : (
          <Input
            id={id}
            type={f.kind === "email" ? "email" : f.kind === "link" ? "url" : "text"}
            autoComplete="off"
            className={INPUT}
            placeholder={f.placeholder}
            maxLength={TEXT_MAX}
            disabled={busy}
            aria-invalid={error !== undefined}
            value={form[f.key]}
            onChange={(e) => {
              change({ [f.key]: e.target.value });
            }}
          />
        )}
        {error !== undefined && <FieldError>{error}</FieldError>}
        {other !== undefined && (
          <FieldDescription className="break-words text-st-amber-fg">
            Người khác vừa đổi thành: {other === "" ? "để trống" : f.kind === "date" ? dayText(other) : other}
          </FieldDescription>
        )}
      </Field>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <p className="text-small text-foreground-mid">
        Hiện ở chân trang và trang chính sách của website; để trống ô nào thì website ẩn ô đó. Khác với Thông tin shop
        in trên phiếu ở Cài đặt, hai chỗ không tự chép sang nhau.
      </p>
      {GROUPS.map((g, i) => (
        <Section key={g.title} title={g.title} className="grid gap-4 md:grid-cols-2">
          {i === GROUPS.length - 1 && (
            <Field className="gap-1.5">
              <FieldLabel htmlFor="web-household">Loại hình</FieldLabel>
              <Select
                value={form.household ? "household" : "company"}
                disabled={busy}
                onValueChange={(v) => {
                  change({ household: v === "household" });
                }}
              >
                <SelectTrigger
                  id="web-household"
                  className="w-full data-[size=default]:h-9 max-md:data-[size=default]:h-11"
                >
                  <SelectValue placeholder="Chọn loại hình" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="household" className="max-md:min-h-11">
                    Hộ kinh doanh
                  </SelectItem>
                  <SelectItem value="company" className="max-md:min-h-11">
                    Công ty
                  </SelectItem>
                </SelectContent>
              </Select>
              {clash.includes("household") && (
                <FieldDescription className="text-st-amber-fg">
                  Người khác vừa đổi thành: {data.household ? "Hộ kinh doanh" : "Công ty"}
                </FieldDescription>
              )}
            </Field>
          )}
          {g.fields.map(field)}
        </Section>
      ))}
      <LockedItems items={LOCKED} />
      {dirty && (
        <SaveBar
          reason={Object.keys(errors).length === 0 ? null : "Có ô chưa đúng, xem dòng đỏ dưới ô."}
          busy={busy}
          onCancel={() => {
            leave.guard(() => {
              setEdit(null);
              setRefused(null);
            });
          }}
          onSave={() => {
            setBusy(true);
            void submit(edit).finally(() => {
              setBusy(false);
            });
          }}
        />
      )}
      {leave.ask}
    </div>
  );
}
