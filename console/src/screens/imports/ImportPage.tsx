// Màn Nhập sản phẩm từ Excel /nhap-excel (Task 723 làm lại bằng khung + shadcn; mẫu bước 1 không có màn này, điều phối
// chốt V1 #17: dựng từ khung, giữ đủ trạng thái A–F của Task 52).
//
// A: tải tệp mẫu (getCatalogImportTemplate), chọn hay thả tệp .xlsx. B: tải lên (createUpload purpose catalog_import →
// PUT thẳng lên kho có thanh phần trăm → completeUpload → createCatalogImport), rồi máy chủ kiểm nền. C: có lỗi → bảng
// lỗi theo dòng, không có nút áp dụng. D: hợp lệ → số tạo, cập nhật, giữ nguyên; "Áp dụng…" hỏi lại rồi
// applyCatalogImport (version của bản đang xem). E: đang áp, đã áp. F: tệp đã nhập (duplicate), tệp không đọc được,
// áp thất bại vì dữ liệu vừa đổi.
//
// Mã bản nhập và tên tệp nằm trên URL (?id=&tep=): rời trang rồi quay lại vẫn thấy kết quả. Bản nhập đang kiểm hay
// đang áp được hỏi lại mỗi 2 s (không có báo hiệu realtime cho bản nhập). Mọi đường ghi qua useWriteAction.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type DragEvent, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { Check, Download, FileSpreadsheet, Upload } from "lucide-react";
import {
  applyCatalogImport,
  completeUpload,
  createCatalogImport,
  createUpload,
  getCatalogImport,
  getCatalogImportTemplate,
  type CatalogImport,
  type CatalogImportError,
  type CreateCatalogImportRequest,
  type CreateUploadRequest,
} from "../../api";
import { ApiError, errorMessage, unwrap } from "../../app/errors";
import { useAbortOnUnmount, useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { xhrPut } from "../products/useUpload";
import { usePerms } from "../don/orderData";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "cn";
import { ConfirmDialog, OneLine, PageHeader, StatusBadge, type Hue } from "../../shared/khung";
import {
  IMPORT_PURPOSE,
  POLL_MS,
  XLSX_TYPE,
  checkLocalFile,
  columnText,
  fileErrors,
  fileNameFrom,
  fmtInt,
  fmtSize,
  fmtTime,
  percent,
  rowText,
  stepOf,
  variantTotal,
  type View,
} from "./importRules";

/** Khóa truy vấn của bản nhập (không có chủ đề realtime). */
const IMPORT_KEY = "catalog.import";
const STEPS = ["Tải tệp mẫu", "Chọn tệp", "Kiểm", "Áp dụng"] as const;
const ACCEPT = `.xlsx,${XLSX_TYPE}`;

export const TEXT_NOT_READABLE = "Không đọc được tệp.";
export const TEXT_NOT_READABLE_HINT =
  "Tệp không phải Excel (.xlsx), hoặc quá 5 MB, hoặc quá 20.000 dòng. Lưu lại bằng Excel dạng .xlsx từ tệp mẫu.";
export const TEXT_NO_UPLOAD_RIGHT =
  "Tài khoản của bạn chưa có quyền tải tệp lên nên chưa chọn tệp được. Nhờ Chủ shop cấp quyền.";
export const TEXT_UPLOAD_INCOMPLETE = "Tải lên chưa trọn. Chọn lại tệp để tải lên lần nữa.";

/** Lỗi trước khi có bản nhập: tệp không nhận (file) hay lỗi API, mạng (text). */
type Problem = { kind: "file" } | { kind: "text"; text: string };

interface Uploading {
  name: string;
  size: number;
  loaded: number;
}

const headers = (key: string) => ({ "Idempotency-Key": key });
const running = (imp: CatalogImport | undefined) => imp?.status === "validating" || imp?.status === "applying";

function problemOf(err: unknown): Problem {
  if (err instanceof ApiError && (err.code === "file_too_large" || err.code === "file_type_not_allowed"))
    return { kind: "file" };
  return { kind: "text", text: errorMessage(err) };
}

function useImport(id: string | null) {
  return useQuery({
    queryKey: queryKey(IMPORT_KEY, id),
    enabled: id !== null,
    queryFn: () => unwrap(getCatalogImport({ path: { id: id ?? "" } })),
    staleTime: POLL_MS,
    refetchInterval: (q) => (running(q.state.data) ? POLL_MS : false),
  });
}

export function ImportPage() {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const id = params.get("id");
  const fileName = params.get("tep") ?? "";
  const imp = useImport(id);
  const data = imp.data;
  const original = useImport(data?.status === "duplicate" ? (data.duplicateOf ?? null) : null);
  // Tải lên (createUpload, completeUpload) đòi files.upload, tách khỏi catalog.import của màn: thiếu thì báo trước.
  const perms = usePerms();
  const canUpload = perms.can("files.upload");

  const [downloaded, setDownloaded] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState<Uploading | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const abort = useAbortOnUnmount();

  const create = useWriteAction((key, body: CreateUploadRequest) =>
    unwrap(createUpload({ body, headers: headers(key) })),
  );
  const complete = useWriteAction((key, b: { id: string }) =>
    unwrap(completeUpload({ path: { id: b.id }, headers: headers(key) })),
  );
  const start = useWriteAction((key, body: CreateCatalogImportRequest) =>
    unwrap(createCatalogImport({ body, headers: headers(key) })),
  );
  const apply = useWriteAction((key, b: { id: string; version: number }) =>
    unwrap(applyCatalogImport({ path: { id: b.id }, body: { version: b.version }, headers: headers(key) })),
  );

  const download = async () => {
    setDownloading(true);
    setDownloadError(null);
    try {
      const p = getCatalogImportTemplate();
      const blob = await unwrap(p);
      const { response } = await p;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileNameFrom(response?.headers.get("content-disposition") ?? null);
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => {
        URL.revokeObjectURL(url);
      }, 0);
      setDownloaded(true);
    } catch (e) {
      setDownloadError(errorMessage(e));
    } finally {
      setDownloading(false);
    }
  };

  const send = async (file: File) => {
    const signal = abort.current.signal;
    const c = await create.run({
      purpose: IMPORT_PURPOSE,
      fileName: file.name,
      contentType: XLSX_TYPE,
      sizeBytes: file.size,
    });
    if (!c.ok) return problemOf(c.error);
    try {
      await xhrPut(c.data.putUrl, c.data.headers, file, signal, (loaded) => {
        setUploading((u) => (u === null ? u : { ...u, loaded }));
      });
    } catch {
      return { kind: "text", text: TEXT_UPLOAD_INCOMPLETE } satisfies Problem;
    }
    const d = await complete.run({ id: c.data.fileId });
    if (!d.ok) return problemOf(d.error);
    const s = await start.run({ fileId: c.data.fileId });
    if (!s.ok) return problemOf(s.error);
    if (signal.aborted) return null;
    qc.setQueryData(queryKey(IMPORT_KEY, s.data.id), s.data);
    setParams({ id: s.data.id, tep: file.name });
    return null;
  };

  const pick = async (file: File | undefined) => {
    if (file === undefined || uploading !== null) return;
    setConfirm(false);
    apply.reset();
    setParams({}, { replace: true });
    if (checkLocalFile(file) !== null) {
      setProblem({ kind: "file" });
      return;
    }
    setProblem(null);
    setUploading({ name: file.name, size: file.size, loaded: 0 });
    try {
      setProblem(await send(file));
    } catch (e) {
      setProblem(problemOf(e));
    } finally {
      setUploading(null);
    }
  };

  const choose = () => {
    input.current?.click();
  };

  const doApply = async () => {
    if (data === undefined) return;
    const r = await apply.run({ id: data.id, version: data.version });
    setConfirm(false);
    if (r.ok) qc.setQueryData(queryKey(IMPORT_KEY, data.id), r.data);
    else void imp.refetch();
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (canUpload) void pick(e.dataTransfer.files[0]);
  };

  const view: View =
    uploading !== null
      ? { kind: "uploading" }
      : problem === null && id !== null && data !== undefined
        ? { kind: "import", status: data.status }
        : { kind: "idle", downloaded };

  // Lỗi đọc chỉ chặn màn khi chưa có bản nhập nào để hiện; lượt hỏi lại lỗi giữa chừng thì giữ bản đang có.
  const openFailed = id !== null && imp.isError && data === undefined;
  const showStart = uploading === null && (problem !== null || id === null || openFailed);
  const name = fileName === "" ? "Tệp" : fileName;
  const step = stepOf(view);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-4 md:p-6">
      <PageHeader
        title="Nhập sản phẩm từ Excel"
        aside="Khớp theo SKU: có rồi thì cập nhật, chưa có thì tạo. Có một lỗi là không ghi gì."
        actions={
          <Button variant="outline" asChild>
            <Link to="/san-pham">Về danh sách sản phẩm</Link>
          </Button>
        }
      />
      <ol aria-label="Các bước nhập" className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
        {STEPS.map((s, i) => {
          const n = i + 1;
          const done = n < step;
          const now = n === step;
          return (
            <li
              key={s}
              aria-current={now ? "step" : undefined}
              className={cn("flex items-center gap-2", now ? "font-semibold" : "text-muted-foreground")}
            >
              <span
                className={cn(
                  "grid size-6 place-items-center rounded-full border text-xs",
                  done && "border-primary bg-primary text-primary-foreground",
                  now && "border-primary text-primary",
                )}
              >
                {done ? <Check className="size-3.5" /> : n}
              </span>
              {s}
            </li>
          );
        })}
      </ol>
      <Input
        ref={input}
        type="file"
        accept={ACCEPT}
        aria-label="Chọn tệp Excel"
        className="hidden"
        onChange={(e) => {
          const f = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          void pick(f);
        }}
      />

      {problem !== null && (
        <Alert variant="destructive">
          <AlertTitle>Chưa nhập được.</AlertTitle>
          <AlertDescription>{problem.kind === "file" ? TEXT_NOT_READABLE_HINT : problem.text}</AlertDescription>
        </Alert>
      )}
      {problem === null && openFailed && (
        <Alert variant="destructive">
          <AlertTitle>Không mở được bản nhập.</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-2">
            {errorMessage(imp.error)}
            <Button size="sm" variant="outline" onClick={() => void imp.refetch()}>
              Thử lại
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {uploading !== null && (
        <Card className="shadow-none">
          <CardContent className="flex flex-col gap-3">
            <FileRow
              name={uploading.name}
              hue="blue"
              chip="Đang tải lên"
              meta={`${fmtSize(uploading.size)} · ${String(percent(uploading.loaded, uploading.size))}%`}
            />
            <Progress value={percent(uploading.loaded, uploading.size)} aria-label={`Đang tải ${uploading.name}`} />
          </CardContent>
        </Card>
      )}

      {showStart && (
        <div className="grid gap-4 md:grid-cols-2">
          <Card className="shadow-none">
            <CardHeader>
              <CardTitle className="text-base">1. Tải tệp mẫu</CardTitle>
              <CardDescription>
                Có sẵn danh sách danh mục, trạng thái và một cột cho mỗi thuộc tính. Trang "Hướng dẫn" ghi cách điền.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col items-start gap-2">
              <Button
                variant={downloaded ? "outline" : "default"}
                className="h-ctl"
                disabled={downloading}
                onClick={() => void download()}
              >
                {downloading ? <Spinner /> : <Download />}
                {downloading ? "Đang tải tệp mẫu…" : "Tải tệp mẫu (.xlsx)"}
              </Button>
              {downloadError !== null && (
                <p className="text-sm text-destructive" role="alert">
                  {downloadError}
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                Không nhận tệp xuất từ Nhanh: chép dữ liệu sang tệp mẫu của CRM.
              </p>
            </CardContent>
          </Card>
          <Card className="shadow-none">
            <CardHeader>
              <CardTitle className="text-base">2. Chọn tệp đã điền</CardTitle>
              <CardDescription>Tối đa 20.000 dòng. Ô có công thức sẽ bị từ chối.</CardDescription>
            </CardHeader>
            <CardContent>
              {canUpload ? (
                <div
                  data-testid="excel-drop"
                  className={cn(
                    "flex flex-col items-center gap-2 rounded-lg border border-dashed p-6 text-center text-sm",
                    over && "border-primary bg-primary-soft",
                  )}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setOver(true);
                  }}
                  onDragLeave={() => {
                    setOver(false);
                  }}
                  onDrop={onDrop}
                >
                  <FileSpreadsheet className="size-6 text-muted-foreground" />
                  <span>
                    <b>Kéo tệp .xlsx vào đây</b> hoặc
                  </span>
                  <Button variant="outline" className="h-ctl" onClick={choose}>
                    <Upload />
                    Chọn tệp .xlsx đã điền
                  </Button>
                  <span className="text-xs text-muted-foreground">Tối đa 5 MB</span>
                </div>
              ) : (
                <Alert variant="destructive">
                  <AlertTitle>Không có quyền tải tệp.</AlertTitle>
                  <AlertDescription>{TEXT_NO_UPLOAD_RIGHT}</AlertDescription>
                </Alert>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {view.kind === "import" && data !== undefined && (
        <ImportView
          imp={data}
          name={name}
          originalAt={original.data?.createdAt}
          onChoose={canUpload ? choose : null}
          onApply={() => {
            apply.reset();
            setConfirm(true);
          }}
          applyMessage={apply.message}
        />
      )}

      {data !== undefined && (
        <ConfirmDialog
          open={confirm && data.status === "ready"}
          onOpenChange={setConfirm}
          title="Áp dụng tệp nhập?"
          text={`Tạo ${fmtInt(data.summary.create)} biến thể, cập nhật ${fmtInt(data.summary.update)} biến thể của ${fmtInt(data.summary.models)} mẫu. Giá đổi của mẫu đang bán hiện trên web ngay sau đó.`}
          confirmLabel="Áp dụng"
          cancelLabel="Quay lại"
          busy={apply.pending}
          onConfirm={() => void doApply()}
        />
      )}
    </div>
  );
}

/** Dòng tên tệp + nhãn kết quả + nút bên phải: khuôn chung của mọi kết quả kiểm. */
function FileRow({
  name,
  hue,
  chip,
  meta,
  children,
}: {
  name: string;
  hue: Hue;
  chip: string;
  meta?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <FileSpreadsheet className="size-5 shrink-0 text-muted-foreground" />
      <OneLine text={name} className="max-w-full min-w-0 font-semibold md:max-w-96" />
      <StatusBadge hue={hue}>{chip}</StatusBadge>
      {meta !== undefined && <span className="font-mono text-sm text-muted-foreground tabular-nums">{meta}</span>}
      {children !== undefined && <span className="ml-auto flex flex-wrap gap-2">{children}</span>}
    </div>
  );
}

/** Nút "chọn tệp" của một kết quả; thiếu quyền tải tệp thì khóa và nói lý do ngay cạnh nút. */
function ChooseButton({ onChoose, label }: { onChoose: (() => void) | null; label: string }) {
  return (
    <span className="flex items-center gap-2">
      {onChoose === null && <span className="text-xs text-muted-foreground">Chưa có quyền tải tệp</span>}
      <Button className="h-ctl" disabled={onChoose === null} onClick={onChoose ?? undefined}>
        {label}
      </Button>
    </span>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <Card className="gap-1 py-3 shadow-none">
      <CardContent className="flex flex-col gap-0.5 px-4">
        <span className="text-xs text-muted-foreground">{label}</span>
        <span className="font-mono text-xl font-semibold tabular-nums">{fmtInt(value)}</span>
      </CardContent>
    </Card>
  );
}

/** Bảng lỗi theo dòng: Dòng, Cột, Lỗi; câu lỗi do máy chủ viết sẵn tiếng Việt, hiện nguyên văn. */
function ImportErrors({ errors }: { errors: readonly CatalogImportError[] }) {
  return (
    <div className="overflow-hidden rounded-lg border">
      <Table aria-label="Lỗi theo dòng">
        <TableHeader className="bg-muted/50">
          <TableRow>
            <TableHead className="w-20">Dòng</TableHead>
            <TableHead className="w-40">Cột</TableHead>
            <TableHead>Lỗi</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {errors.map((e, i) => (
            // Cùng dòng, cùng cột có thể lặp: khóa kèm số thứ tự.
            <TableRow key={`${String(e.row)}-${e.column}-${String(i)}`} className="align-top">
              <TableCell className="font-mono font-semibold tabular-nums">{rowText(e.row)}</TableCell>
              <TableCell className="whitespace-normal wrap-anywhere">{columnText(e.column)}</TableCell>
              <TableCell className="whitespace-normal wrap-anywhere">{e.message}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

interface ImportViewProps {
  imp: CatalogImport;
  name: string;
  /** Giờ tạo bản nhập đã áp cùng tệp (duplicate); chưa đọc được thì undefined. */
  originalAt: string | undefined;
  /** Chọn tệp khác; null khi thiếu quyền tải tệp. */
  onChoose: (() => void) | null;
  onApply: () => void;
  applyMessage: string | null;
}

function ImportView({ imp, name, originalAt, onChoose, onApply, applyMessage }: ImportViewProps) {
  const s = imp.summary;
  const errCount = s.errors ?? imp.errors.length;
  switch (imp.status) {
    case "validating":
      return (
        <Card className="shadow-none">
          <CardContent className="flex flex-col gap-3">
            <FileRow name={name} hue="blue" chip="Đang kiểm" />
            <p className="text-sm text-muted-foreground">
              Đang đọc và kiểm từng dòng, thường dưới một phút. Có thể rời trang; kết quả giữ ở đây.
            </p>
            <Spinner />
          </CardContent>
        </Card>
      );
    case "invalid":
      if (fileErrors(imp))
        return (
          <div className="flex flex-col gap-3">
            <FileRow name={name} hue="red" chip="Không đọc được">
              <ChooseButton onChoose={onChoose} label="Chọn tệp khác" />
            </FileRow>
            <Alert variant="destructive">
              <AlertTitle>{TEXT_NOT_READABLE}</AlertTitle>
              <AlertDescription>{imp.errors.map((e) => e.message).join(" ")}</AlertDescription>
            </Alert>
          </div>
        );
      return (
        <div className="flex flex-col gap-3">
          <FileRow name={name} hue="red" chip={`${fmtInt(errCount)} lỗi`}>
            <ChooseButton onChoose={onChoose} label="Chọn tệp đã sửa" />
          </FileRow>
          <Alert variant="destructive">
            <AlertTitle>Chưa ghi gì: tệp có {fmtInt(errCount)} lỗi.</AlertTitle>
            <AlertDescription>
              Sửa các dòng dưới trong tệp rồi tải lên lại. Số dòng là số dòng trong Excel (dòng 1 là tiêu đề).
            </AlertDescription>
          </Alert>
          <ImportErrors errors={imp.errors} />
          <p className="text-sm text-muted-foreground">
            {imp.errors.length < (s.errors ?? 0)
              ? `Đang hiện ${fmtInt(imp.errors.length)} lỗi đầu trong ${fmtInt(s.errors ?? 0)} lỗi.`
              : `Đang hiện ${fmtInt(imp.errors.length)} lỗi.`}
          </p>
        </div>
      );
    case "ready":
      return (
        <div className="flex flex-col gap-3">
          <FileRow name={name} hue="green" chip="Hợp lệ">
            {onChoose !== null && (
              <Button variant="outline" className="h-ctl" onClick={onChoose}>
                Chọn tệp khác
              </Button>
            )}
            <Button className="h-ctl" onClick={onApply}>
              Áp dụng…
            </Button>
          </FileRow>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4" role="group" aria-label="Kết quả kiểm">
            <Stat label="Mẫu" value={s.models} />
            <Stat label="Biến thể tạo mới" value={s.create} />
            <Stat label="Biến thể cập nhật" value={s.update} />
            <Stat label="Giữ nguyên" value={s.unchanged} />
          </div>
          <p className="text-sm text-muted-foreground">
            Áp dụng ghi tất cả trong một lần: hoặc đủ {fmtInt(variantTotal(s))} biến thể, hoặc không gì cả.
          </p>
          {applyMessage !== null && (
            <Alert variant="destructive">
              <AlertDescription>{applyMessage}</AlertDescription>
            </Alert>
          )}
        </div>
      );
    case "applying":
      return (
        <Card className="shadow-none">
          <CardContent className="flex flex-col gap-3">
            <FileRow name="Đang áp dụng…" hue="blue" chip="Đang ghi" />
            <Spinner />
            <p className="text-sm text-muted-foreground">Thường dưới 20 giây cho 1.000 biến thể.</p>
          </CardContent>
        </Card>
      );
    case "applied":
      return (
        <div className="flex flex-col items-start gap-3">
          <Alert>
            <Check />
            <AlertTitle>Đã nhập xong.</AlertTitle>
            <AlertDescription>
              {fmtInt(s.models)} mẫu: tạo {fmtInt(s.create)} biến thể, cập nhật {fmtInt(s.update)}.
            </AlertDescription>
          </Alert>
          <Button className="h-ctl" asChild>
            <Link to="/san-pham">Xem danh sách sản phẩm</Link>
          </Button>
        </div>
      );
    case "duplicate":
      return (
        <div className="flex flex-col gap-3">
          <FileRow name={name} hue="gray" chip="Đã nhập trước đây">
            <ChooseButton onChoose={onChoose} label="Chọn tệp khác" />
          </FileRow>
          <Alert>
            <AlertTitle>
              {originalAt === undefined
                ? "Tệp này đã nhập trước đây."
                : `Tệp này đã nhập lúc ${fmtTime(new Date(originalAt))}.`}
            </AlertTitle>
            <AlertDescription>
              Nội dung giống hệt lần đó nên không có gì thay đổi. Muốn sửa thì sửa tệp rồi tải lên lại.
            </AlertDescription>
          </Alert>
        </div>
      );
    case "failed": {
      const [only] = imp.errors;
      return (
        <div className="flex flex-col gap-3">
          <FileRow name={name} hue="red" chip="Không ghi được">
            <ChooseButton onChoose={onChoose} label="Chọn tệp đã sửa" />
          </FileRow>
          <Alert variant="destructive">
            <AlertTitle>Không ghi được, không có gì thay đổi.</AlertTitle>
            <AlertDescription>
              {imp.errors.length === 1 && only !== undefined
                ? `${only.row === 0 ? "" : `Dòng ${rowText(only.row)}: `}${only.message.replace(/[.\s]+$/, "")}. Sửa tệp rồi tải lên lại.`
                : "Sửa các dòng dưới trong tệp rồi tải lên lại."}
            </AlertDescription>
          </Alert>
          {imp.errors.length > 1 && <ImportErrors errors={imp.errors} />}
        </div>
      );
    }
  }
}
