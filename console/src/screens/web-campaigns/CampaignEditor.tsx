// Form chiến dịch giảm giá /khuyen-mai/chien-dich/moi và /khuyen-mai/chien-dich/:id (kế hoạch M5 Task 458, dữ liệu
// theo mockup Task 487: tên đích, số mẫu, trần, SKU từ máy chủ; mockup
// docs/mockups/m5/web-campaigns.html trạng thái B, D). Tên, phần trăm, phạm vi và chọn đích (≤ 30), giờ Việt Nam, dùng
// kèm mã, hàng cắt mã; xem trước giá (API chỉ xem trước bản đã lưu: form đã sửa thì lưu trước, tệp task Quyết định 4).
// Gửi revision đã đọc; 409 version_conflict giữ nguyên form và mời mở bản mới ở tab khác. Chiến dịch đang bật không
// sửa được (máy chủ trả campaign_running): form khóa, nút Tạm dừng và sửa. Không promotion.manage: form chỉ đọc.
import { XIcon } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useLocation, useNavigate, useParams } from "react-router";
import {
  createWebCampaign,
  getWebCampaign,
  listCampaignTargets,
  saveWebCampaign,
  type WebCampaign,
  type WebCampaignInput,
  type WebCampaignPreview,
  type WebCampaignScope,
} from "../../api";
import { ApiError, errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { SEARCH_DELAY_MS, useDebounced } from "../inventory/Balances";
import { formatMoney } from "../products/productRules";
import {
  ActionBar,
  Button,
  Checkbox,
  DataTable,
  DateTimeField,
  ERR,
  IconButton,
  LoadingState,
  Notice,
  PageHeader,
  PageState,
  Select,
  Stack,
  StatusChip,
  TextField,
  toast,
  type DataColumn,
  useConflict,
  useUnsavedGuard,
} from "../../ui";
import { StateDialog, usePreview, type StateMode } from "./CampaignDialogs";
import {
  campaignKey,
  headers,
  pickedTargets,
  reloadCampaigns,
  storeCampaign,
  targetKind,
  useCampaign,
  useMaxPercent,
  usePerms,
} from "./campaignData";
import {
  NAME_MAX,
  SCOPES,
  SCOPE_TEXT,
  TARGET_MAX,
  TEXT_RAISE_CAP,
  TEXT_READ_ONLY,
  draftOf,
  emptyDraft,
  percentHint,
  percentTooHighText,
  sameAsSaved,
  statusChip,
  targetSub,
  toInput,
  validateDraft,
  type CampaignDraft,
  type PickedTarget,
} from "./campaignRules";
import "../don/don.css";
import "../len-don/len-don.css";
import "./web-campaigns.css";

/** Số đích mỗi lần tìm (Limit 1–100). */
const SEARCH_PAGE = 50;
const LIST = "/khuyen-mai/chien-dich";

const isCode = (e: unknown, code: string) => e instanceof ApiError && e.code === code;
const asScope = (v: string): WebCampaignScope => SCOPES.find((s) => s === v) ?? "categories";

function TargetPicker(o: {
  scope: Exclude<WebCampaignScope, "all">;
  picked: PickedTarget[];
  onChange: (t: PickedTarget[]) => void;
  error?: string;
}) {
  const [text, setText] = useState("");
  const q = useDebounced(text.trim(), SEARCH_DELAY_MS);
  const kind = targetKind(o.scope);
  const found = useQuery({
    queryKey: queryKey("promotion.web_campaign.targets", kind, q),
    queryFn: () => unwrap(listCampaignTargets({ query: { kind, limit: SEARCH_PAGE, ...(q === "" ? {} : { q }) } })),
  });
  const ids = new Set(o.picked.map((t) => t.id));
  const full = o.picked.length >= TARGET_MAX;
  const toggle = (t: PickedTarget) => {
    o.onChange(ids.has(t.id) ? o.picked.filter((x) => x.id !== t.id) : [...o.picked, t]);
  };
  const n = o.picked.length;
  return (
    <div className="stack-sm">
      <TextField
        label={o.scope === "products" ? "Tìm sản phẩm theo mã hoặc tên" : "Tìm trong toàn bộ danh mục"}
        placeholder={o.scope === "products" ? "Ví dụ: DAM0001 hoặc đầm suông" : "Ví dụ: Đầm, Áo sơ mi"}
        maxLength={120}
        value={text}
        onChange={setText}
      />
      {found.isError && <Notice tone="err">{errorMessage(found.error)}</Notice>}
      {found.data !== undefined && found.data.items.length > 0 && (
        <div className="res">
          {found.data.items.map((t) => {
            const on = ids.has(t.id);
            return (
              <Checkbox
                key={t.id}
                label={t.name}
                description={targetSub(t)}
                checked={on}
                disabled={!on && full}
                onChange={() => {
                  toggle(t);
                }}
              />
            );
          })}
        </div>
      )}
      {found.data?.items.length === 0 && <p className="small muted">Không có mục nào khớp.</p>}
      {found.data?.nextCursor !== undefined && (
        <p className="small muted">Còn nhiều mục khác: gõ thêm chữ để thu hẹp.</p>
      )}
      <p className="small">
        {full
          ? `Đã chọn ${String(n)}/${String(TARGET_MAX)} — bỏ bớt một mục để chọn thêm.`
          : `Đã chọn ${String(n)}/${String(TARGET_MAX)}`}
      </p>
      {o.error !== undefined && <div className={ERR}>{o.error}</div>}
      {n > 0 && (
        <div className="picks">
          {o.picked.map((t) => (
            <span key={t.id} className="tag">
              {t.name}{" "}
              <IconButton
                label={`Bỏ ${t.name}`}
                icon={<XIcon />}
                variant="text"
                size="sm"
                onClick={() => {
                  toggle(t);
                }}
              />
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

type Sample = WebCampaignPreview["samples"][number];

const SAMPLE_COLUMNS: readonly DataColumn<Sample>[] = [
  {
    key: "product",
    header: "Sản phẩm",
    cell: (r) => (
      <div className="sp">
        <span className="nm clamp2">{r.productName}</span>
        <span className="code">{r.sku}</span>
      </div>
    ),
  },
  {
    key: "list",
    header: "Giá gốc",
    align: "right",
    cell: (r) => <span className="money">{formatMoney(r.listPrice)}</span>,
  },
  {
    key: "sale",
    header: "Giá chiến dịch",
    align: "right",
    cell: (r) => <span className="money">{formatMoney(r.salePrice)}</span>,
  },
];

function PreviewCard(o: {
  preview: WebCampaignPreview | null;
  base: WebCampaign | null;
  stale: boolean;
  action: ReactNode;
}) {
  const p = o.preview;
  if (p === null) {
    const saved = o.base?.preview;
    return (
      <section className="card wc-card">
        <div className="wc-ph">
          <h2>Xem trước giá</h2>
          {o.action}
        </div>
        <p className="small muted">
          {saved !== undefined && o.base !== null && saved.revision === o.base.revision
            ? `Đã xem trước phiên bản ${String(saved.revision)}: ${String(saved.modelCount)} mẫu · ${String(saved.variantCount)} biến thể.`
            : "Chưa xem trước. Bấm Xem để xem giá mẫu trước khi kích hoạt."}
        </p>
      </section>
    );
  }
  return (
    <section className="card wc-card">
      <div className="wc-ph">
        <h2>{`Xem trước: ${String(p.modelCount)} mẫu · ${String(p.variantCount)} biến thể`}</h2>
        {o.action}
      </div>
      <p className="small muted">
        {`Theo phạm vi và phần trăm đã lưu, phiên bản ${String(p.revision)}. Giá chỉ áp khi thấp hơn giá niêm yết.`}
      </p>
      {o.stale && <p className="small">Form đã sửa sau lần xem này; bấm Xem để xem lại.</p>}
      {p.samples.length > 0 && (
        <DataTable
          caption="Giá mẫu theo chiến dịch"
          columns={SAMPLE_COLUMNS}
          rows={p.samples}
          rowKey={(r) => r.variantId}
        />
      )}
    </section>
  );
}

interface SaveBody {
  id: string;
  revision: number;
  campaign: WebCampaignInput;
}

function EditorForm(o: { base: WebCampaign | null; targets: PickedTarget[]; autoPreview: boolean }) {
  const perms = usePerms();
  const qc = useQueryClient();
  const navigate = useNavigate();
  // Bản đọc đầu tiên: props đổi sau đó (báo hiệu tải lại) không dựng lại form.
  const [initial] = useState(o.base);
  const [base, setBase] = useState(o.base);
  const [draft0] = useState<CampaignDraft>(() => (initial === null ? emptyDraft() : draftOf(initial, o.targets)));
  const [draft, setDraft] = useState<CampaignDraft>(draft0);
  const [tried, setTried] = useState(false);
  const [preview, setPreview] = useState<WebCampaignPreview | null>(null);
  const [conflict, setConflict] = useState(false);
  const [saved, setSaved] = useState(false);
  // Bản đã lưu gần nhất của form: "chưa lưu" là khác bản này (hỏi trước khi rời trang).
  const [savedDraft, setSavedDraft] = useState<CampaignDraft>(draft0);
  const conflictBox = useConflict();
  // Hộp Kích hoạt / Tạm dừng / Tạm dừng và sửa: cùng StateDialog và API với danh sách (W5).
  const [stateMode, setStateMode] = useState<StateMode | null>(null);
  const create = useWriteAction((key: string, input: WebCampaignInput) =>
    unwrap(createWebCampaign({ body: input, headers: headers(key) })),
  );
  const save = useWriteAction((key: string, b: SaveBody) =>
    unwrap(
      saveWebCampaign({
        path: { campaignId: b.id },
        body: { revision: b.revision, campaign: b.campaign },
        headers: headers(key),
      }),
    ),
  );
  const previewAction = usePreview();
  const maxPercent = useMaxPercent();

  const canManage = perms.can("promotion.manage");
  const running = base?.state === "enabled";
  const locked = !canManage || running;
  const busy = create.pending || save.pending || previewAction.pending;
  const errors = tried ? validateDraft(draft) : {};
  const writeError = base === null ? create.error : save.error;
  const tooHigh = isCode(writeError, "percent_too_high");
  const otherError = !conflict && !tooHigh ? (base === null ? create.message : save.message) : null;

  const edit = (p: Partial<CampaignDraft>) => {
    setDraft((d) => ({ ...d, ...p }));
    setSaved(false);
    // Câu lỗi của lần lưu trước (vượt trần…) nói về chữ cũ: bỏ khi sửa.
    create.reset();
    save.reset();
  };

  const after = (c: WebCampaign) => {
    storeCampaign(qc, c);
    reloadCampaigns(qc);
  };

  /**
   * 409 version_conflict: hộp "Có người vừa sửa chiến dịch này" (useConflict). Chữ đang gõ giữ nguyên; "Tải bản mới
   * rồi sửa lại" đọc bản mới làm gốc (revision mới) và dựng lại form từ nó; "Xem bản mới" mở tab khác.
   */
  const onConflict = (id: string, err: unknown) => {
    setConflict(true);
    setPreview(null);
    void conflictBox.handle(err, {
      what: "chiến dịch này",
      onView: () => {
        window.open(`${LIST}/${id}`, "_blank", "noopener");
      },
      onReload: async () => {
        let fresh: WebCampaign;
        try {
          fresh = await qc.query({
            queryKey: campaignKey(id),
            staleTime: 0,
            queryFn: () => unwrap(getWebCampaign({ path: { campaignId: id } })),
          });
        } catch (e) {
          toast(errorMessage(e), { tone: "err" });
          return;
        }
        const next = draftOf(fresh, pickedTargets(fresh));
        setBase(fresh);
        setDraft(next);
        setSavedDraft(next);
        setConflict(false);
        save.reset();
      },
    });
  };

  /** Lưu form (tạo khi chưa có); trả bản đã lưu hay null khi form sai, lỗi. */
  const persist = async (): Promise<WebCampaign | null> => {
    setTried(true);
    setConflict(false);
    const input = toInput(draft);
    if (input === null) return null;
    if (base === null) {
      const r = await create.run(input);
      if (!r.ok) return null;
      // Đã lưu: không còn gì chưa lưu trước khi chuyển sang trang của chiến dịch vừa tạo.
      flushSync(() => {
        setSavedDraft(draft);
      });
      after(r.data);
      return r.data;
    }
    const r = await save.run({ id: base.id, revision: base.revision, campaign: input });
    if (!r.ok) {
      if (isCode(r.error, "version_conflict")) onConflict(base.id, r.error);
      return null;
    }
    setBase(r.data);
    setSavedDraft(draft);
    setPreview(null);
    after(r.data);
    return r.data;
  };

  const runPreview = async (c: WebCampaign) => {
    const r = await previewAction.run({ id: c.id, revision: c.revision });
    if (r.ok) setPreview(r.data);
    else if (isCode(r.error, "version_conflict")) onConflict(c.id, r.error);
  };
  const runPreviewRef = useRef(runPreview);
  useEffect(() => {
    runPreviewRef.current = runPreview;
  });
  // Vừa tạo từ nút Xem trước giá: xem trước ngay bản vừa tạo.
  useEffect(() => {
    if (o.autoPreview && initial !== null) void runPreviewRef.current(initial);
  }, [o.autoPreview, initial]);

  const onSave = async () => {
    const isNew = base === null;
    const c = await persist();
    if (c === null) return;
    if (isNew) void navigate(`${LIST}/${c.id}`, { replace: true });
    else setSaved(true);
  };
  const onPreview = async () => {
    if (base !== null && sameAsSaved(draft, base)) {
      await runPreview(base);
      return;
    }
    const isNew = base === null;
    const c = await persist();
    if (c === null) return;
    if (isNew) void navigate(`${LIST}/${c.id}`, { replace: true, state: { previewNow: true } });
    else await runPreview(c);
  };

  const dirty = !locked && JSON.stringify(draft) !== JSON.stringify(savedDraft);
  useUnsavedGuard(dirty, { detail: "Nội dung chiến dịch đang nhập chưa được lưu." });
  const chip = base === null ? null : statusChip(base.status);
  const stale = preview !== null && base !== null && !sameAsSaved(draft, base);

  return (
    <div className="wc">
      <Stack gap="lg">
        <PageHeader
          title={base === null ? "Tạo chiến dịch" : "Sửa chiến dịch"}
          crumbs={[{ label: "Khuyến mãi" }, { label: "Chiến dịch giảm giá", to: LIST }]}
          status={chip === null ? undefined : <StatusChip tone={chip.tone}>{chip.label}</StatusChip>}
          actions={
            chip !== null && (
              <>
                {canManage && base !== null && (
                  <Button
                    disabled={dirty}
                    disabledReason={dirty ? "Lưu thay đổi trước khi đổi trạng thái." : undefined}
                    onClick={() => {
                      setStateMode(running ? "pause" : "enable");
                    }}
                  >
                    {running ? "Tạm dừng…" : "Kích hoạt…"}
                  </Button>
                )}
              </>
            )
          }
        />
        {perms.loaded && !canManage && <Notice tone="info">{TEXT_READ_ONLY}</Notice>}
        {canManage && running && (
          <Notice
            tone="warn"
            action={{
              label: "Tạm dừng và sửa",
              onClick: () => {
                setStateMode("pauseEdit");
              },
            }}
          >
            Chiến dịch đang chạy. <b>Tạm dừng để sửa</b>: trong lúc sửa, giá trên website trở về giá gốc. Sửa xong bấm
            Kích hoạt để chạy lại.
          </Notice>
        )}
        <div className="cols">
          <section className="card wc-card">
            <h2>{base === null ? "Chiến dịch mới" : "Nội dung chiến dịch"}</h2>
            <fieldset className="wc-fs wc-form" disabled={locked || busy}>
              <TextField
                label="Tên chiến dịch"
                placeholder="Ví dụ: Thu đông giảm 15%"
                required
                error={errors.name}
                hint="1–120 ký tự; phần đầu tên thành liên kết /uu-dai/… trên website"
                maxLength={NAME_MAX + 20}
                value={draft.name}
                onChange={(v) => {
                  edit({ name: v });
                }}
              />
              <div className="wc-row">
                <Select
                  label="Phạm vi"
                  value={draft.scope}
                  options={SCOPES.map((v) => ({ value: v, label: SCOPE_TEXT[v] }))}
                  onChange={(v) => {
                    edit({ scope: asScope(v), targets: [] });
                  }}
                />
                <TextField
                  label="Phần trăm giảm"
                  placeholder="Ví dụ: 15"
                  required
                  error={
                    errors.percent ??
                    (tooHigh ? `${percentTooHighText(draft.percent, maxPercent)} ${TEXT_RAISE_CAP}` : undefined)
                  }
                  hint={percentHint(maxPercent)}
                  maxLength={3}
                  suffix="%"
                  value={draft.percent}
                  onChange={(v) => {
                    edit({ percent: v });
                  }}
                />
              </div>
              {draft.scope !== "all" && !locked && (
                <TargetPicker
                  key={draft.scope}
                  scope={draft.scope}
                  picked={draft.targets}
                  error={errors.targets}
                  onChange={(targets) => {
                    edit({ targets });
                  }}
                />
              )}
              {draft.scope !== "all" && locked && (
                <div className="picks">
                  {draft.targets.map((t) => (
                    <span key={t.id} className="tag">
                      {t.name}
                    </span>
                  ))}
                </div>
              )}
              <div className="wc-row">
                <DateTimeField
                  required
                  label="Bắt đầu (giờ Việt Nam)"
                  value={draft.start}
                  error={errors.start}
                  onChange={(v) => {
                    edit({ start: v });
                  }}
                />
                <DateTimeField
                  required
                  label="Kết thúc (giờ Việt Nam)"
                  value={draft.end}
                  error={errors.end}
                  onChange={(v) => {
                    edit({ end: v });
                  }}
                />
              </div>
              <Checkbox
                label="Cho dùng mã giảm giá cùng chiến dịch"
                description="Tắt: món đang có giá chiến dịch không tính vào tiền được giảm của mã."
                checked={draft.allowCoupon}
                onChange={(v) => {
                  edit({ allowCoupon: v });
                }}
              />
              <Checkbox
                label='Hàng cắt mã: hiện các mẫu này trong mục "Siêu ưu đãi" trên website'
                checked={draft.clearance}
                onChange={(v) => {
                  edit({ clearance: v });
                }}
              />
            </fieldset>
            {otherError !== null && <Notice tone="err">{otherError}</Notice>}
            {previewAction.message !== null && !conflict && <Notice tone="err">{previewAction.message}</Notice>}
          </section>
          <aside className="stack">
            <PreviewCard
              preview={preview}
              base={base}
              stale={stale}
              action={
                !locked && (
                  <Button disabled={busy} aria-label="Xem trước giá" onClick={() => void onPreview()}>
                    Xem
                  </Button>
                )
              }
            />
          </aside>
        </div>
        {/* Ghi chú luôn có (rỗng khi chưa lưu) để nút nằm bên phải thanh như thanh Lưu của màn khác. */}
        <ActionBar
          note={
            saved ? (
              <span className="small" role="status">
                Đã lưu.
              </span>
            ) : (
              ""
            )
          }
        >
          <Button variant="text" to={LIST}>
            {locked ? "Quay lại" : "Hủy"}
          </Button>
          {!locked && (
            <>
              <Button variant="primary" disabled={busy} onClick={() => void onSave()}>
                {base === null || base.state === "draft" ? "Lưu bản nháp" : "Lưu"}
              </Button>
            </>
          )}
        </ActionBar>
      </Stack>

      {stateMode !== null && base !== null && (
        <StateDialog
          campaign={base}
          mode={stateMode}
          onClose={() => {
            setStateMode(null);
          }}
          onDone={(c) => {
            setStateMode(null);
            setBase(c);
            after(c);
          }}
        />
      )}
    </div>
  );
}

/** state của điều hướng sau khi tạo bằng nút Xem trước giá. */
function wantsPreview(state: unknown): boolean {
  return typeof state === "object" && state !== null && "previewNow" in state && state.previewNow === true;
}

function ExistingEditor({ id }: { id: string }) {
  const location = useLocation();
  const c = useCampaign(id);
  return (
    <PageState
      query={c}
      label="Đang tải chiến dịch"
      what="xem chiến dịch"
      skeleton={{ kind: "lines" }}
      notFound={{ title: "Không tìm thấy chiến dịch", back: { label: "← Chiến dịch giảm giá", to: LIST } }}
    >
      {/* EditorForm dựng form một lần từ bản đọc đầu tiên; đọc lại sau đó không ghi đè chữ đang gõ. */}
      {(base) => <EditorForm base={base} targets={pickedTargets(base)} autoPreview={wantsPreview(location.state)} />}
    </PageState>
  );
}

export function CampaignEditor() {
  const { id } = useParams();
  // Chờ biết quyền: form khóa hay mở theo promotion.manage, không vẽ form khóa rồi mở ra.
  const perms = usePerms();
  if (!perms.loaded) return <LoadingState active label="Đang tải quyền" kind="lines" />;
  return id === undefined ? (
    <EditorForm base={null} targets={[]} autoPreview={false} />
  ) : (
    <ExistingEditor key={id} id={id} />
  );
}
