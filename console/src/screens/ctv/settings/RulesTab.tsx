// Tab Quy tắc hoa hồng: bảng quy tắc, Tạo quy tắc, phiên bản mới, duyệt, ngừng, ô Thử quy tắc. Sản phẩm và CTV chọn
// bằng ô tìm. Quy tắc đã duyệt không sửa: tạo phiên bản mới hoặc ngừng.
import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Ban, Check, Copy, FlaskConical, Plus, Scale, X } from "lucide-react";
import {
  approveAffiliateCommissionRule,
  createAffiliateCommissionRule,
  listAffiliateCommissionRules,
  listAffiliates,
  listCategories,
  previewAffiliateCommissionRule,
  retireAffiliateCommissionRule,
  type CommissionRule,
  type CreateCommissionRuleRequest,
  type VariantSearchHit,
} from "../../../api";
import { unwrap } from "../../../app/errors";
import { queryKey } from "../../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TableBody, TableCell, TableRow } from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "cn";
import {
  ColumnHead,
  ColumnMenu,
  ColumnTable,
  DateField,
  EmptyBlock,
  ErrorBlock,
  INPUT,
  LoadingLines,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  Section,
  StatusBadge,
  Suggest,
  VariantSearch,
  formatDate,
  useColumns,
  useDebounced,
  useLeaveBlock,
  useLeaveGuard,
  usePerms,
  type ColumnSpec,
} from "../../../shared/khung";
import { usePayoutSettings } from "../PayoutRunDialog";
import { OPEN_TIERS, TIER_TEXT } from "../ctvRules";
import {
  RULE_STATE_HUE,
  RULE_STATE_TEXT,
  SCOPES,
  SCOPE_TEXT,
  buildRule,
  ratePercent,
  ruleState,
  todayVN,
  validateRule,
  type RuleDraft,
} from "./settingsRules";
import { useSettingsWrite } from "./useSettingsWrite";

type ColumnId = "name" | "scope" | "target" | "rate" | "valid" | "state" | "version" | "actions";
const COLUMNS: readonly ColumnSpec<ColumnId>[] = [
  { id: "name", label: "Tên", width: 200, flex: true, locked: true, pin: "start" },
  { id: "scope", label: "Phạm vi", width: 100 },
  { id: "target", label: "Áp cho", width: 196 },
  { id: "rate", label: "Tỷ lệ", width: 72 },
  { id: "valid", label: "Hiệu lực", width: 164 },
  { id: "state", label: "Trạng thái", width: 136 },
  { id: "version", label: "Phiên bản", width: 92 },
  { id: "actions", label: "Thao tác", width: 220, locked: true },
];
const ALIGN: Partial<Record<ColumnId, string>> = { name: "pl-4", rate: "text-right", version: "text-right" };

interface Ask {
  kind: "approve" | "retire";
  rule: CommissionRule;
}

/** Tên danh mục; chưa đọc được (hay không có quyền xem hàng) thì ghi chung. */
function useCategories() {
  const { can } = usePerms();
  const list = useQuery({
    queryKey: queryKey("catalog.changed", "categories"),
    queryFn: () => unwrap(listCategories()),
    enabled: can("catalog.read"),
  });
  return list.data ?? [];
}

export function RulesTab() {
  const { can } = usePerms();
  const rules = useQuery({
    queryKey: queryKey("affiliate", "rules"),
    queryFn: () => unwrap(listAffiliateCommissionRules()),
  });
  const mode = usePayoutSettings().data?.mode;
  const categories = useCategories();
  const columns = useColumns("crm.ctv.quy-tac.cot", COLUMNS);
  const [editing, setEditing] = useState<CommissionRule | "new" | null>(null);
  const [asking, setAsking] = useState<Ask | null>(null);
  const manage = can("affiliate.rules.manage");
  const approver = can("affiliate.rules.approve");

  if (rules.data === undefined || rules.isError) {
    return rules.isError ? (
      <ErrorBlock error={rules.error} what="quy tắc hoa hồng" onRetry={() => void rules.refetch()} />
    ) : (
      <Section title="Quy tắc hoa hồng">
        <LoadingLines n={8} />
      </Section>
    );
  }
  const rows = rules.data.items;
  const still = rules.isFetching;
  const targetOf = (r: CommissionRule) => {
    const goods =
      r.productId !== undefined
        ? r.productName
        : r.categoryId !== undefined
          ? `Danh mục ${categories.find((c) => c.id === r.categoryId)?.name ?? "đã chọn"}`
          : "";
    if (r.scope === "default") return "Mọi CTV, mọi sản phẩm";
    if (r.scope === "tier") return r.tier === undefined ? "" : TIER_TEXT[r.tier];
    if (r.scope === "product") return goods;
    return [r.affiliateCode, goods].filter((x) => x !== "").join(" · ");
  };
  const actionsOf = (r: CommissionRule) => {
    const state = ruleState(r);
    // Bản hết hạn vì đã có bản sau thì không tạo tiếp từ nó.
    const newest = !rows.some((x) => x.ruleKey === r.ruleKey && x.ruleVersion > r.ruleVersion);
    const live = state === "active" || state === "scheduled";
    // Máy chủ không cho ngừng quy tắc mặc định đã duyệt khi chương trình đang chạy.
    const needed = r.scope === "default" && r.status === "approved" && mode !== undefined && mode !== "off";
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        {state === "draft" && approver && (
          <>
            <Button
              size="sm"
              className="max-md:h-9"
              disabled={still}
              onClick={() => {
                setAsking({ kind: "approve", rule: r });
              }}
            >
              <Check /> Duyệt
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="max-md:h-9"
              disabled={still}
              onClick={() => {
                setAsking({ kind: "retire", rule: r });
              }}
            >
              <X /> Bỏ nháp
            </Button>
          </>
        )}
        {(live || (state === "ended" && newest)) && manage && (
          <Button
            size="sm"
            variant="outline"
            className="max-md:h-9"
            disabled={still}
            onClick={() => {
              setEditing(r);
            }}
          >
            <Copy /> Tạo phiên bản mới
          </Button>
        )}
        {live && approver && !needed && (
          <Button
            size="sm"
            variant="ghost"
            className="text-destructive max-md:h-9"
            disabled={still}
            onClick={() => {
              setAsking({ kind: "retire", rule: r });
            }}
          >
            <Ban /> Ngừng
          </Button>
        )}
      </div>
    );
  };
  const validOf = (r: CommissionRule) =>
    r.validFrom === undefined && r.validTo === undefined
      ? "Từ lúc duyệt"
      : `${r.validFrom === undefined ? "Từ lúc duyệt" : formatDate(r.validFrom)} – ${r.validTo === undefined ? "nay" : formatDate(r.validTo)}`;
  const stateOf = (r: CommissionRule) => (
    <StatusBadge hue={RULE_STATE_HUE[ruleState(r)]}>{RULE_STATE_TEXT[ruleState(r)]}</StatusBadge>
  );
  const cell: Readonly<Record<ColumnId, (r: CommissionRule) => ReactNode>> = {
    name: (r) => <span className="line-clamp-3 font-semibold break-words whitespace-normal">{r.name}</span>,
    scope: (r) => SCOPE_TEXT[r.scope],
    target: (r) => <span className="line-clamp-3 break-words whitespace-normal">{targetOf(r)}</span>,
    rate: (r) => <span className="font-semibold tabular-nums">{ratePercent(r.rateBp)}%</span>,
    valid: (r) => <span className="whitespace-normal tabular-nums">{validOf(r)}</span>,
    state: stateOf,
    version: (r) => <span className="tabular-nums">{r.ruleVersion}</span>,
    actions: actionsOf,
  };
  const add = manage && (
    <Button
      className="h-10 max-md:h-11"
      onClick={() => {
        setEditing("new");
      }}
    >
      <Plus /> Tạo quy tắc
    </Button>
  );

  return (
    <div className="flex flex-col gap-4 md:gap-6">
      <Card className="gap-0 py-0">
        <div className="flex flex-wrap items-center gap-2 border-b p-3">
          <p className="mr-auto min-w-0 text-foreground-mid">
            Quy tắc hẹp hơn được áp trước: Riêng CTV, Sản phẩm, Nhóm, Mặc định. Nháp chưa có hiệu lực.
          </p>
          <div className="max-md:hidden">
            <ColumnMenu c={columns} />
          </div>
          {add}
        </div>
        {mode !== undefined && mode !== "off" && rows.some((r) => r.scope === "default") && (
          <p className="border-b px-3 py-2 text-xs text-foreground-mid">
            Chương trình đang chạy nên không ngừng được quy tắc mặc định: muốn đổi mức thì tạo phiên bản mới rồi duyệt.
          </p>
        )}
        {rows.length === 0 ? (
          <EmptyBlock icon={Scale} title="Chưa có quy tắc nào" text="Không có quy tắc thì đơn không có hoa hồng." />
        ) : (
          <>
            <ul className="divide-y divide-input md:hidden">
              {rows.map((r) => (
                <li key={r.id} className="flex flex-col gap-2 p-3">
                  <div className="flex items-start justify-between gap-3">
                    <span className="min-w-0 font-semibold break-words">{r.name}</span>
                    <span className="text-base font-semibold tabular-nums">{ratePercent(r.rateBp)}%</span>
                  </div>
                  <p className="break-words text-foreground-mid">
                    {SCOPE_TEXT[r.scope]} · {targetOf(r)}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-foreground-mid tabular-nums">
                    {stateOf(r)}
                    <span>Bản {r.ruleVersion}</span>
                    <span>{validOf(r)}</span>
                  </div>
                  {actionsOf(r)}
                </li>
              ))}
            </ul>
            <div className="max-md:hidden [&_[data-slot=table-container]]:overflow-x-auto">
              <ColumnTable
                measure={columns.measure}
                width={columns.total}
                head={columns.shown.map((col) => (
                  <ColumnHead key={col.id} col={col} align={ALIGN[col.id]}>
                    {col.label}
                  </ColumnHead>
                ))}
              >
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.id} className="border-0 bg-card transition-none hover:bg-muted">
                      {columns.shown.map((col) => (
                        <TableCell
                          key={col.id}
                          style={col.style}
                          className={cn("h-14 border-b py-2 align-middle", ALIGN[col.id], col.className)}
                        >
                          {cell[col.id](r)}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </ColumnTable>
            </div>
          </>
        )}
      </Card>
      <Preview rules={rows} targetOf={targetOf} />
      {editing !== null && (
        <RuleForm
          from={editing === "new" ? undefined : editing}
          target={editing === "new" ? "" : targetOf(editing)}
          onClose={() => {
            setEditing(null);
          }}
        />
      )}
      {asking !== null && (
        <AskPopup
          ask={asking}
          target={targetOf(asking.rule)}
          onClose={() => {
            setAsking(null);
          }}
        />
      )}
    </div>
  );
}

function AskPopup({ ask, target, onClose }: { ask: Ask; target: string; onClose: () => void }) {
  const { rule, kind } = ask;
  const approve = kind === "approve";
  const draft = rule.status === "draft";
  const title = approve ? "Duyệt quy tắc?" : draft ? "Bỏ quy tắc nháp?" : "Ngừng quy tắc?";
  const write = useSettingsWrite(
    (key, id: string) => {
      const send = approve ? approveAffiliateCommissionRule : retireAffiliateCommissionRule;
      return unwrap(send({ path: { id }, headers: { "Idempotency-Key": key } }));
    },
    approve
      ? { done: "Đã duyệt quy tắc", failed: "Chưa duyệt được quy tắc" }
      : { done: draft ? "Đã bỏ nháp" : "Đã ngừng quy tắc", failed: "Chưa làm được" },
  );
  return (
    <Popup
      icon={approve ? Check : Ban}
      tone={approve ? "primary" : "danger"}
      title={title}
      text={`${rule.name} · bản ${String(rule.ruleVersion)}`}
      busy={write.busy}
      onClose={onClose}
    >
      <PopupBody className="gap-2">
        <p className="break-words">
          <span className="font-semibold tabular-nums">{ratePercent(rule.rateBp)}%</span> · {SCOPE_TEXT[rule.scope]} ·{" "}
          {target}
        </p>
        <p className="text-foreground-mid">
          {approve
            ? `Hiệu lực từ ${rule.validFrom === undefined ? "lúc duyệt" : formatDate(rule.validFrom)}. Đơn cũ giữ tỷ lệ cũ.${rule.ruleVersion > 1 ? " Bản trước hết hiệu lực khi bản này bắt đầu." : ""} Duyệt rồi không sửa được.`
            : draft
              ? "Bản nháp này không dùng nữa."
              : "Từ bây giờ quy tắc này không áp cho đơn mới. Đơn cũ giữ tỷ lệ cũ."}
        </p>
        {write.message !== null && <PopupError>{write.message}</PopupError>}
      </PopupBody>
      <PopupFooter
        confirm={approve ? "Duyệt" : draft ? "Bỏ nháp" : "Ngừng"}
        danger={!approve}
        busy={write.busy}
        onCancel={onClose}
        onConfirm={() =>
          void write.run(rule.id).then((ok) => {
            if (ok) onClose();
          })
        }
      />
    </Popup>
  );
}

/** CTV đã chọn hoặc ô tìm theo mã, họ tên. */
function CtvPick({
  id,
  value,
  disabled,
  invalid = false,
  onPick,
}: {
  id: string;
  value: { id: string; text: string } | null;
  disabled: boolean;
  invalid?: boolean;
  onPick: (v: { id: string; text: string } | null) => void;
}) {
  const [text, setText] = useState("");
  const q = useDebounced(text.trim());
  const hits = useQuery({
    queryKey: queryKey("affiliate", "list", { q, limit: 10 }),
    enabled: q !== "",
    queryFn: () => unwrap(listAffiliates({ query: { q, limit: 10 } })),
  });
  if (value !== null)
    return (
      <Chosen
        text={value.text}
        label="Chọn CTV khác"
        disabled={disabled}
        onClear={() => {
          onPick(null);
        }}
      />
    );
  return (
    <Suggest
      id={id}
      look="search"
      placeholder="Tìm mã hoặc họ tên CTV"
      disabled={disabled}
      value={text}
      onValue={setText}
      items={q === "" || hits.isError ? undefined : hits.data?.items}
      loading={q !== "" && hits.isFetching}
      aria-invalid={invalid}
      empty={hits.isError ? "Chưa tìm được CTV. Thử lại sau." : `Không có CTV nào khớp "${q}".`}
      itemKey={(a) => a.id}
      render={(a) => (
        <span className="min-w-0">
          <span className="line-clamp-2">{a.fullName}</span>
          <span className="block text-xs text-muted-foreground">{a.code ?? "Chưa có mã"}</span>
        </span>
      )}
      onPick={(a) => {
        setText("");
        onPick({ id: a.id, text: a.code === undefined ? a.fullName : `${a.code} · ${a.fullName}` });
      }}
    />
  );
}

function Chosen({
  text,
  label,
  disabled,
  onClear,
}: {
  text: string;
  label: string;
  disabled: boolean;
  onClear: () => void;
}) {
  return (
    <div className="flex min-h-9 items-center gap-2 rounded-lg border border-input bg-muted py-1 pr-1 pl-3 max-md:min-h-11">
      <span className="min-w-0 flex-1 break-words">{text}</span>
      <Button variant="ghost" size="icon-sm" aria-label={label} disabled={disabled} onClick={onClear}>
        <X />
      </Button>
    </div>
  );
}

const variantName = (v: VariantSearchHit) => `${v.productName} (mã ${v.productCode})`;

const draftOf = (r: CommissionRule | undefined): RuleDraft => ({
  name: r?.name ?? "",
  scope: r?.scope ?? "default",
  tier: r?.tier ?? "ctv",
  affiliateId: r?.affiliateId ?? "",
  goods: r?.productId !== undefined ? "product" : r?.categoryId !== undefined ? "category" : "all",
  productId: r?.productId ?? "",
  categoryId: r?.categoryId ?? "",
  rate: r === undefined ? "" : ratePercent(r.rateBp),
  from: "",
  to: "",
});

type Goods = RuleDraft["goods"];

function RuleForm({
  from,
  target,
  onClose,
}: {
  /** Có: tạo phiên bản mới của quy tắc này, giữ phạm vi và đối tượng. */
  from: CommissionRule | undefined;
  target: string;
  onClose: () => void;
}) {
  const [start] = useState(() => draftOf(from));
  const [draft, setDraft] = useState(start);
  const [ctv, setCtv] = useState<{ id: string; text: string } | null>(null);
  const [product, setProduct] = useState("");
  const [tried, setTried] = useState(false);
  // Danh mục đã xóa vẫn có trong câu trả lời (để đọc tên ở quy tắc cũ), không cho chọn mới.
  const live = useCategories().filter((c) => c.status === "active");
  const { can } = usePerms();
  const leave = useLeaveGuard("Quy tắc");
  leave.setDirty(JSON.stringify(draft) !== JSON.stringify(start));
  useLeaveBlock(leave);
  const write = useSettingsWrite(
    (key, body: CreateCommissionRuleRequest) =>
      unwrap(createAffiliateCommissionRule({ body, headers: { "Idempotency-Key": key } })),
    { done: "Đã lưu nháp quy tắc", failed: "Chưa lưu được quy tắc" },
  );
  const busy = write.busy;
  const today = todayVN();
  const [tomorrow] = useState(() => todayVN(Date.now() + 86_400_000));
  const errors = validateRule(draft, today);
  const shown = tried ? errors : {};
  const fixed = from !== undefined;
  const set = (patch: Partial<RuleDraft>) => {
    write.reset();
    setDraft((d) => ({ ...d, ...patch }));
  };
  const close = () => {
    leave.guard(onClose);
  };
  const save = async () => {
    setTried(true);
    if (Object.keys(errors).length > 0) return;
    if (await write.run(buildRule(draft, from?.ruleKey))) {
      leave.setDirty(false);
      onClose();
    }
  };
  const { goods } = draft;
  const goodsOptions: readonly { key: Goods; text: string }[] = [
    ...(draft.scope === "affiliate" ? [{ key: "all" as const, text: "Mọi sản phẩm" }] : []),
    { key: "product", text: "Một sản phẩm" },
    { key: "category", text: "Một danh mục" },
  ];

  return (
    <>
      <Popup
        icon={fixed ? Copy : Plus}
        size="md"
        title={fixed ? "Tạo phiên bản mới" : "Tạo quy tắc"}
        text="Lưu thành nháp, duyệt rồi mới có hiệu lực"
        busy={busy}
        onClose={close}
      >
        <PopupBody className="gap-3">
          <Field className="gap-1.5" data-invalid={shown.name !== undefined}>
            <FieldLabel htmlFor="qt-ten">Tên *</FieldLabel>
            <Input
              id="qt-ten"
              autoComplete="off"
              className={INPUT}
              maxLength={120}
              placeholder="VD: Mặc định 10%"
              disabled={busy}
              aria-invalid={shown.name !== undefined}
              value={draft.name}
              onChange={(e) => {
                set({ name: e.target.value });
              }}
            />
            {shown.name !== undefined && <FieldError>{shown.name}</FieldError>}
          </Field>
          {fixed ? (
            <p className="rounded-lg bg-muted px-3 py-2 break-words">
              {SCOPE_TEXT[from.scope]} · {target}
            </p>
          ) : (
            <Field className="gap-1.5">
              <FieldLabel htmlFor="qt-pham-vi">Phạm vi *</FieldLabel>
              <Select
                value={draft.scope}
                disabled={busy}
                onValueChange={(v) => {
                  const scope = SCOPES.find((s) => s === v);
                  if (scope === undefined) return;
                  setCtv(null);
                  setProduct("");
                  const first = scope === "affiliate" ? "all" : "product";
                  set({ scope, affiliateId: "", goods: first, productId: "", categoryId: "" });
                }}
              >
                <SelectTrigger
                  id="qt-pham-vi"
                  className="w-full data-[size=default]:h-9 max-md:data-[size=default]:h-11"
                >
                  <SelectValue placeholder="Chọn phạm vi" />
                </SelectTrigger>
                <SelectContent>
                  {SCOPES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {SCOPE_TEXT[s]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
          {!fixed && draft.scope === "tier" && (
            <Field className="gap-1.5">
              <FieldLabel htmlFor="qt-nhom">Nhóm *</FieldLabel>
              <Select
                value={draft.tier}
                disabled={busy}
                onValueChange={(v) => {
                  const tier = OPEN_TIERS.find((t) => t === v);
                  if (tier !== undefined) set({ tier });
                }}
              >
                <SelectTrigger id="qt-nhom" className="w-full data-[size=default]:h-9 max-md:data-[size=default]:h-11">
                  <SelectValue placeholder="Chọn nhóm" />
                </SelectTrigger>
                <SelectContent>
                  {OPEN_TIERS.map((t) => (
                    <SelectItem key={t} value={t}>
                      {TIER_TEXT[t]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
          {!fixed && draft.scope === "affiliate" && (
            <Field className="gap-1.5" data-invalid={shown.ctv !== undefined}>
              <FieldLabel htmlFor="qt-ctv">CTV *</FieldLabel>
              <CtvPick
                id="qt-ctv"
                invalid={shown.ctv !== undefined}
                value={ctv}
                disabled={busy}
                onPick={(v) => {
                  setCtv(v);
                  set({ affiliateId: v?.id ?? "" });
                }}
              />
              {shown.ctv !== undefined && <FieldError>{shown.ctv}</FieldError>}
            </Field>
          )}
          {!fixed && (draft.scope === "product" || draft.scope === "affiliate") && (
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium">Áp cho sản phẩm</span>
              <ToggleGroup
                type="single"
                variant="outline"
                aria-label="Áp cho sản phẩm"
                className="flex-wrap"
                disabled={busy}
                value={goods}
                onValueChange={(v) => {
                  const next = goodsOptions.find((o) => o.key === v);
                  if (next === undefined) return;
                  setProduct("");
                  set({ goods: next.key, productId: "", categoryId: "" });
                }}
              >
                {goodsOptions.map((o) => (
                  <ToggleGroupItem key={o.key} value={o.key} className="max-md:h-11">
                    {o.text}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              {!can("catalog.read") && goods !== "all" ? (
                <p className="text-foreground-mid">Cần quyền xem sản phẩm mới chọn được.</p>
              ) : goods === "product" ? (
                draft.productId === "" ? (
                  <VariantSearch
                    aria-label="Sản phẩm"
                    placeholder="Tìm tên hoặc mã sản phẩm"
                    onPick={(v) => {
                      setProduct(variantName(v));
                      set({ productId: v.productId });
                    }}
                  />
                ) : (
                  <Chosen
                    text={product}
                    label="Chọn sản phẩm khác"
                    disabled={busy}
                    onClear={() => {
                      set({ productId: "" });
                    }}
                  />
                )
              ) : goods === "category" ? (
                <Select
                  value={draft.categoryId}
                  disabled={busy}
                  onValueChange={(v) => {
                    set({ categoryId: v });
                  }}
                >
                  <SelectTrigger
                    aria-label="Danh mục"
                    className="w-full data-[size=default]:h-9 max-md:data-[size=default]:h-11"
                  >
                    <SelectValue placeholder="Chọn danh mục" />
                  </SelectTrigger>
                  <SelectContent>
                    {live.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : null}
            </div>
          )}
          {shown.target !== undefined && <FieldError>{shown.target}</FieldError>}
          <Field className="gap-1.5" data-invalid={shown.rate !== undefined}>
            <FieldLabel htmlFor="qt-ty-le">Tỷ lệ hoa hồng *</FieldLabel>
            <InputGroup className={INPUT}>
              <InputGroupInput
                id="qt-ty-le"
                inputMode="decimal"
                autoComplete="off"
                className="text-right tabular-nums"
                placeholder="VD: 10"
                disabled={busy}
                aria-invalid={shown.rate !== undefined}
                value={draft.rate}
                onChange={(e) => {
                  set({ rate: e.target.value });
                }}
              />
              <InputGroupAddon align="inline-end">%</InputGroupAddon>
            </InputGroup>
            {shown.rate !== undefined && <FieldError>{shown.rate}</FieldError>}
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field className="gap-1.5" data-invalid={shown.from !== undefined}>
              <FieldLabel htmlFor="qt-tu">Từ ngày</FieldLabel>
              <DateField
                id="qt-tu"
                label="Từ ngày"
                placeholder="Từ lúc duyệt"
                clearable
                min={tomorrow}
                value={draft.from}
                disabled={busy}
                invalid={shown.from !== undefined}
                onChange={(v) => {
                  set({ from: v });
                }}
              />
              {shown.from !== undefined && <FieldError>{shown.from}</FieldError>}
            </Field>
            <Field className="gap-1.5" data-invalid={shown.to !== undefined}>
              <FieldLabel htmlFor="qt-den">Đến ngày</FieldLabel>
              <DateField
                id="qt-den"
                label="Đến ngày"
                placeholder="Không hết hạn"
                clearable
                min={draft.from === "" ? today : draft.from}
                value={draft.to}
                disabled={busy}
                invalid={shown.to !== undefined}
                onChange={(v) => {
                  set({ to: v });
                }}
              />
              {shown.to !== undefined && <FieldError>{shown.to}</FieldError>}
            </Field>
          </div>
          {write.message !== null && <PopupError>{write.message}</PopupError>}
        </PopupBody>
        <PopupFooter confirm="Lưu nháp" busy={busy} onCancel={close} onConfirm={() => void save()} />
      </Popup>
      {leave.ask}
    </>
  );
}

/** Thử quy tắc: chọn CTV, sản phẩm, ngày → máy chủ trả quy tắc được áp. */
function Preview({ rules, targetOf }: { rules: readonly CommissionRule[]; targetOf: (r: CommissionRule) => string }) {
  const { can } = usePerms();
  const [ctv, setCtv] = useState<{ id: string; text: string } | null>(null);
  const [variant, setVariant] = useState<VariantSearchHit | null>(null);
  const [day, setDay] = useState(() => todayVN());
  const ready = ctv !== null && variant !== null;
  const result = useQuery({
    // Đổi quy tắc thì hỏi lại: khóa nằm dưới "affiliate" nên lần ghi nào cũng làm mới.
    queryKey: queryKey("affiliate", "preview", ctv?.id, variant?.variantId, day),
    enabled: ready,
    queryFn: () =>
      unwrap(
        previewAffiliateCommissionRule({
          query: {
            affiliateId: ctv?.id ?? "",
            variantId: variant?.variantId ?? "",
            ...(day === todayVN() ? {} : { at: `${day}T12:00:00+07:00` }),
          },
        }),
      ),
  });
  if (!can("catalog.read")) return null;
  const hit = result.data?.rule;
  const listed = hit === undefined ? undefined : rules.find((r) => r.id === hit.id);
  return (
    <Section title="Thử quy tắc" outer="max-w-3xl" className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field className="gap-1.5">
          <FieldLabel htmlFor="thu-ctv">CTV</FieldLabel>
          <CtvPick id="thu-ctv" value={ctv} disabled={false} onPick={setCtv} />
        </Field>
        <Field className="gap-1.5">
          <FieldLabel htmlFor="thu-sp">Sản phẩm</FieldLabel>
          {variant === null ? (
            <VariantSearch id="thu-sp" placeholder="Tìm tên hoặc mã sản phẩm" onPick={setVariant} />
          ) : (
            <Chosen
              text={[variant.productName, variant.color, variant.size].filter((x) => x !== "").join(" - ")}
              label="Chọn sản phẩm khác"
              disabled={false}
              onClear={() => {
                setVariant(null);
              }}
            />
          )}
        </Field>
        <Field className="gap-1.5">
          <FieldLabel htmlFor="thu-ngay">Ngày đặt đơn</FieldLabel>
          <DateField id="thu-ngay" label="Ngày đặt đơn" value={day} onChange={setDay} />
        </Field>
      </div>
      {!ready ? (
        <p className="text-foreground-mid">Chọn CTV và sản phẩm để xem quy tắc nào được áp.</p>
      ) : result.isError ? (
        <ErrorBlock error={result.error} what="kết quả thử" onRetry={() => void result.refetch()} />
      ) : result.data === undefined ? (
        <LoadingLines n={2} />
      ) : hit === undefined ? (
        <p role="status" className="rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">
          <FlaskConical className="mr-1.5 inline size-4" aria-hidden />
          Không quy tắc nào khớp: đơn này sẽ không có hoa hồng.
        </p>
      ) : (
        <div role="status" className="rounded-lg bg-primary-soft px-3 py-2">
          <p className="font-semibold break-words">
            {hit.name} · <span className="tabular-nums">{ratePercent(hit.rateBp)}%</span>
          </p>
          <p className="break-words text-foreground-mid">
            Được áp vì là quy tắc hẹp nhất khớp: {SCOPE_TEXT[hit.scope]} · {targetOf(listed ?? hit)}
          </p>
        </div>
      )}
    </Section>
  );
}
