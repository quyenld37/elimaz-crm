// Form nhập một kiện hàng hoàn của đơn cũ (Task 273; mockup docs/mockups/m7/hang-hoan-don-cu.html, trạng thái A, B; HV10,
// HV11; làm lại theo mockup nhom-san-pham-kho mục 9, Task 641). Mã tham chiếu gõ tay (chuẩn hóa: bỏ khoảng trắng, viết
// hoa), quét từng món, mỗi dòng một tình trạng (Bán lại được / Hỏng), ghi chú ≤ 500 chỉ nằm trong phiếu. Nhập kho = tồn
// tăng ngay; hỏi lại trước khi nhập (S16); mỗi kiện một lần (409 → lần nhập cũ).
import { MinusIcon, PlusIcon, XIcon } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import {
  createLegacyReturn,
  getLegacyReturn,
  getMe,
  listWarehouses,
  searchVariants,
  type CreateLegacyReturnRequest,
  type LegacyReturn,
} from "../../../api";
import { ApiError, errorMessage, unwrap } from "../../../app/errors";
import { useWriteAction } from "../../../app/idempotency";
import { queryKey } from "../../../app/queryClient";
import { shortTime } from "../../../app/time";
import {
  ActionBar,
  Button,
  Dialog,
  EmptyState,
  ErrorState,
  IconButton,
  Input,
  Notice,
  Segmented,
  Select,
  TextField,
  Label,
} from "../../../ui";
import { canAt, matchHit } from "../stocktakeRules";
import { ConfirmFooter } from "../m7Parts";
import {
  NOTE_MAX,
  QTY_MAX,
  addScan,
  blockedReason,
  dayKey,
  normalizeReference,
  formCounts,
  qtyError,
  referenceError,
  returnCounts,
  summary,
  type FormLine,
} from "./legacyRules";

export const PERM_LEGACY = "inventory.legacy_return.create";
export const TEXT_NO_LEGACY_WAREHOUSE = "Bạn chưa được nhập hàng hoàn ở kho nào";

const meKey = queryKey("identity.me");
const warehousesKey = queryKey("inventory.warehouses");

export function LegacyReturnForm(props: { onCreated: () => void; onJump: (day: string, id: string) => void }) {
  const { onCreated, onJump } = props;
  const me = useQuery({ queryKey: meKey, queryFn: () => unwrap(getMe()) });
  const warehouses = useQuery({ queryKey: warehousesKey, queryFn: () => unwrap(listWarehouses()) });
  const [picked, setPicked] = useState<string | null>(null);
  const [rawRef, setRawRef] = useState("");
  const [lines, setLines] = useState<FormLine[]>([]);
  const [note, setNote] = useState("");
  const [scanText, setScanText] = useState("");
  const [notFound, setNotFound] = useState<string | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [result, setResult] = useState<LegacyReturn | null>(null);
  const [existingId, setExistingId] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const seq = useRef(0);
  const scanId = useId();

  const grants = me.data?.grants;
  const options = useMemo(
    () => (warehouses.data ?? []).filter((w) => w.status === "active" && canAt(grants ?? [], PERM_LEGACY, w.id)),
    [warehouses.data, grants],
  );
  const wh = options.find((w) => w.id === picked) ?? options[0];
  const ref = normalizeReference(rawRef);
  const refErr = referenceError(ref);
  const reason = blockedReason(ref, lines);

  const create = useWriteAction((key: string, body: CreateLegacyReturnRequest) =>
    unwrap(createLegacyReturn({ body, headers: { "Idempotency-Key": key } })),
  );
  const existing = useQuery({
    queryKey: queryKey("inventory.legacy_return", existingId ?? ""),
    enabled: existingId !== null && existingId !== "",
    queryFn: () => unwrap(getLegacyReturn({ path: { id: existingId ?? "" } })),
  });

  const scan = async () => {
    const code = scanText.trim();
    if (code === "") return;
    setScanText("");
    setNotFound(null);
    setLookupError(null);
    try {
      const hit = matchHit(code, await unwrap(searchVariants({ query: { q: code, limit: 20 } })));
      if (hit === null) {
        setNotFound(code);
        return;
      }
      setLines((cur) => addScan(cur, hit, () => `n${String(++seq.current)}`));
      setResult(null);
    } catch (e) {
      setLookupError(errorMessage(e));
    }
  };
  const onScanKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    void scan();
  };
  const patch = (id: string, p: Partial<FormLine>) => {
    setLines((cur) => cur.map((l) => (l.id === id ? { ...l, ...p } : l)));
  };

  const submit = async () => {
    if (wh === undefined || reason !== null) return;
    setExistingId(null);
    setResult(null);
    const body: CreateLegacyReturnRequest = {
      warehouseId: wh.id,
      reference: ref,
      ...(note.trim() === "" ? {} : { note: note.trim() }),
      lines: lines.map((l) => ({ variantId: l.variantId, qty: l.qty, condition: l.condition })),
    };
    const r = await create.run(body);
    setAsking(false);
    if (r.ok) {
      setResult(r.data);
      setLines([]);
      setRawRef("");
      setNote("");
      onCreated();
    } else if (r.error instanceof ApiError && r.error.code === "legacy_return_exists") {
      const id = r.error.details.existingId;
      setExistingId(typeof id === "string" ? id : "");
    }
  };

  const failed = me.error ?? warehouses.error;
  const exists = create.error instanceof ApiError && create.error.code === "legacy_return_exists";
  const found = existing.data;
  const whOf = (id: string) => warehouses.data?.find((w) => w.id === id)?.name ?? "kho";
  const sums = formCounts(lines);

  if (!me.isPending && !warehouses.isPending && failed === null && wh === undefined) {
    return (
      <EmptyState
        title={TEXT_NO_LEGACY_WAREHOUSE}
        text="Ô Kho nhận chỉ có kho bạn được giao. Báo Chủ nếu cần thêm kho."
      />
    );
  }

  return (
    <div className="stk-stack">
      {failed !== null && (
        <ErrorState
          error={failed}
          onRetry={() => {
            void me.refetch();
            void warehouses.refetch();
          }}
        />
      )}
      <div className="stk-panel">
        <h2>Nhập kiện hàng hoàn</h2>
        <div className="m7-two">
          <Select
            label="Kho nhận"
            placeholder="Chọn kho nhận"
            value={wh?.id ?? ""}
            options={options.map((w) => ({ value: w.id, label: w.name }))}
            onChange={setPicked}
          />
          <TextField
            label="Mã tham chiếu"
            required
            placeholder="VD: SPXVN0412345678"
            maxLength={100}
            value={rawRef}
            error={refErr ?? undefined}
            hint={`Mã vận đơn in trên kiện hoặc mã đơn cũ.${ref !== "" && ref !== rawRef ? ` Sẽ lưu là ${ref}.` : ""}`}
            onChange={setRawRef}
          />
        </div>

        <div className="m7-scanbox">
          <Label htmlFor={scanId}>Quét hoặc gõ SKU để thêm món</Label>
          <Input
            id={scanId}
            className="stk-scan"
            placeholder="Quét barcode hoặc gõ SKU rồi Enter"
            autoComplete="off"
            value={scanText}
            onChange={(e) => {
              setScanText(e.target.value);
            }}
            onKeyDown={onScanKey}
          />
        </div>
        {notFound !== null && (
          <Notice tone="err" title={`Không thấy mã ${notFound}.`}>
            Kiểm lại tem, hoặc gõ SKU.
          </Notice>
        )}
        {lookupError !== null && <Notice tone="err" title={lookupError} />}

        {lines.length > 0 && (
          <div>
            {lines.map((l) => {
              const qe = qtyError(l.qty);
              return (
                <div className={qe === null ? "m7-lrow" : "m7-lrow is-err"} key={l.id}>
                  <div className="m7-lmain">
                    <span className="stk-sku">{l.sku}</span>
                    <span className="stk-nm stk-clamp">{l.name}</span>
                  </div>
                  <span className="stk-stepper">
                    <Button
                      aria-label={`Bớt 1 ${l.sku}`}
                      disabled={l.qty <= 1}
                      onClick={() => {
                        patch(l.id, { qty: l.qty - 1 });
                      }}
                    >
                      <MinusIcon aria-hidden="true" />
                    </Button>
                    <Input
                      className="stk-qty"
                      inputMode="numeric"
                      aria-label={`Số lượng ${l.sku}`}
                      aria-invalid={qe !== null}
                      value={String(l.qty)}
                      onChange={(e) => {
                        const n = Number.parseInt(e.target.value.replace(/\D/g, ""), 10);
                        patch(l.id, { qty: Number.isNaN(n) ? 0 : n });
                      }}
                    />
                    <Button
                      aria-label={`Thêm 1 ${l.sku}`}
                      disabled={l.qty >= QTY_MAX}
                      onClick={() => {
                        patch(l.id, { qty: l.qty + 1 });
                      }}
                    >
                      <PlusIcon aria-hidden="true" />
                    </Button>
                  </span>
                  <Segmented
                    label={`Tình trạng ${l.sku}`}
                    value={l.condition}
                    onChange={(v) => {
                      patch(l.id, { condition: v === "damaged" ? "damaged" : "sellable" });
                    }}
                    options={[
                      { value: "sellable", label: "Bán lại được" },
                      { value: "damaged", label: "Hỏng" },
                    ]}
                  />
                  <IconButton
                    label={`Bỏ ${l.sku}`}
                    icon={<XIcon />}
                    variant="text"
                    onClick={() => {
                      setLines((cur) => cur.filter((x) => x.id !== l.id));
                    }}
                  />
                  {qe !== null && <p className="small err-text m7-full">{qe}</p>}
                </div>
              );
            })}
            <p className="small muted">
              Quét một mã nhiều lần để cộng số lượng. Cùng một mã có cả cái tốt và cái hỏng: đổi dòng đã quét sang Hỏng
              rồi quét mã đó lần nữa để có dòng Bán lại được mới. Hàng hỏng vào ngăn hàng lỗi, không bán được.
            </p>
          </div>
        )}

        <TextField
          label="Ghi chú (không bắt buộc)"
          multiline
          maxLength={NOTE_MAX}
          placeholder="VD: khách trả vì sai size, hãng giao lại sau 2 tuần"
          hint="Chỉ lưu trong phiếu nhập, không vào nhật ký."
          value={note}
          onChange={setNote}
        />
      </div>

      {create.error !== null && !exists && <Notice tone="err" title={create.message ?? errorMessage(create.error)} />}
      {exists && (
        <Notice
          tone="err"
          title={`Kiện ${found?.reference ?? ref} đã nhập rồi.`}
          action={
            found === undefined
              ? undefined
              : {
                  label: "Xem lần nhập cũ",
                  onClick: () => {
                    onJump(dayKey(found.createdAt), found.id);
                  },
                }
          }
        >
          {found === undefined
            ? "Không nhập lại, kẻo tồn bị cộng hai lần."
            : `Nhập lúc ${shortTime(found.createdAt)} vào ${whOf(found.warehouseId)} (${found.createdBy.name}). Không nhập lại, kẻo tồn bị cộng hai lần.`}
        </Notice>
      )}
      {result !== null && (
        <>
          <Notice tone="ok" title={`Đã nhập kiện ${result.reference} vào ${whOf(result.warehouseId)}.`}>
            {`${String(returnCounts(result).total)} cái, ${String(returnCounts(result).damaged)} hỏng.`}
          </Notice>
          <div className="m7-acts">
            <Button variant="secondary" to={`/kho/phieu/${result.stockDocumentId}`}>
              Xem phiếu nhập
            </Button>
            {result.damageDocumentId !== undefined && (
              <Button variant="secondary" to={`/kho/phieu/${result.damageDocumentId}`}>
                Xem phiếu chuyển hàng lỗi
              </Button>
            )}
            <Button
              variant="primary"
              onClick={() => {
                setResult(null);
              }}
            >
              Nhập kiện khác
            </Button>
          </div>
        </>
      )}

      <ActionBar
        note={
          create.pending ? "Đang nhập… không bấm lại" : lines.length > 0 && reason !== null ? reason : summary(lines)
        }
      >
        <Button
          variant="primary"
          loading={create.pending}
          loadingLabel="Đang nhập…"
          disabled={reason !== null}
          title={reason ?? undefined}
          onClick={() => {
            create.reset();
            setAsking(true);
          }}
        >
          Nhập kho
        </Button>
      </ActionBar>

      {asking && wh !== undefined && (
        <Dialog
          open
          title={`Nhập kiện ${ref} vào ${wh.name}?`}
          tone="warn"
          busy={create.pending}
          onClose={() => {
            setAsking(false);
          }}
          footer={
            <ConfirmFooter
              onBack={() => {
                setAsking(false);
              }}
              onConfirm={() => {
                void submit();
              }}
              pending={create.pending}
              label="Nhập kho"
            />
          }
        >
          <p>
            {`${String(sums.total)} cái: ${String(sums.sellable)} vào hàng bán được, ${String(sums.damaged)} vào ngăn hàng lỗi. Tồn tăng ngay.`}
          </p>
          <p className="small muted">
            Mỗi kiện chỉ nhập một lần. Nhập nhầm thì làm phiếu xuất hoặc điều chỉnh ở Phiếu kho.
          </p>
        </Dialog>
      )}
    </div>
  );
}
