// Form nhập một kiện hàng hoàn của đơn cũ (Task 273, HV10, HV11; Task 641; Task 729 làm lại trên khung). Mã tham chiếu gõ
// tay (chuẩn hóa: bỏ khoảng trắng, viết hoa), quét từng món, mỗi dòng một tình trạng (Bán lại được / Hỏng), ghi chú ≤ 500
// chỉ nằm trong phiếu. Nhập kho = tồn tăng ngay; hỏi lại trước khi nhập (S16); mỗi kiện một lần (409 → lần nhập cũ).
// Task 729: nút Nhập kho khóa thì lý do hiện ở chữ của thanh nút (khung chưa có chú thích nút khóa).
import { useQuery } from "@tanstack/react-query";
import { Minus, Plus, X } from "lucide-react";
import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Link } from "react-router";
import {
  createLegacyReturn,
  getLegacyReturn,
  searchVariants,
  type CreateLegacyReturnRequest,
  type LegacyReturn,
} from "../../../api";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ApiError, errorMessage, unwrap } from "../../../app/errors";
import { useWriteAction } from "../../../app/idempotency";
import { queryKey } from "../../../app/queryClient";
import {
  Code,
  ConfirmDialog,
  EmptyBlock,
  ErrorBlock,
  ErrorLine,
  LoadingLines,
  OneLine,
  Section,
  formatDateTime,
} from "../../../shared/khung";
import { useInventoryPerms, useWarehouses } from "../inventoryData";
import { ActionBar } from "../parts";
import { canAt, matchHit } from "../stocktakeRules";
import {
  NOTE_MAX,
  QTY_MAX,
  addScan,
  blockedReason,
  dayKey,
  formCounts,
  normalizeReference,
  qtyError,
  referenceError,
  returnCounts,
  summary,
  type FormLine,
} from "./legacyRules";

export const PERM_LEGACY = "inventory.legacy_return.create";
export const TEXT_NO_LEGACY_WAREHOUSE = "Bạn chưa được nhập hàng hoàn ở kho nào";

export function LegacyReturnForm(props: { onCreated: () => void; onJump: (day: string, id: string) => void }) {
  const { onCreated, onJump } = props;
  const perms = useInventoryPerms();
  const warehouses = useWarehouses();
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
  const refId = useId();
  const noteId = useId();
  const grants = perms.grants;
  const options = useMemo(
    () => (warehouses.data ?? []).filter((w) => w.status === "active" && canAt(grants, PERM_LEGACY, w.id)),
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

  const exists = create.error instanceof ApiError && create.error.code === "legacy_return_exists";
  const found = existing.data;
  const whOf = (id: string) => warehouses.data?.find((w) => w.id === id)?.name ?? "kho";
  const sums = formCounts(lines);

  if (warehouses.error !== null) {
    const e = warehouses.error;
    return (
      <ErrorBlock
        what="danh sách kho"
        {...(e instanceof ApiError ? { requestId: e.requestId } : {})}
        onRetry={() => void warehouses.refetch()}
      />
    );
  }
  if (!perms.loaded || warehouses.isPending) return <LoadingLines rows={6} />;
  if (wh === undefined) {
    return (
      <EmptyBlock
        title={TEXT_NO_LEGACY_WAREHOUSE}
        text="Ô Kho nhận chỉ có kho bạn được giao. Báo Chủ nếu cần thêm kho."
      />
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <Section title="Nhập kiện hàng hoàn">
        <div className="flex min-w-0 flex-col gap-4">
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1.5">
              <Label htmlFor="hoan-kho">Kho nhận</Label>
              <Select value={wh.id} onValueChange={setPicked}>
                <SelectTrigger id="hoan-kho" className="w-full">
                  <SelectValue placeholder="Chọn kho nhận" />
                </SelectTrigger>
                <SelectContent>
                  {options.map((w) => (
                    <SelectItem key={w.id} value={w.id}>
                      {w.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Field data-invalid={refErr !== null || undefined}>
              <FieldLabel htmlFor={refId}>Mã tham chiếu *</FieldLabel>
              <Input
                id={refId}
                required
                placeholder="VD: SPXVN0412345678"
                maxLength={100}
                value={rawRef}
                aria-invalid={refErr !== null}
                onChange={(e) => {
                  setRawRef(e.target.value);
                }}
              />
              {refErr !== null ? (
                <FieldError>{refErr}</FieldError>
              ) : (
                <FieldDescription>
                  {`Mã vận đơn in trên kiện hoặc mã đơn cũ.${ref !== "" && ref !== rawRef ? ` Sẽ lưu là ${ref}.` : ""}`}
                </FieldDescription>
              )}
            </Field>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={scanId}>Quét hoặc gõ SKU để thêm món</Label>
            <Input
              id={scanId}
              className="h-12 text-lg"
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
            <ErrorLine text={`Không thấy mã ${notFound}.`} action={<p>Kiểm lại tem, hoặc gõ SKU.</p>} />
          )}
          {lookupError !== null && <ErrorLine text={lookupError} />}
          {lines.length === 0 ? (
            <p className="text-sm text-muted-foreground">Chưa có món nào</p>
          ) : (
            <div className="flex min-w-0 flex-col gap-2">
              <ul aria-label="Món trong kiện" className="flex min-w-0 flex-col divide-y">
                {lines.map((l) => (
                  <LineRow
                    key={l.id}
                    l={l}
                    onPatch={(p) => {
                      patch(l.id, p);
                    }}
                    onRemove={() => {
                      setLines((cur) => cur.filter((x) => x.id !== l.id));
                    }}
                  />
                ))}
              </ul>
              <p className="text-sm text-muted-foreground">
                Quét một mã nhiều lần để cộng số lượng. Cùng một mã có cả cái tốt và cái hỏng: đổi dòng đã quét sang
                Hỏng rồi quét mã đó lần nữa để có dòng Bán lại được mới. Hàng hỏng vào ngăn hàng lỗi, không bán được.
              </p>
            </div>
          )}
          <Field>
            <FieldLabel htmlFor={noteId}>Ghi chú (không bắt buộc)</FieldLabel>
            <Textarea
              id={noteId}
              maxLength={NOTE_MAX}
              placeholder="VD: khách trả vì sai size, hãng giao lại sau 2 tuần"
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
              }}
            />
            <FieldDescription>Chỉ lưu trong phiếu nhập, không vào nhật ký.</FieldDescription>
          </Field>
        </div>
      </Section>
      {create.error !== null && !exists && <ErrorLine text={create.message ?? errorMessage(create.error)} />}
      {exists && (
        <ErrorLine
          text={`Kiện ${found?.reference ?? ref} đã nhập rồi.`}
          action={
            <>
              <p>
                {found === undefined
                  ? "Không nhập lại, kẻo tồn bị cộng hai lần."
                  : `Nhập lúc ${formatDateTime(found.createdAt)} vào ${whOf(found.warehouseId)} (${found.createdBy.name}). Không nhập lại, kẻo tồn bị cộng hai lần.`}
              </p>
              {found !== undefined && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    onJump(dayKey(found.createdAt), found.id);
                  }}
                >
                  Xem lần nhập cũ
                </Button>
              )}
            </>
          }
        />
      )}
      {result !== null && (
        <Alert role="status">
          <AlertTitle>{`Đã nhập kiện ${result.reference} vào ${whOf(result.warehouseId)}.`}</AlertTitle>
          <AlertDescription>
            <p>{`${String(returnCounts(result).total)} cái, ${String(returnCounts(result).damaged)} hỏng.`}</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" asChild>
                <Link to={`/kho/phieu?mo=${result.stockDocumentId}`}>Xem phiếu nhập</Link>
              </Button>
              {result.damageDocumentId !== undefined && (
                <Button size="sm" variant="outline" asChild>
                  <Link to={`/kho/phieu?mo=${result.damageDocumentId}`}>Xem phiếu chuyển hàng lỗi</Link>
                </Button>
              )}
              <Button
                size="sm"
                onClick={() => {
                  setResult(null);
                }}
              >
                Nhập kiện khác
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      )}
      <ActionBar note={create.pending ? "Đang nhập… không bấm lại" : (reason ?? summary(lines))}>
        <Button
          disabled={reason !== null || create.pending}
          onClick={() => {
            create.reset();
            setAsking(true);
          }}
        >
          {create.pending ? "Đang nhập…" : "Nhập kho"}
        </Button>
      </ActionBar>
      <ConfirmDialog
        open={asking}
        onOpenChange={(o) => {
          if (!o) setAsking(false);
        }}
        title={`Nhập kiện ${ref} vào ${wh.name}?`}
        text={`${String(sums.total)} cái: ${String(sums.sellable)} vào hàng bán được, ${String(sums.damaged)} vào ngăn hàng lỗi. Tồn tăng ngay. Mỗi kiện chỉ nhập một lần. Nhập nhầm thì làm phiếu xuất hoặc điều chỉnh ở Phiếu kho.`}
        confirmLabel="Nhập kho"
        cancelLabel="Quay lại"
        danger={false}
        busy={create.pending}
        onConfirm={() => void submit()}
      />
    </div>
  );
}

function LineRow({
  l,
  onPatch,
  onRemove,
}: {
  l: FormLine;
  onPatch: (p: Partial<FormLine>) => void;
  onRemove: () => void;
}) {
  const qe = qtyError(l.qty);
  return (
    <li className="flex min-w-0 flex-col gap-2 py-2" aria-invalid={qe !== null || undefined}>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="flex min-w-0 flex-1 basis-40 flex-col">
          <Code cut>{l.sku}</Code>
          <OneLine className="text-sm" text={l.name} />
        </span>
        <span className="flex shrink-0 items-center gap-1">
          <Button
            variant="outline"
            size="icon-sm"
            aria-label={`Bớt 1 ${l.sku}`}
            disabled={l.qty <= 1}
            onClick={() => {
              onPatch({ qty: l.qty - 1 });
            }}
          >
            <Minus />
          </Button>
          <Input
            className="h-8 w-16 text-right tabular-nums"
            inputMode="numeric"
            aria-label={`Số lượng ${l.sku}`}
            aria-invalid={qe !== null}
            value={String(l.qty)}
            onChange={(e) => {
              const n = Number.parseInt(e.target.value.replace(/\D/g, ""), 10);
              onPatch({ qty: Number.isNaN(n) ? 0 : n });
            }}
          />
          <Button
            variant="outline"
            size="icon-sm"
            aria-label={`Thêm 1 ${l.sku}`}
            disabled={l.qty >= QTY_MAX}
            onClick={() => {
              onPatch({ qty: l.qty + 1 });
            }}
          >
            <Plus />
          </Button>
        </span>
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          aria-label={`Tình trạng ${l.sku}`}
          value={l.condition}
          onValueChange={(v) => {
            if (v !== "") onPatch({ condition: v === "damaged" ? "damaged" : "sellable" });
          }}
        >
          <ToggleGroupItem value="sellable">Bán lại được</ToggleGroupItem>
          <ToggleGroupItem value="damaged">Hỏng</ToggleGroupItem>
        </ToggleGroup>
        <Button variant="ghost" size="icon-sm" aria-label={`Bỏ ${l.sku}`} onClick={onRemove}>
          <X />
        </Button>
      </div>
      {qe !== null && <p className="text-sm text-destructive">{qe}</p>}
    </li>
  );
}
