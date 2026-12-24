// Form lập phiếu kho (plan docs/plan/kho-hang.md việc 2): popup lớn trên danh sách, điện thoại là ngăn kéo. `direction`
// chọn chiều nhập, xuất; giá chỉ có ở phiếu nhập.
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { ArrowRight, Check, Lock, Plus, Printer, Save, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { listWarehouses, type StockDocument, type Warehouse } from "../../api";
import { errorMessage, unwrap } from "../../app/errors";
import { outcomeUnknown } from "../../app/idempotency";
import { TOPICS, queryKey } from "../../app/queryClient";
import { useIsMobile } from "@/hooks/use-mobile";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  ErrorBlock,
  FullDialog,
  LoadingLines,
  LockedItems,
  LockedMenu,
  Money,
  Popup,
  PopupFooter,
  Section,
  failToast,
  formatCount,
  thumbSrc,
  useLeaveBlock,
  useLeaveGuard,
  usePerms,
} from "../../shared/khung";
import { listProductRows, type ProductRowApi, type VariantRowApi, type VariantStock } from "../../shared/productRows";
import { DocLines, type LineItem } from "./DocLines";
import { ALL_STATUSES, costText } from "./docProducts";
import {
  MAX_LINES,
  addReason,
  addScanned,
  checkLines,
  formatUnits,
  insufficientLine,
  setQuantities,
  toApiLines,
  totals,
  type EditLine,
} from "./documentRules";
import { listStockMoves, type Party } from "./pendingApi";
import { SizeGrid } from "./SizeGrid";
import { useSaveDoc } from "./useSaveDoc";
import { VariantFinder } from "./VariantFinder";

export type Direction = "in" | "out";
export interface DocHead {
  warehouseId: string;
  party: Party;
}

const TEXT = {
  in: {
    title: "Nhập kho",
    verb: "nhập",
    party: "Loại nhập hàng",
    done: "Đã nhập kho",
    note: "VD: Hàng xưởng giao đợt 2",
  },
  out: {
    title: "Xuất kho",
    verb: "xuất",
    party: "Loại trả hàng",
    done: "Đã xuất kho",
    note: "VD: Áo bị rách khi đóng gói",
  },
} as const;
const REASONS = ["Hỏng", "Mất", "Dùng nội bộ"];
const PARTIES: readonly { id: Party; label: string }[] = [
  { id: "supplier", label: "Nhà cung cấp" },
  { id: "other", label: "Khác" },
];
const STEP_TEXT = { document: "lập phiếu", lines: "ghi dòng phiếu", post: "ghi sổ phiếu", done: "đọc phiếu" } as const;
const NOTE_MAX = 500;

export function DocForm({
  direction,
  initial,
  onClose,
  onNew,
  onView,
}: {
  direction: Direction;
  /** Kho, loại giữ lại khi chọn "Tiếp tục thêm". */
  initial: DocHead;
  onClose: () => void;
  onNew: (head: DocHead) => void;
  onView: (key: string) => void;
}) {
  const leave = useLeaveGuard("Phiếu", "Bỏ thay đổi?");
  const save = useSaveDoc();
  const busy = useRef(false);
  // Bỏ thay đổi thì hủy luôn phiếu còn dở, dù rời bằng nút Đóng, nút Back hay menu.
  const block = {
    ...leave,
    guard: (go: () => void) => {
      leave.guard(() => {
        save.abandon();
        go();
      });
    },
  };
  useLeaveBlock(block);
  const close = () => {
    if (!busy.current) block.guard(onClose);
  };
  const { title } = TEXT[direction];
  const warehouses = useQuery({
    queryKey: queryKey(TOPICS.balance, "warehouses"),
    queryFn: () => unwrap(listWarehouses()),
  });
  return (
    <FullDialog title={title} text="Chọn sản phẩm, gõ số lượng rồi Lưu" onClose={close}>
      <header className="flex shrink-0 items-center gap-3 border-b bg-card px-4 py-3 md:px-6">
        <h2 className="min-w-0 flex-1 truncate text-2xl font-bold tracking-tight">{title}</h2>
        <Button variant="ghost" size="icon-lg" aria-label="Đóng" onClick={close}>
          <X />
        </Button>
      </header>
      {warehouses.data === undefined && warehouses.isError ? (
        <ErrorBlock error={warehouses.error} what="danh sách kho" onRetry={() => void warehouses.refetch()} />
      ) : warehouses.data === undefined ? (
        <div className="p-6">
          <LoadingLines n={8} />
        </div>
      ) : (
        <Editor
          direction={direction}
          initial={initial}
          warehouses={warehouses.data.filter((w) => w.status === "active")}
          save={save}
          onDirty={leave.setDirty}
          onBusy={(v) => {
            busy.current = v;
          }}
          onCancel={close}
          onClose={onClose}
          onNew={onNew}
          onView={onView}
        />
      )}
      {leave.ask}
    </FullDialog>
  );
}

/** Tồn ở kho đã chọn của các mẫu đang có trên phiếu. */
function useStock(codes: readonly string[], warehouseId: string): Record<string, VariantStock> {
  return useQueries({
    queries: codes.map((code) => ({
      queryKey: queryKey(TOPICS.balance, "doc-stock", code, warehouseId),
      enabled: warehouseId !== "",
      queryFn: () => listProductRows({ code, warehouseId, status: ALL_STATUSES, limit: 5 }),
    })),
    combine: (results) =>
      Object.fromEntries(
        results.flatMap((r) =>
          (r.data?.items ?? []).flatMap((p) =>
            p.variants.flatMap((v) => (v.stock === undefined ? [] : [[v.id, v.stock] as const])),
          ),
        ),
      ),
  });
}

function Editor({
  direction,
  initial,
  warehouses,
  save,
  onDirty,
  onBusy,
  onCancel,
  onClose,
  onNew,
  onView,
}: {
  direction: Direction;
  initial: DocHead;
  warehouses: readonly Warehouse[];
  save: ReturnType<typeof useSaveDoc>;
  onDirty: (v: boolean) => void;
  onBusy: (v: boolean) => void;
  onCancel: () => void;
  onClose: () => void;
  onNew: (head: DocHead) => void;
  onView: (key: string) => void;
}) {
  const qc = useQueryClient();
  const phone = useIsMobile();
  const { can } = usePerms();
  const { verb, party: partyLabel, done, note: noteHint } = TEXT[direction];
  const kind = direction === "in" ? "import" : "export";
  const showPrice = direction === "in" && can("catalog.cost.read");

  const [picked, setPicked] = useState(initial.warehouseId);
  // Chỉ một kho thì chọn sẵn.
  const warehouseId = picked !== "" ? picked : warehouses.length === 1 ? (warehouses[0]?.id ?? "") : "";
  const [party, setParty] = useState<Party>(initial.party);
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<EditLine[]>([]);
  const [items, setItems] = useState<Readonly<Record<string, LineItem>>>({});
  const [grid, setGrid] = useState<ProductRowApi | null>(null);
  const [scanning, setScanning] = useState(false);
  const [tried, setTried] = useState(false);
  const [fail, setFail] = useState<{ step: keyof typeof STEP_TEXT; error: unknown } | null>(null);
  const [finished, setFinished] = useState<StockDocument | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const stock = useStock([...new Set(lines.flatMap((l) => items[l.variantId]?.productCode ?? []))], warehouseId);

  const touch = () => {
    onDirty(true);
  };
  const remember = (p: ProductRowApi, variants: readonly VariantRowApi[]) => {
    const image = thumbSrc(p.cover);
    setItems((old) => ({
      ...old,
      ...Object.fromEntries(
        variants.map((v) => [
          v.id,
          {
            productCode: p.code,
            name: p.name,
            color: v.color,
            size: v.size,
            sku: v.sku,
            ...(image === undefined ? {} : { image }),
          },
        ]),
      ),
    }));
  };
  const addOne = (p: ProductRowApi, v: VariantRowApi) => {
    remember(p, [v]);
    touch();
    setLines((old) => addScanned(old, v.id, showPrice ? costText(v) : ""));
  };
  const change = (variantId: string, patch: Partial<EditLine>) => {
    touch();
    setLines((old) => old.map((l) => (l.variantId === variantId ? { ...l, ...patch } : l)));
  };

  // Thiếu hàng: tô đỏ đúng dòng tới khi số gõ không còn vượt.
  const short = fail === null ? null : insufficientLine(fail.error, lines);
  const errors: Record<string, string> = tried ? checkLines(lines, kind) : {};
  if (short !== null && lines.some((l) => l.variantId === short.variantId && Number(l.qty) > short.available))
    errors[short.variantId] ??= `Không đủ hàng: có thể bán còn ${formatUnits(short.available)}`;
  const warehouseError = tried && warehouseId === "" ? "Chọn kho" : undefined;
  const linesError = !tried
    ? undefined
    : lines.length === 0
      ? "Thêm ít nhất một sản phẩm."
      : lines.length > MAX_LINES
        ? `Một phiếu tối đa ${formatCount(MAX_LINES)} dòng.`
        : undefined;
  const sum = totals(lines);

  const submit = async () => {
    setTried(true);
    setFail(null);
    if (
      warehouseId === "" ||
      lines.length === 0 ||
      lines.length > MAX_LINES ||
      Object.keys(checkLines(lines, kind)).length > 0
    ) {
      failToast("Chưa lưu được", "Có ô chưa đúng, xem chỗ báo đỏ");
      requestAnimationFrame(() => {
        root.current?.querySelector('[aria-invalid="true"]')?.scrollIntoView({ block: "center" });
      });
      return;
    }
    onBusy(true);
    const sent = toApiLines(lines, kind).map((l) => (showPrice ? l : { variantId: l.variantId, quantity: l.quantity }));
    const r = await save.save({ warehouseId, kind, note: note.trim(), party }, sent);
    onBusy(false);
    if (!r.ok) {
      setFail(r);
      failToast(`Chưa ${STEP_TEXT[r.step]} được`, r.error);
      if (insufficientLine(r.error, lines) !== null) {
        // Có đơn hay phiếu khác vừa lấy hàng: đọc lại số trên các dòng rồi kéo tới dòng thiếu.
        void qc.invalidateQueries({ queryKey: [TOPICS.balance] });
        requestAnimationFrame(() => {
          root.current?.querySelector('[aria-invalid="true"]')?.scrollIntoView({ block: "center" });
        });
      }
      return;
    }
    onDirty(false);
    void qc.invalidateQueries({ queryKey: [TOPICS.balance] });
    void qc.invalidateQueries({ queryKey: [TOPICS.product] });
    if (r.late) toast.warning("Phiếu đã vào tồn từ lần lưu trước, các sửa sau đó chưa được ghi");
    else toast.success(done);
    setFinished(r.doc);
  };

  const view = async (code: string) => {
    try {
      const found = await listStockMoves({ code, limit: 20 });
      onView(found.items.find((m) => m.code === code)?.key ?? "");
    } catch (error) {
      failToast("Chưa mở được phiếu", error);
    }
  };

  const locked = save.pending || save.headLocked;
  return (
    <>
      {fail !== null && (
        // Băng báo đứng yên trên đầu: phiếu dài, người bấm Lưu ở chân vẫn thấy.
        <div className="max-h-40 shrink-0 overflow-y-auto border-b bg-card px-4 py-2 md:px-6">
          <Alert variant="destructive">
            <AlertTitle>Chưa {STEP_TEXT[fail.step]} được</AlertTitle>
            <AlertDescription>
              <p>
                {short === null
                  ? errorMessage(fail.error)
                  : `${items[short.variantId]?.sku ?? "Một món"}: có thể bán còn ${formatUnits(short.available)}. Sửa dòng báo đỏ rồi bấm Lưu.`}
              </p>
              {save.documentCreated && (
                <p>
                  {fail.step === "post" && outcomeUnknown(fail.error)
                    ? "Chưa rõ phiếu đã vào tồn chưa. Bấm Lưu để kiểm lại và làm tiếp."
                    : "Phiếu còn dở, tồn chưa đổi. Bấm Lưu để làm tiếp, không lập phiếu thứ hai."}
                </p>
              )}
            </AlertDescription>
          </Alert>
        </div>
      )}
      <div ref={root} className="min-h-0 flex-1 overflow-y-auto p-4 md:px-6">
        <fieldset
          disabled={save.pending}
          className="mx-auto grid max-w-[90rem] min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]"
        >
          <div className="flex min-w-0 flex-col gap-4">
            <Section title="Phiếu" className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              <Field className="gap-1.5" data-invalid={warehouseError !== undefined}>
                <FieldLabel>
                  Kho hàng<span className="text-destructive">*</span>
                </FieldLabel>
                <Select
                  value={warehouseId}
                  disabled={locked}
                  onValueChange={(v) => {
                    touch();
                    setPicked(v);
                  }}
                >
                  <SelectTrigger
                    aria-label="Kho hàng"
                    aria-invalid={warehouseError !== undefined}
                    className="w-full data-[size=default]:h-9 max-md:data-[size=default]:h-11"
                  >
                    <SelectValue placeholder="Chọn kho" />
                  </SelectTrigger>
                  <SelectContent>
                    {warehouses.map((w) => (
                      <SelectItem key={w.id} value={w.id}>
                        {w.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {warehouseError !== undefined && <FieldError>{warehouseError}</FieldError>}
              </Field>
              <Field className="gap-1.5">
                <FieldLabel>
                  {partyLabel}
                  <span className="text-destructive">*</span>
                </FieldLabel>
                <Select
                  value={party}
                  disabled={locked}
                  onValueChange={(v) => {
                    touch();
                    setParty(PARTIES.find((p) => p.id === v)?.id ?? "other");
                  }}
                >
                  <SelectTrigger
                    aria-label={partyLabel}
                    className="w-full data-[size=default]:h-9 max-md:data-[size=default]:h-11"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PARTIES.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              {["Nhà cung cấp", "Nhãn"].map((t) => (
                <Field key={t} className="gap-1.5">
                  <FieldLabel>
                    {t} <Lock aria-label="Đang khóa" className="size-3.5" />
                  </FieldLabel>
                  <Input aria-label={t} className="h-9 max-md:h-11" disabled placeholder="Sẽ làm sau" />
                </Field>
              ))}
              {save.headLocked && (
                <p className="col-span-full text-xs text-foreground-mid">
                  Phiếu đang lưu dở nên không đổi được kho, loại, ghi chú. Muốn đổi thì đóng rồi lập phiếu mới.
                </p>
              )}
            </Section>
            <Section
              title="Sản phẩm"
              className="flex flex-col gap-3"
              aside={
                <LockedMenu
                  items={[
                    "Thêm từ file Excel",
                    "Chiết khấu dòng",
                    "Thanh toán",
                    "Lô",
                    "Đơn giá sau chiết khấu",
                    "Đơn vị tính",
                    "VAT",
                    "Khối lượng",
                    "Ghi chú từng dòng",
                    ...(direction === "out" ? ["SL lỗi", "Tìm IMEI"] : []),
                  ]}
                />
              }
            >
              <VariantFinder
                warehouseId={warehouseId}
                verb={verb}
                disabled={save.pending}
                invalid={linesError !== undefined}
                autoFocus={!phone}
                onVariant={addOne}
                onProduct={(p) => {
                  remember(p, p.variants);
                  setGrid(p);
                }}
                onBusy={setScanning}
              />
              {direction === "in" && (
                <label className="flex items-center gap-2 text-foreground-mid">
                  <Switch disabled />
                  Cập nhật giá nhập sản phẩm theo giá nhập lần này
                  <Lock aria-label="Đang khóa" className="size-3.5 shrink-0" />
                </label>
              )}
              {linesError !== undefined && <FieldError>{linesError}</FieldError>}
              {lines.length > 0 && (
                <DocLines
                  lines={lines}
                  items={items}
                  stock={stock}
                  errors={errors}
                  showPrice={showPrice}
                  showAvailable={direction === "out"}
                  disabled={save.pending}
                  onChange={change}
                  onRemove={(variantId) => {
                    touch();
                    setLines((old) => old.filter((l) => l.variantId !== variantId));
                  }}
                />
              )}
            </Section>
          </div>
          <Section title="Tổng" outer="lg:sticky lg:top-0" className="flex flex-col gap-3">
            <div className="flex justify-between gap-3">
              <span>Tổng số lượng</span>
              <span className="font-semibold tabular-nums">{formatCount(sum.units)}</span>
            </div>
            {showPrice && (
              <div className="flex items-baseline justify-between gap-3">
                <span>Tổng tiền hàng</span>
                <Money value={sum.cost ?? 0} className={cn("text-base font-semibold")} />
              </div>
            )}
            <Field className="gap-1.5">
              <FieldLabel htmlFor="phieu-ghi-chu">Ghi chú</FieldLabel>
              <Textarea
                id="phieu-ghi-chu"
                placeholder={noteHint}
                maxLength={NOTE_MAX}
                disabled={locked}
                value={note}
                onChange={(e) => {
                  touch();
                  setNote(e.target.value);
                }}
              />
              {direction === "out" && (
                <div role="group" aria-label="Lý do xuất" className="flex flex-wrap gap-2">
                  {REASONS.map((r) => (
                    <Button
                      key={r}
                      type="button"
                      variant="outline"
                      size="sm"
                      className="max-md:h-11"
                      disabled={locked}
                      onClick={() => {
                        touch();
                        setNote((old) => addReason(old, r, NOTE_MAX));
                      }}
                    >
                      {r}
                    </Button>
                  ))}
                </div>
              )}
            </Field>
            <LockedItems
              items={["Chiết khấu", "Số hóa đơn VAT", "Ngày xuất hóa đơn", "VAT", "Tiền mặt", "Chuyển khoản"]}
            />
          </Section>
        </fieldset>
      </div>
      <footer className="flex shrink-0 items-center justify-end gap-2 border-t bg-card px-4 py-3 md:px-6">
        <Button variant="outline" className="h-10 px-4 max-md:h-11" disabled={save.pending} onClick={onCancel}>
          Hủy
        </Button>
        <Button variant="outline" className="h-10 px-4 max-md:h-11" disabled>
          <Printer /> Lưu và in <Lock aria-label="Đang khóa" />
        </Button>
        <Button
          className="h-10 min-w-28 px-4 max-md:h-11 max-md:flex-1"
          disabled={save.pending || scanning}
          onClick={() => void submit()}
        >
          {save.pending || scanning ? <Spinner /> : <Save />} Lưu
        </Button>
      </footer>
      {grid !== null && (
        <SizeGrid
          product={grid}
          lines={lines}
          showStock={warehouseId !== ""}
          sellable={direction === "out"}
          onClose={() => {
            setGrid(null);
          }}
          onDone={(entries) => {
            const next = setQuantities(lines, showPrice ? entries : entries.map((e) => ({ ...e, cost: "" })));
            if (JSON.stringify(next) !== JSON.stringify(lines)) touch();
            setLines(next);
            setGrid(null);
          }}
        />
      )}
      {finished !== null && (
        <Popup icon={Check} title={done} text={`Phiếu ${finished.code}`} onClose={onClose}>
          <div className="flex flex-col gap-2 p-5">
            <Button className="h-11" onClick={() => void view(finished.code)}>
              <ArrowRight /> Xem chi tiết phiếu
            </Button>
            <Button
              variant="outline"
              className="h-11"
              onClick={() => {
                onNew({ warehouseId, party });
              }}
            >
              <Plus /> Tiếp tục thêm
            </Button>
          </div>
          <PopupFooter cancel="Đóng" onCancel={onClose} />
        </Popup>
      )}
    </>
  );
}
