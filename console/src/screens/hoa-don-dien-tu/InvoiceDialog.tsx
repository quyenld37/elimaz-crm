// Popup xem một hóa đơn (plan việc 8): người bán, người mua, bảng hàng, số hóa đơn, dòng thời gian; nút theo trạng thái
// và theo quyền. Đang phát hành thì popup tự đọc lại tới khi hãng trả kết quả.
import { useQuery } from "@tanstack/react-query";
import { FileDown, FileText, RefreshCw, RotateCw, Send, Trash2 } from "lucide-react";
import type { Invoice } from "../../api";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  CodeLink,
  ListPending,
  Money,
  Popup,
  PopupBody,
  PopupFooter,
  SmallFact,
  StatusBadge,
  displayPhone,
  formatDateTime,
  usePerms,
} from "../../shared/khung";
import {
  INVOICE_PERM,
  STATUS_HUE,
  STATUS_TEXT,
  actsOf,
  entityQuery,
  eventText,
  invoiceQuery,
  pollMs,
  type InvoiceAct,
} from "../../shared/invoice";

const ACT = {
  issue: { text: "Phát hành", icon: Send },
  rebuild: { text: "Tạo lại hóa đơn", icon: RotateCw },
  refresh: { text: "Cập nhật thông tin", icon: RefreshCw },
  remove: { text: "Xóa hóa đơn", icon: Trash2 },
} as const;

export function InvoiceDialog({
  id,
  busy,
  downloading,
  watch,
  onAct,
  onDownload,
  onRelated,
  onClose,
}: {
  id: string;
  /** Một lệnh ghi đang chạy: khóa mọi nút. */
  busy: boolean;
  downloading: boolean;
  /** Mốc tự đọc lại của danh sách (pollMs), popup dùng chung. */
  watch: { fastUntil: number; watchUntil: number };
  onAct: (what: InvoiceAct, i: Invoice) => void;
  onDownload: (i: Invoice) => void;
  /** Xem hóa đơn gốc và các hóa đơn điều chỉnh của cùng một đơn. */
  onRelated: (orderCode: string) => void;
  onClose: () => void;
}) {
  const { can } = usePerms();
  const one = useQuery({
    ...invoiceQuery(id),
    refetchInterval: (q) => pollMs({ issuing: q.state.data?.status === "issuing", now: Date.now(), ...watch }),
  });
  // Người bán, ký hiệu nằm ở pháp nhân: chỉ người có quyền Cài đặt đọc được.
  const entity = useQuery({ ...entityQuery, enabled: can(INVOICE_PERM.settings) }).data;
  const i = one.data;
  if (i === undefined) {
    return (
      <Popup icon={FileText} title="Hóa đơn" text="Đang tải hóa đơn" size="lg" onClose={onClose}>
        <PopupBody>
          <ListPending list={one} what="hóa đơn" />
        </PopupBody>
        <PopupFooter cancel="Đóng" onCancel={onClose} />
      </Popup>
    );
  }
  const acts = actsOf(i.status, can);
  return (
    <Popup
      icon={FileText}
      title={i.kind === "adjust" ? `Hóa đơn điều chỉnh ${i.ref}` : `Hóa đơn ${i.ref}`}
      text={
        <span className="flex flex-wrap items-center gap-2">
          <StatusBadge hue={STATUS_HUE[i.status]}>{STATUS_TEXT[i.status]}</StatusBadge>
          Đơn {i.orderCode} · tạo {formatDateTime(i.createdAt)}
        </span>
      }
      size="lg"
      busy={busy}
      onClose={onClose}
    >
      <PopupBody>
        {i.error !== undefined && (
          <p role="alert" className="rounded-lg bg-st-red-bg px-3 py-2 text-st-red-fg">
            {i.error}
          </p>
        )}
        {i.origin !== undefined && (
          <p className="flex flex-wrap items-center gap-x-1.5 rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">
            Điều chỉnh giảm cho hóa đơn
            {i.origin.number === "" ? (
              " gốc chưa có số"
            ) : (
              <>
                {" số "}
                <span className="font-semibold tabular-nums">{i.origin.number}</span>
              </>
            )}
            , mã tham chiếu
            <CodeLink
              code={i.origin.ref}
              onOpen={() => {
                onRelated(i.orderCode);
              }}
            />
          </p>
        )}
        <dl className="grid gap-4 sm:grid-cols-2">
          <SmallFact label="Người bán">
            <span className="font-semibold">{entity?.name ?? "–"}</span>
            <span className="block text-foreground-mid">Mã số thuế: {entity?.taxCode ?? "–"}</span>
            <span className="block text-foreground-mid">{entity?.address}</span>
          </SmallFact>
          <SmallFact label="Người mua">
            <span className="font-semibold break-words">{i.buyer.name === "" ? "–" : i.buyer.name}</span>
            {i.buyer.taxCode !== "" && <span className="block text-foreground-mid">Mã số thuế: {i.buyer.taxCode}</span>}
            {i.buyer.phone !== "" && <span className="block text-foreground-mid">{displayPhone(i.buyer.phone)}</span>}
            {i.buyer.address !== "" && <span className="block text-foreground-mid">{i.buyer.address}</span>}
          </SmallFact>
          <SmallFact label="Ký hiệu · Số hóa đơn">
            {entity?.series ?? "–"} · {i.number ?? "chưa có"}
          </SmallFact>
          <SmallFact label="Mã cơ quan thuế">
            <span className="break-all">{i.taxAuthCode ?? "chưa có"}</span>
          </SmallFact>
          <SmallFact label="Hình thức thanh toán">{i.pay}</SmallFact>
          <SmallFact label="Ngày phát hành">
            {i.issuedAt === undefined ? "chưa phát hành" : formatDateTime(i.issuedAt)}
          </SmallFact>
        </dl>
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader className="bg-muted">
              <TableRow>
                <TableHead className="text-small font-semibold text-foreground-mid">Tên hàng hóa</TableHead>
                <TableHead className="text-small font-semibold text-foreground-mid">ĐVT</TableHead>
                <TableHead className="text-right text-small font-semibold text-foreground-mid">SL</TableHead>
                <TableHead className="text-right text-small font-semibold text-foreground-mid">Đơn giá</TableHead>
                <TableHead className="text-right text-small font-semibold text-foreground-mid">Thành tiền</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {i.lines.map((l) => (
                <TableRow key={l.lineNo}>
                  <TableCell className="min-w-40 whitespace-normal">{l.name}</TableCell>
                  <TableCell>{l.unit === "" ? "–" : l.unit}</TableCell>
                  <TableCell className="text-right tabular-nums">{l.qty}</TableCell>
                  <TableCell className="text-right">
                    <Money value={l.unitPrice} />
                  </TableCell>
                  <TableCell className="text-right">
                    <Money value={l.amount} />
                  </TableCell>
                </TableRow>
              ))}
              <TableRow className="bg-muted hover:bg-muted">
                <TableCell colSpan={4} className="text-right font-semibold">
                  Tổng tiền thanh toán
                </TableCell>
                <TableCell className="text-right">
                  <Money value={i.total} className="text-base font-semibold" />
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>
        <div>
          <p className="text-small font-semibold text-foreground-mid">Lịch sử</p>
          <ol className="mt-1 flex flex-col gap-1">
            {(i.events ?? []).map((e, n) => (
              <li key={`${e.at}${e.kind}${String(n)}`} className="flex gap-3">
                <span className="w-28 shrink-0 text-xs leading-5 text-foreground-mid tabular-nums">
                  {formatDateTime(e.at)}
                </span>
                {eventText(e)}
              </li>
            ))}
          </ol>
        </div>
        <div className="flex flex-wrap gap-2">
          {acts.map((a) => {
            const Icon = ACT[a].icon;
            return (
              <Button
                key={a}
                variant={a === "issue" ? "default" : "outline"}
                className={a === "remove" ? "text-destructive max-md:h-11" : "max-md:h-11"}
                disabled={busy}
                onClick={() => {
                  onAct(a, i);
                }}
              >
                <Icon /> {ACT[a].text}
              </Button>
            );
          })}
          {i.status === "issued" && (
            <Button
              variant="outline"
              className="max-md:h-11"
              disabled={downloading}
              onClick={() => {
                onDownload(i);
              }}
            >
              {downloading ? <Spinner /> : <FileDown />} Tải hóa đơn
            </Button>
          )}
        </div>
      </PopupBody>
      <PopupFooter cancel="Đóng" onCancel={onClose} />
    </Popup>
  );
}
