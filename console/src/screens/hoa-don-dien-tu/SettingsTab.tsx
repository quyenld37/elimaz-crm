// Tab Cài đặt của Hóa đơn điện tử (plan việc 2, 3, 4): pháp nhân, dòng Đơn hàng, luật khi xuất, thông tin khách mặc định.
// Khối và chữ theo màn Cài đặt hóa đơn điện tử của Nhanh; mục CRM chưa làm vẫn hiện, có ổ khóa.
import { useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock, MoreHorizontal, Pencil, PlugZap, Plus, Save, X } from "lucide-react";
import { toast } from "sonner";
import { ApiError } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { useNow } from "../../app/useNow";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import {
  DateField,
  EmptyBlock,
  INPUT,
  Labeled,
  ListPending,
  LockedItems,
  Popup,
  PopupBody,
  PopupFooter,
  Section,
  StatusBadge,
  VariantSearch,
  failToast,
  formatDateTime,
  useLeaveBlock,
  useLeaveGuard,
} from "../../shared/khung";
import { cn } from "cn";
import { EntityDialog } from "./EntityDialog";
import {
  APPLY_MODES,
  BLOCK_RULES,
  KEYWORDS,
  PAY_MODES,
  SHIP_MODES,
  ZERO_MODES,
  checkEntity,
  entityBadge,
  entityPollMs,
  entityQuery,
  keywordError,
  providersQuery,
  reloadEntity,
  saveSettings,
  settingsQuery,
  type InvoiceEntity,
  type InvoiceSettings,
} from "../../shared/invoice";

const KEYWORD_TEXT: Readonly<Record<(typeof KEYWORDS)[number], string>> = {
  ORDER_ID: "Mã đơn hàng",
  CUSTOMER_NAME: "Tên khách hàng",
  CUSTOMER_MOBILE: "Số điện thoại khách hàng (chỉ dùng ở ô Số điện thoại)",
  CUSTOMER_ADDRESS: "Địa chỉ khách hàng",
};

/**
 * Tên các sản phẩm "không tạo hóa đơn" đã chọn trên máy này. Máy chủ chỉ giữ id (skipVariantIds) và chưa có đường đọc
 * tên theo id, nên tên nhớ ở trình duyệt; máy khác hiện mã rút gọn.
 */
const SKIP_NAMES = "crm.hoa-don.khong-tao";
function skipNames(): Record<string, string> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(SKIP_NAMES) ?? "{}");
    if (typeof v !== "object" || v === null) return {};
    return Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === "string"));
  } catch {
    return {};
  }
}
function rememberSkipName(id: string, name: string) {
  try {
    localStorage.setItem(SKIP_NAMES, JSON.stringify({ ...skipNames(), [id]: name }));
  } catch {
    // Trình duyệt chặn bộ nhớ: chỉ mất tên hiển thị.
  }
}

function LockedLine({ children }: { children: ReactNode }) {
  return (
    <Label className="min-h-9 font-normal text-muted-foreground max-md:min-h-11">
      <Checkbox disabled /> {children} <Lock aria-label="Đang khóa, sẽ làm sau" className="size-3.5 shrink-0" />
    </Label>
  );
}

function Tick({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  children: ReactNode;
}) {
  return (
    <Label className="min-h-9 cursor-pointer font-normal max-md:min-h-11">
      <Checkbox
        checked={checked}
        onCheckedChange={(v) => {
          onChange(v === true);
        }}
      />
      {children}
    </Label>
  );
}

function Pick<T extends string>({
  label,
  value,
  options,
  className,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { id: T; name: string }[];
  className?: string;
  onChange: (v: T) => void;
}) {
  return (
    <Select
      value={value}
      onValueChange={(v) => {
        const hit = options.find((o) => o.id === v);
        if (hit !== undefined) onChange(hit.id);
      }}
    >
      <SelectTrigger
        aria-label={label}
        className={cn("w-full data-[size=default]:h-9 max-md:data-[size=default]:h-11", className)}
      >
        <SelectValue placeholder={`Chọn ${label.toLowerCase()}`} />
      </SelectTrigger>
      <SelectContent>
        {options.map(({ id, name }) => (
          <SelectItem key={id} value={id}>
            {name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Một nhóm ô tròn: mục `locked` hiện đúng chỗ, không chọn được. */
function Choices({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly { id: string; name: string; locked?: boolean }[];
  onChange: (v: string) => void;
}) {
  return (
    <RadioGroup aria-label={label} value={value} onValueChange={onChange} className="flex flex-wrap gap-x-5 gap-y-1">
      {options.map((o) => (
        <Label
          key={o.id}
          className={cn(
            "min-h-9 font-normal max-md:min-h-11",
            o.locked === true ? "text-muted-foreground" : "cursor-pointer",
          )}
        >
          <RadioGroupItem value={o.id} disabled={o.locked === true} />
          {o.name}
          {o.locked === true && <Lock aria-label="Đang khóa, sẽ làm sau" className="size-3.5" />}
        </Label>
      ))}
    </RadioGroup>
  );
}

/** Bấm Kiểm tra kết nối: chờ kết quả của việc nền chừng này lâu. */
const CHECK_WAIT_MS = 20_000;

function EntityBlock({ entity, onEdit }: { entity: InvoiceEntity | null; onEdit: () => void }) {
  const qc = useQueryClient();
  const providers = useQuery(providersQuery);
  const act = useWriteAction(checkEntity);
  /** Lần kiểm đang chờ: `from` là lastCheckAt lúc bấm. */
  const [wait, setWait] = useState<{ from: string; until: number }>();
  // Đọc lại tới khi lần kiểm có kết quả mới (lastCheckAt đổi) hoặc hết giờ chờ.
  const live =
    useQuery({ ...entityQuery, refetchInterval: (q) => entityPollMs(q.state.data, wait, Date.now()) }).data ?? entity;
  const now = useNow(5000);
  const waiting = wait !== undefined && now < wait.until && (live?.lastCheckAt ?? "") === wait.from;
  const checking = act.pending || waiting || live?.status === "checking";
  const check = async () => {
    const from = entity?.lastCheckAt ?? "";
    const r = await act.run(undefined);
    if (!r.ok) {
      failToast("Chưa kiểm tra được kết nối", r.error);
      return;
    }
    setWait({ from, until: Date.now() + CHECK_WAIT_MS });
    toast.info("Đang kiểm tra kết nối với hãng", { description: "Kết quả hiện ở ô Trạng thái sau ít giây." });
    void reloadEntity(qc);
  };
  const badge = entity === null ? undefined : entityBadge(entity);
  const partner = providers.data?.items.find((p) => p.key === entity?.provider)?.name ?? entity?.provider;
  return (
    <Section
      title="Pháp nhân xuất hóa đơn"
      className="p-0"
      aside={
        <div className="flex items-center gap-2">
          <LockedItems items={["Lịch sử cài đặt"]} />
          {entity === null && (
            <Button size="sm" className="max-md:h-11" onClick={onEdit}>
              <Plus /> Thêm mới
            </Button>
          )}
        </div>
      }
    >
      {entity === null ? (
        <EmptyBlock
          title="Chưa có pháp nhân xuất hóa đơn"
          text="Thêm tên, mã số thuế của hộ kinh doanh và tài khoản hãng hóa đơn."
          action={
            <Button onClick={onEdit}>
              <Plus /> Thêm mới
            </Button>
          }
        />
      ) : (
        <div className="flex flex-wrap items-start gap-x-8 gap-y-3 p-4">
          <dl className="grid min-w-0 flex-1 gap-x-8 gap-y-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="min-w-0">
              <dt className="text-xs text-foreground-mid">Tên đối tác</dt>
              <dd className="mt-0.5 font-semibold">{partner}</dd>
            </div>
            <div className="min-w-0 xl:col-span-2">
              <dt className="text-xs text-foreground-mid">Thông tin pháp nhân</dt>
              <dd className="mt-0.5">
                <span className="font-semibold">{entity.name}</span>
                <span className="block text-foreground-mid tabular-nums">Mã số thuế: {entity.taxCode}</span>
                <span className="block text-foreground-mid">{entity.address}</span>
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-foreground-mid">Địa điểm kinh doanh</dt>
              <dd className="mt-0.5">{entity.place === "" ? "–" : entity.place}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-foreground-mid">Ký hiệu hóa đơn</dt>
              <dd className="mt-0.5 font-semibold tabular-nums">{entity.series}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-foreground-mid">Trạng thái</dt>
              <dd className="mt-0.5">
                {badge !== undefined && <StatusBadge hue={badge.hue}>{badge.text}</StatusBadge>}
                {entity.lastCheckAt !== undefined && (
                  <span className="mt-0.5 block text-xs text-foreground-mid">
                    Kiểm tra lần cuối {formatDateTime(entity.lastCheckAt)}
                  </span>
                )}
              </dd>
            </div>
          </dl>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                size="icon"
                className="max-md:size-11"
                disabled={checking}
                aria-label="Thao tác với pháp nhân"
              >
                {checking ? <Spinner /> : <MoreHorizontal />}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem onSelect={onEdit}>
                <Pencil /> Sửa
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void check()}>
                <PlugZap /> Kiểm tra kết nối
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
    </Section>
  );
}

const NOTES = [
  "Hóa đơn điện tử chỉ tạo cho đơn có ngày tạo từ Ngày bắt đầu áp dụng trở đi.",
  "Đổi cách áp dụng không tự xuất lại hóa đơn cho đơn cũ.",
  "Hóa đơn đã phát hành thì không sửa, không xóa được; cần sửa thì lập hóa đơn điều chỉnh.",
];

export function SettingsTab() {
  const entity = useQuery(entityQuery);
  const settings = useQuery(settingsQuery);
  if (entity.data === undefined) return <ListPending list={entity} what="pháp nhân xuất hóa đơn" />;
  if (settings.data === undefined) return <ListPending list={settings} what="cài đặt hóa đơn điện tử" />;
  // Lưu xong hay tải lại sau khi người khác sửa: version đổi, form dựng lại từ bản máy chủ.
  return <SettingsForm key={settings.data.version} entity={entity.data} settings={settings.data} />;
}

function SettingsForm({ entity, settings }: { entity: InvoiceEntity | null; settings: InvoiceSettings }) {
  const qc = useQueryClient();
  const [draft, setDraft] = useState(settings);
  const [names, setNames] = useState(skipNames);
  const [editing, setEditing] = useState(false);
  const [tried, setTried] = useState(false);
  const [askOff, setAskOff] = useState(false);
  const act = useWriteAction(saveSettings);
  const busy = act.pending;
  const leave = useLeaveGuard("Cài đặt hóa đơn điện tử");
  useLeaveBlock(leave);

  const put = (patch: Partial<InvoiceSettings>) => {
    leave.setDirty(true);
    setDraft((d) => ({ ...d, ...patch }));
  };
  const dayError = tried && draft.orders && draft.startDay === "" ? "Chọn ngày bắt đầu áp dụng" : undefined;
  const fieldError = (key: "buyerName" | "buyerPhone" | "buyerAddress") =>
    keywordError(draft[key], key === "buyerPhone");
  const skipFull = draft.skipVariantIds.length >= 200;
  const invalid =
    (draft.orders && draft.startDay === "") ||
    (["buyerName", "buyerPhone", "buyerAddress"] as const).some((k) => fieldError(k) !== undefined);

  const save = async () => {
    setTried(true);
    if (invalid) {
      toast.error("Chưa lưu được cài đặt", { description: "Còn ô chưa đúng, xem chữ đỏ dưới ô." });
      return;
    }
    const r = await act.run(draft);
    if (!r.ok) {
      failToast("Chưa lưu được cài đặt", r.error);
      // Người khác vừa lưu: đọc bản mới, form dựng lại theo version mới (câu báo đã nói sửa lại).
      if (r.error instanceof ApiError && r.error.code === "version_conflict") {
        leave.setDirty(false);
        void qc.invalidateQueries({ queryKey: settingsQuery.queryKey });
      }
      return;
    }
    leave.setDirty(false);
    qc.setQueryData(settingsQuery.queryKey, r.data);
    toast.success("Đã lưu cài đặt hóa đơn điện tử");
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-6 md:overflow-y-auto [&>*]:shrink-0">
      <EntityBlock
        entity={entity}
        onEdit={() => {
          setEditing(true);
        }}
      />

      <Section title="Kênh bán" className="flex flex-col gap-4">
        <ul className="list-disc pl-5 text-small text-foreground-mid">
          {NOTES.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
        <div className="divide-y rounded-lg border">
          {["Bán lẻ", "Bán sỉ"].map((t) => (
            <div key={t} className="flex min-h-12 items-center gap-3 px-3 text-muted-foreground">
              <Switch disabled aria-label={`${t} (đang khóa)`} /> {t}
              <Lock aria-label="Đang khóa, sẽ làm sau" className="ml-auto size-3.5" />
            </div>
          ))}
          <div className="flex flex-col gap-4 p-3">
            <div className="flex flex-wrap items-center gap-3">
              <Switch
                id="hd-don-hang"
                checked={draft.orders}
                disabled={entity === null || busy}
                onCheckedChange={(on) => {
                  if (on) put({ orders: true });
                  else setAskOff(true);
                }}
              />
              <Label htmlFor="hd-don-hang" className="font-semibold">
                Đơn hàng
              </Label>
              {entity === null && <span className="text-small text-foreground-mid">Thêm pháp nhân trước</span>}
              <div className="w-full sm:ml-auto sm:w-56">
                <Labeled id="hd-ngay" label="Ngày bắt đầu áp dụng" error={dayError}>
                  <DateField
                    id="hd-ngay"
                    label="Ngày bắt đầu áp dụng"
                    value={draft.startDay}
                    disabled={!draft.orders || busy}
                    invalid={dayError !== undefined}
                    onChange={(v) => {
                      put({ startDay: v });
                    }}
                  />
                </Labeled>
              </div>
            </div>
            {draft.orders && (
              <>
                <p className="text-small text-foreground-mid">
                  Phí ship báo khách xử lý theo mục "Tự động xử lý phí ship báo khách" ở khối dưới.
                </p>
                <div className="grid gap-4 xl:grid-cols-3">
                  <div>
                    <p className="text-small font-semibold text-foreground-mid">
                      Tạo hóa đơn điện tử với đơn hàng ở trạng thái
                    </p>
                    <Choices
                      label="Tạo hóa đơn điện tử với đơn hàng ở trạng thái"
                      value="delivered"
                      onChange={() => undefined}
                      options={[
                        { id: "packing", name: "Đang đóng gói", locked: true },
                        { id: "packed", name: "Đã đóng gói", locked: true },
                        { id: "pickup", name: "Chờ thu gom", locked: true },
                        { id: "shipping", name: "Đang chuyển", locked: true },
                        { id: "delivered", name: "Thành công" },
                      ]}
                    />
                  </div>
                  <div>
                    <p className="text-small font-semibold text-foreground-mid">
                      Tạo hoá đơn điều chỉnh khi đơn cập nhật trạng thái
                    </p>
                    <Choices
                      label="Tạo hoá đơn điều chỉnh khi đơn cập nhật trạng thái"
                      value="returned"
                      onChange={() => undefined}
                      options={[
                        { id: "returning", name: "Đang hoàn", locked: true },
                        { id: "confirm", name: "Xác nhận hoàn", locked: true },
                        { id: "returned", name: "Đã hoàn" },
                      ]}
                    />
                  </div>
                  <div>
                    <p className="text-small font-semibold text-foreground-mid">
                      Tạo hoá đơn điều chỉnh với đơn Trả hàng ở trạng thái
                    </p>
                    <Choices
                      label="Tạo hoá đơn điều chỉnh với đơn Trả hàng ở trạng thái"
                      value="received"
                      onChange={() => undefined}
                      options={[
                        { id: "shipping", name: "Đang chuyển", locked: true },
                        { id: "received", name: "Thành công (kho đã nhận hàng trả)" },
                      ]}
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge hue="blue">Ngoại sàn</StatusBadge>
                  <LockedItems items={["Shopee", "Tiktok", "Lazada"]} />
                </div>
                <dl className="grid gap-x-6 gap-y-3 rounded-lg bg-muted p-3 sm:grid-cols-2 xl:grid-cols-5">
                  <div>
                    <dt className="text-xs text-foreground-mid">Kho hàng</dt>
                    <dd className="mt-1.5 font-semibold">Kho của shop</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-foreground-mid">Áp dụng xuất hoá đơn</dt>
                    <dd className="mt-1">
                      <Pick
                        label="Áp dụng xuất hoá đơn"
                        value={draft.apply}
                        options={APPLY_MODES}
                        className="bg-background"
                        onChange={(apply) => {
                          put({ apply });
                        }}
                      />
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-foreground-mid">Pháp nhân xuất hóa đơn</dt>
                    <dd className="mt-1.5">{entity?.name ?? "–"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-foreground-mid">Địa điểm kinh doanh</dt>
                    <dd className="mt-1.5">{entity === null || entity.place === "" ? "–" : entity.place}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-foreground-mid">Ký hiệu hóa đơn</dt>
                    <dd className="mt-1.5 font-semibold tabular-nums">{entity?.series ?? "–"}</dd>
                  </div>
                </dl>
                {draft.apply === "issue" && (
                  <p className="rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">
                    Tự động phát hành: đơn Thành công là hóa đơn gửi cơ quan thuế ngay, không sửa, không xóa được.
                  </p>
                )}
              </>
            )}
          </div>
          <div className="flex min-h-12 items-center gap-3 px-3 text-muted-foreground">
            <Switch disabled aria-label="Chuyển kho (đang khóa)" /> Chuyển kho
            <Lock aria-label="Đang khóa, sẽ làm sau" className="ml-auto size-3.5" />
          </div>
        </div>
      </Section>

      <Section title="Cài đặt khi xuất hóa đơn" className="flex flex-col gap-6">
        <div>
          <p className="font-semibold">Chặn tạo hóa đơn, đưa về Cần xử lý, khi</p>
          <div className="mt-1 grid gap-x-6 md:grid-cols-2">
            {BLOCK_RULES.map((r) => (
              <Tick
                key={r.id}
                checked={draft.block[r.id]}
                onChange={(v) => {
                  put({ block: { ...draft.block, [r.id]: v } });
                }}
              >
                {r.name}
              </Tick>
            ))}
            <LockedLine>Đơn có sản phẩm quà tặng</LockedLine>
            <LockedLine>Đơn gửi hàng mẫu</LockedLine>
          </div>
        </div>
        <div>
          <p className="font-semibold">Tên, mã sản phẩm trên hóa đơn</p>
          <div className="mt-1 grid gap-x-6 md:grid-cols-2">
            <Tick
              checked={draft.parentName}
              onChange={(v) => {
                put({ parentName: v });
              }}
            >
              Xuất tên sản phẩm con theo tên sản phẩm cha
            </Tick>
            <Tick
              checked={draft.parentCode}
              onChange={(v) => {
                put({ parentCode: v });
              }}
            >
              Xuất mã sản phẩm con theo mã sản phẩm cha
            </Tick>
          </div>
        </div>
        <div>
          <p className="font-semibold">Không tạo hóa đơn khi</p>
          <div className="mt-1 flex flex-col">
            <LockedLine>Đơn có chứa nhãn</LockedLine>
            <LockedLine>Đơn không chứa nhãn</LockedLine>
            <div className="mt-2 flex max-w-xl flex-col gap-2">
              <Labeled label="Đơn có chứa sản phẩm sau" error={undefined}>
                {skipFull ? (
                  <p className="text-small text-foreground-mid">Đã đủ 200 sản phẩm, bỏ bớt mới thêm được.</p>
                ) : (
                  <VariantSearch
                    aria-label="Thêm sản phẩm không tạo hóa đơn"
                    placeholder="Gõ mã hoặc tên sản phẩm để thêm"
                    keep={(v) => !draft.skipVariantIds.includes(v.variantId)}
                    onPick={(v) => {
                      const name = `${v.productName} · ${[v.color, v.size].filter((x) => x !== "").join(" / ")}`;
                      rememberSkipName(v.variantId, name);
                      setNames((n) => ({ ...n, [v.variantId]: name }));
                      put({ skipVariantIds: [...draft.skipVariantIds, v.variantId] });
                    }}
                  />
                )}
              </Labeled>
              {draft.skipVariantIds.length > 0 && (
                <ul className="flex flex-wrap gap-2">
                  {draft.skipVariantIds.map((id) => {
                    return (
                      <li key={id}>
                        <Button
                          variant="outline"
                          size="sm"
                          className="max-md:h-11"
                          disabled={busy}
                          onClick={() => {
                            put({ skipVariantIds: draft.skipVariantIds.filter((x) => x !== id) });
                          }}
                        >
                          {names[id] ?? `Sản phẩm …${id.slice(-6)}`} <X aria-label="Bỏ" />
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </div>
        <div>
          <p className="font-semibold">Tự động xử lý đơn</p>
          <div className="mt-2 grid max-w-3xl gap-3 md:grid-cols-2">
            <Labeled label="Có sản phẩm tổng tiền 0đ" error={undefined}>
              <Pick
                label="Có sản phẩm tổng tiền 0đ"
                value={draft.zero}
                options={ZERO_MODES}
                onChange={(zero) => {
                  put({ zero });
                }}
              />
            </Labeled>
            <Labeled id="hd-hau-to" label="Hậu tố sau tên sản phẩm 0đ" error={undefined}>
              <Input
                id="hd-hau-to"
                className={INPUT}
                autoComplete="off"
                maxLength={80}
                placeholder="VD: Hàng khuyến mại không thu tiền"
                disabled={draft.zero !== "show"}
                value={draft.zeroSuffix}
                onChange={(e) => {
                  put({ zeroSuffix: e.target.value });
                }}
              />
            </Labeled>
          </div>
          <div className="mt-2">
            <LockedItems items={["Có sản phẩm quà tặng", "Đơn gửi hàng mẫu", "Có sản phẩm combo"]} />
          </div>
        </div>
        <div>
          <p className="font-semibold">Tự động xử lý phí ship báo khách</p>
          <Choices
            label="Tự động xử lý phí ship báo khách"
            value={draft.ship}
            options={SHIP_MODES}
            onChange={(v) => {
              const hit = SHIP_MODES.find((o) => o.id === v);
              if (hit !== undefined) put({ ship: hit.id });
            }}
          />
        </div>
        <div>
          <p className="font-semibold">Cài đặt hiển thị hình thức thanh toán</p>
          <Choices
            label="Cài đặt hiển thị hình thức thanh toán"
            value={draft.pay}
            options={PAY_MODES}
            onChange={(v) => {
              const hit = PAY_MODES.find((o) => o.id === v);
              if (hit !== undefined) put({ pay: hit.id });
            }}
          />
        </div>
      </Section>

      <Section title="Cài đặt thông tin khách hàng khi xuất hóa đơn" className="flex flex-col gap-4">
        <ul className="list-disc pl-5 text-small text-foreground-mid">
          <li>Dùng khi đơn không điền thông tin ở tab Xuất hóa đơn.</li>
          <li>Gõ từ khóa để lấy thông tin của đơn; để trống thì hóa đơn không có dòng đó.</li>
        </ul>
        <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
          <div className="flex flex-col gap-3">
            <p className="font-semibold">Đơn ngoại sàn</p>
            <div className="grid gap-3 md:grid-cols-3">
              {(
                [
                  ["buyerName", "Tên khách hàng", "VD: Bán cho người tiêu dùng"],
                  ["buyerPhone", "Số điện thoại", "VD: CUSTOMER_MOBILE"],
                  ["buyerAddress", "Địa chỉ", "VD: CUSTOMER_ADDRESS"],
                ] as const
              ).map(([key, label, placeholder]) => (
                <Labeled key={key} id={`hd-${key}`} label={label} error={fieldError(key)}>
                  <Input
                    id={`hd-${key}`}
                    className={INPUT}
                    autoComplete="off"
                    maxLength={120}
                    placeholder={placeholder}
                    aria-invalid={fieldError(key) !== undefined}
                    value={draft[key]}
                    onChange={(e) => {
                      put({ [key]: e.target.value });
                    }}
                  />
                </Labeled>
              ))}
            </div>
            <LockedItems items={["Bán lẻ", "Đơn sàn"]} />
          </div>
          <div className="rounded-lg bg-muted p-3">
            <p className="text-small font-semibold text-foreground-mid">Từ khóa</p>
            <dl className="mt-1 flex flex-col gap-1">
              {KEYWORDS.map((k) => (
                <div key={k} className="flex flex-wrap gap-x-2">
                  <dt className="font-semibold tabular-nums">{k}</dt>
                  <dd className="text-foreground-mid">{KEYWORD_TEXT[k]}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </Section>

      <div className="sticky bottom-0 -mx-4 flex justify-end border-t bg-background px-4 py-3 md:-mx-0 md:rounded-lg md:border md:px-4">
        <Button size="lg" className="h-11 px-6 max-md:w-full md:min-w-32" disabled={busy} onClick={() => void save()}>
          {busy ? <Spinner /> : <Save />} Lưu
        </Button>
      </div>

      {editing && (
        <EntityDialog
          entity={entity}
          onClose={() => {
            setEditing(false);
          }}
        />
      )}
      {askOff && (
        <Popup
          icon={Lock}
          tone="warning"
          title="Tắt xuất hóa đơn cho Đơn hàng?"
          text="Đơn mới sẽ không tạo hóa đơn. Hóa đơn đã có vẫn giữ nguyên."
          onClose={() => {
            setAskOff(false);
          }}
        >
          <PopupBody className="hidden">{null}</PopupBody>
          <PopupFooter
            confirm="Tắt"
            focusCancel
            onCancel={() => {
              setAskOff(false);
            }}
            onConfirm={() => {
              put({ orders: false });
              setAskOff(false);
            }}
          />
        </Popup>
      )}
      {leave.ask}
    </div>
  );
}
