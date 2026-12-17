// /ctv/quy-tac: quy tắc hoa hồng. Quy tắc đã duyệt không sửa: chỉ "Tạo phiên bản mới" và "Ngừng".
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  approveAffiliateCommissionRule,
  createAffiliateCommissionRule,
  listAffiliateCommissionRules,
  previewAffiliateCommissionRule,
  retireAffiliateCommissionRule,
  type CommissionRule,
  type CommissionRulePreview,
  type CreateCommissionRuleRequest,
} from "../../api";
import { errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import {
  Button,
  DataTable,
  DateField,
  Notice,
  PageHeader,
  Select,
  Stack,
  StatusChip,
  TextField,
  formatPercentBp,
  type DataColumn,
  Tip,
} from "../../ui";
import { ActionDialog } from "./ActionDialog";
import { Card } from "./Card";
import { CtvNav } from "./CtvNav";
import {
  RULE_LABEL,
  RULE_TONE,
  SCOPE_LABEL,
  TIER_LABEL,
  TIER_OPTIONS,
  Refusal,
  UUID,
  affiliateIdByCode,
  ctvKey,
  day,
  guard,
  headers,
  percentToBp,
  pick,
  usePerms,
  ymdToday,
  bpToPercent,
} from "./ctvData";
import "./ctv.css";

const SCOPES = ["affiliate", "product", "tier", "default"] as const;
const TIERS = TIER_OPTIONS.map((o) => o.value);

function target(r: CommissionRule): string {
  if (r.scope === "affiliate") return r.affiliateCode === "" ? "—" : r.affiliateCode;
  if (r.scope === "product")
    return r.productName !== "" ? r.productName : r.categoryId !== undefined ? "Danh mục" : "—";
  if (r.scope === "tier") return r.tier === undefined ? "—" : TIER_LABEL[r.tier];
  return "Mọi đơn";
}

const iso = (ymd: string) => (ymd === "" ? undefined : `${ymd}T00:00:00+07:00`);

function RuleDialog({ from, onClose }: { from: CommissionRule | null; onClose: () => void }) {
  const [name, setName] = useState(from?.name ?? "");
  const [scope, setScope] = useState<CommissionRule["scope"]>(from?.scope ?? "default");
  const [code, setCode] = useState(from?.affiliateCode ?? "");
  const [productId, setProductId] = useState(from?.productId ?? "");
  const [categoryId, setCategoryId] = useState(from?.categoryId ?? "");
  const [tier, setTier] = useState(from?.tier ?? "ctv");
  const [rate, setRate] = useState(from === null ? "" : bpToPercent(from.rateBp));
  const [validFrom, setValidFrom] = useState(ymdToday());
  const [validTo, setValidTo] = useState("");
  const act = useWriteAction((key, body: CreateCommissionRuleRequest) =>
    unwrap(createAffiliateCommissionRule({ body, headers: headers(key) })),
  );
  const bp = percentToBp(rate);
  const reason =
    name.trim() === ""
      ? "Nhập tên quy tắc"
      : scope === "affiliate" && code.trim() === ""
        ? "Nhập mã CTV"
        : scope === "product" && productId.trim() === "" && categoryId.trim() === ""
          ? "Nhập mã sản phẩm hoặc mã danh mục"
          : (productId.trim() !== "" && !UUID.test(productId.trim())) ||
              (categoryId.trim() !== "" && !UUID.test(categoryId.trim()))
            ? "Mã sản phẩm, danh mục phải dán đúng dạng mã (xxxxxxxx-xxxx-…)"
            : bp === null
              ? "Nhập tỷ lệ từ 0 đến 30%"
              : bp > 3000
                ? "Tỷ lệ tối đa 30%"
                : validTo !== "" && validTo < validFrom
                  ? "Ngày kết thúc phải sau ngày bắt đầu"
                  : undefined;
  return (
    <ActionDialog
      title={from === null ? "Tạo quy tắc hoa hồng" : `Phiên bản mới của "${from.name}"`}
      submitLabel="Lưu nháp"
      reason={reason}
      done="Đã lưu quy tắc nháp. Cần người có quyền duyệt bấm Duyệt"
      onClose={onClose}
      run={() =>
        guard(async () => {
          const affiliateId = scope === "affiliate" ? await affiliateIdByCode(code) : undefined;
          return act.run({
            ...(from === null ? {} : { ruleKey: from.ruleKey }),
            name: name.trim(),
            scope,
            rateBp: bp ?? 0,
            ...(affiliateId === undefined ? {} : { affiliateId }),
            ...(scope === "product" && productId.trim() !== "" ? { productId: productId.trim() } : {}),
            ...(scope === "product" && categoryId.trim() !== "" ? { categoryId: categoryId.trim() } : {}),
            ...(scope === "tier" ? { tier } : {}),
            ...(iso(validFrom) === undefined ? {} : { validFrom: iso(validFrom) }),
            ...(iso(validTo) === undefined ? {} : { validTo: iso(validTo) }),
          });
        })
      }
    >
      <TextField label="Tên quy tắc" required value={name} onChange={setName} maxLength={120} />
      <Select
        label="Phạm vi"
        value={scope}
        onChange={(v) => {
          setScope(pick(SCOPES, v, "default"));
        }}
        disabled={from !== null}
        options={SCOPES.map((s) => ({ value: s, label: SCOPE_LABEL[s] }))}
      />
      {scope === "affiliate" && <TextField label="Mã CTV" required value={code} onChange={setCode} />}
      {scope === "product" && (
        <>
          <TextField
            label="Mã sản phẩm"
            hint="Dán mã sản phẩm, hoặc nhập mã danh mục bên dưới."
            value={productId}
            onChange={setProductId}
          />
          <TextField label="Mã danh mục" value={categoryId} onChange={setCategoryId} />
        </>
      )}
      {scope === "tier" && (
        <Select
          label="Nhóm"
          value={tier}
          onChange={(v) => {
            setTier(pick(TIERS, v, "ctv"));
          }}
          options={TIER_OPTIONS}
        />
      )}
      <TextField
        label="Tỷ lệ hoa hồng"
        required
        suffix="%"
        hint="Tối đa 30%. Ví dụ 7,5"
        value={rate}
        onChange={setRate}
      />
      <DateField
        label="Hiệu lực từ"
        min={ymdToday()}
        value={validFrom}
        onChange={setValidFrom}
        hint="Không được trước hôm nay."
      />
      <DateField label="Đến (để trống: không hạn)" value={validTo} onChange={setValidTo} />
    </ActionDialog>
  );
}

function RuleAction({
  r,
  verb,
  done,
  call,
  danger,
}: {
  r: CommissionRule;
  verb: string;
  done: string;
  call: "approve" | "retire";
  danger?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const act = useWriteAction((key, body: { id: string }) =>
    unwrap(
      (call === "approve" ? approveAffiliateCommissionRule : retireAffiliateCommissionRule)({
        path: { id: body.id },
        headers: headers(key),
      }),
    ),
  );
  return (
    <>
      <Button
        size="sm"
        variant={danger === true ? "danger-line" : "secondary"}
        onClick={() => {
          setOpen(true);
        }}
      >
        {verb}
      </Button>
      {open && (
        <ActionDialog
          title={`${verb} quy tắc "${r.name}"?`}
          submitLabel={verb}
          danger={danger === true}
          done={done}
          onClose={() => {
            setOpen(false);
          }}
          run={() => act.run({ id: r.id })}
        >
          <p>
            {call === "approve"
              ? "Quy tắc đã duyệt có hiệu lực từ ngày bắt đầu và không sửa được nữa."
              : "Đơn mới không áp quy tắc này nữa. Hoa hồng đã ghi nhận giữ nguyên."}
          </p>
        </ActionDialog>
      )}
    </>
  );
}

function Preview() {
  const [code, setCode] = useState("");
  const [variantId, setVariantId] = useState("");
  const [at, setAt] = useState(ymdToday());
  const m = useMutation<CommissionRulePreview>({
    mutationFn: async () => {
      const affiliateId = await affiliateIdByCode(code);
      return unwrap(
        previewAffiliateCommissionRule({
          query: { affiliateId, variantId: variantId.trim(), ...(at === "" ? {} : { at: `${at}T12:00:00+07:00` }) },
        }),
      );
    },
  });
  const bad =
    code.trim() === "" ? "Nhập mã CTV" : !UUID.test(variantId.trim()) ? "Dán mã biến thể (xxxxxxxx-xxxx-…)" : undefined;
  return (
    <Card title="Thử quy tắc">
      <p className="small muted">Chọn CTV, biến thể và ngày để xem quy tắc nào sẽ được áp.</p>
      <div className="ctv-grid">
        <TextField label="Mã CTV" value={code} onChange={setCode} />
        <TextField label="Mã biến thể" value={variantId} onChange={setVariantId} />
        <DateField label="Thời điểm" value={at} onChange={setAt} />
      </div>
      <div className="ctv-row">
        <Button
          loading={m.isPending}
          loadingLabel="Đang thử…"
          {...(bad === undefined ? {} : { disabledReason: bad })}
          onClick={() => {
            m.mutate();
          }}
        >
          Thử
        </Button>
      </div>
      {m.isError && <Notice tone="err">{m.error instanceof Refusal ? m.error.message : errorMessage(m.error)}</Notice>}
      {m.data !== undefined &&
        (m.data.found && m.data.rule !== undefined ? (
          <Notice tone="ok" title={`Áp "${m.data.rule.name}": ${formatPercentBp(m.data.rule.rateBp)}`}>
            {`${SCOPE_LABEL[m.data.rule.scope]} · phiên bản ${String(m.data.rule.ruleVersion)} · hiệu lực ${day(m.data.rule.validFrom)} – ${m.data.rule.validTo === undefined ? "không hạn" : day(m.data.rule.validTo)}`}
          </Notice>
        ) : (
          <Notice tone="warn">
            Không có quy tắc nào áp. Hoa hồng của đơn này sẽ nằm ở mục "Cần xem" cho tới khi có quy tắc.
          </Notice>
        ))}
    </Card>
  );
}

export function RulesPage() {
  const perms = usePerms();
  const [dlg, setDlg] = useState<{ from: CommissionRule | null } | null>(null);
  const q = useQuery({ queryKey: ctvKey("rules"), queryFn: () => unwrap(listAffiliateCommissionRules()) });
  const canApprove = perms.can("affiliate.rules.approve");
  const cols: readonly DataColumn<CommissionRule>[] = [
    {
      key: "name",
      header: "Tên",
      grow: true,
      phone: "title",
      cell: (r) => (
        <Tip text={r.name}>
          <span className="ellip">{r.name}</span>
        </Tip>
      ),
    },
    { key: "scope", header: "Phạm vi", phone: "meta", cell: (r) => SCOPE_LABEL[r.scope] },
    { key: "target", header: "Đối tượng", truncate: true, phone: "hide", cell: target },
    { key: "rate", header: "Tỷ lệ", kind: "number", phone: "value", cell: (r) => formatPercentBp(r.rateBp) },
    {
      key: "valid",
      header: "Hiệu lực",
      phone: "hide",
      cell: (r) => `${day(r.validFrom)} – ${r.validTo === undefined ? "không hạn" : day(r.validTo)}`,
    },
    {
      key: "status",
      header: "Trạng thái",
      phone: "badge",
      cell: (r) => <StatusChip tone={RULE_TONE[r.status]}>{RULE_LABEL[r.status]}</StatusChip>,
    },
    { key: "ver", header: "Phiên bản", kind: "number", phone: "hide", cell: (r) => `v${String(r.ruleVersion)}` },
    {
      key: "act",
      header: "",
      phone: "hide",
      cell: (r) => (
        <div className="ctv-row">
          {r.status === "draft" && canApprove && (
            <RuleAction r={r} verb="Duyệt" call="approve" done="Đã duyệt quy tắc" />
          )}
          {r.status === "approved" && (
            <>
              {perms.can("affiliate.rules.manage") && (
                <Button
                  size="sm"
                  onClick={() => {
                    setDlg({ from: r });
                  }}
                >
                  Tạo phiên bản mới
                </Button>
              )}
              {canApprove && <RuleAction r={r} verb="Ngừng" call="retire" danger done="Đã ngừng quy tắc" />}
            </>
          )}
        </div>
      ),
    },
  ];
  return (
    <Stack gap="lg">
      <PageHeader
        title="Quy tắc hoa hồng"
        meta="Quy tắc đã duyệt không sửa được. Muốn đổi thì tạo phiên bản mới, duyệt rồi ngừng bản cũ."
        actions={
          <Button
            variant="primary"
            {...(perms.can("affiliate.rules.manage") ? {} : { disabledReason: "Cần quyền soạn quy tắc" })}
            onClick={() => {
              setDlg({ from: null });
            }}
          >
            Tạo quy tắc
          </Button>
        }
      />
      <CtvNav />
      <DataTable
        caption="Quy tắc hoa hồng"
        columns={cols}
        rows={q.data?.items}
        rowKey={(r) => r.id}
        loading={q.isPending}
        error={q.isError ? q.error : undefined}
        onRetry={() => void q.refetch()}
        empty={{ title: "Chưa có quy tắc nào", text: "Cần ít nhất một quy tắc mặc định đã duyệt để mở chương trình." }}
      />
      <Preview />
      {dlg !== null && (
        <RuleDialog
          from={dlg.from}
          onClose={() => {
            setDlg(null);
          }}
        />
      )}
    </Stack>
  );
}
