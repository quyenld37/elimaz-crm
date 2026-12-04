// Màn Nhập sản phẩm từ Excel (kế hoạch M1 Task 52; mockup đã duyệt docs/mockups/m1/nhap-excel.html, trạng thái A–F).
//
// A: tải tệp mẫu (getCatalogImportTemplate), chọn hay thả tệp .xlsx. B: tải lên (createUpload purpose catalog_import →
// PUT thẳng lên kho có thanh phần trăm → completeUpload → createCatalogImport), rồi máy chủ kiểm nền. C: có lỗi → bảng
// lỗi theo dòng, không có nút áp dụng. D: hợp lệ → số tạo, cập nhật, giữ nguyên; "Áp dụng…" hỏi lại rồi
// applyCatalogImport (version của bản đang xem). E: đang áp, đã áp. F: tệp đã nhập (duplicate), tệp không đọc được,
// áp thất bại vì dữ liệu vừa đổi.
//
// Mã bản nhập và tên tệp nằm trên URL (?id=&tep=): rời trang rồi quay lại vẫn thấy kết quả. Bản nhập đang kiểm hay
// đang áp được hỏi lại mỗi 2 s (không có báo hiệu realtime cho bản nhập). Mọi đường ghi qua useWriteAction (khóa chống
// trùng sinh lúc bấm, gửi lại cùng khóa khi mạng chập, máy chủ bận).
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import {
  applyCatalogImport,
  completeUpload,
  createCatalogImport,
  createUpload,
  getCatalogImport,
  getCatalogImportTemplate,
  getMe,
  type CatalogImport,
  type CreateCatalogImportRequest,
  type CreateUploadRequest,
} from "../../api";
import { ApiError, errorMessage, unwrap } from "../../app/errors";
import { useAbortOnUnmount, useWriteAction } from "../../app/idempotency";
import { hasPermission } from "../../app/nav";
import { queryKey } from "../../app/queryClient";
import { xhrPut } from "../products/useUpload";
import { Button, Dialog, FileDrop, Notice, PageHeader, Stack, StatTile, StatTiles, StatusChip, Steps } from "../../ui";
import { ImportErrors } from "./ImportErrors";
import {
  IMPORT_PURPOSE,
  MAX_BYTES,
  POLL_MS,
  XLSX_TYPE,
  checkLocalFile,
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
import "./imports.css";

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
    // Dữ liệu vừa nhận từ createCatalogImport, applyCatalogImport còn tươi tới lượt hỏi kế tiếp.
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
  // Cùng khóa với khung (src/shell/App.tsx). Tải lên (createUpload, completeUpload) đòi files.upload, tách khỏi
  // catalog.import của màn: thiếu thì báo trước thay cho ô chọn tệp (máy chủ sẽ trả 403).
  const me = useQuery({ queryKey: queryKey("identity.me"), queryFn: () => unwrap(getMe()) });
  const canUpload = hasPermission(me.data?.grants ?? [], "files.upload");

  const [downloaded, setDownloaded] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState<Uploading | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [confirm, setConfirm] = useState(false);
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

  return (
    <div className="imp-page">
      <Stack gap="md">
        <PageHeader
          title="Nhập sản phẩm từ Excel"
          crumbs={[{ label: "Sản phẩm", to: "/san-pham" }, { label: "Nhập Excel" }]}
          meta="Khớp theo SKU: có rồi thì cập nhật, chưa có thì tạo. Có một lỗi là không ghi gì."
        />
        <div className="imp-steps">
          <Steps label="Các bước nhập" steps={STEPS} current={stepOf(view) - 1} />
        </div>
        <p className="imp-step-ph small" aria-hidden="true">
          {`Bước ${String(stepOf(view))}/${String(STEPS.length)} · ${STEPS[stepOf(view) - 1] ?? ""}`}
        </p>
      </Stack>
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        aria-label="Chọn tệp Excel"
        hidden
        onChange={(e) => {
          const f = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          void pick(f);
        }}
      />

      <div className="stack">
        {problem?.kind === "file" && (
          <Notice tone="err" title="Chưa nhập được.">
            {TEXT_NOT_READABLE_HINT}
          </Notice>
        )}
        {problem?.kind === "text" && (
          <Notice tone="err" title="Chưa nhập được.">
            {problem.text}
          </Notice>
        )}
        {problem === null && openFailed && (
          <Notice
            tone="err"
            title="Không mở được bản nhập."
            action={{
              label: "Thử lại",
              onClick: () => {
                void imp.refetch();
              },
            }}
          >
            {errorMessage(imp.error)}
          </Notice>
        )}

        {uploading !== null && (
          <div className="card imp-card">
            <FileRow
              name={uploading.name}
              chip={<StatusChip tone="current">Đang tải lên</StatusChip>}
              meta={`${fmtSize(uploading.size)} · ${String(percent(uploading.loaded, uploading.size))}%`}
            />
            <div
              className="bar"
              role="progressbar"
              aria-label={`Đang tải ${uploading.name}`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent(uploading.loaded, uploading.size)}
            >
              <i style={{ width: `${String(percent(uploading.loaded, uploading.size))}%` }} />
            </div>
          </div>
        )}

        {showStart && (
          <div className="imp-start">
            <div className="card imp-card">
              <h2>1. Tải tệp mẫu</h2>
              <p>
                Có sẵn danh sách danh mục, trạng thái và một cột cho mỗi thuộc tính. Trang "Hướng dẫn" ghi cách điền.
              </p>
              <div>
                <Button
                  variant={downloaded ? "secondary" : "primary"}
                  loading={downloading}
                  loadingLabel="Đang tải tệp mẫu…"
                  onClick={() => {
                    void download();
                  }}
                >
                  Tải tệp mẫu (.xlsx)
                </Button>
              </div>
              {downloadError !== null && (
                <p className="err-text" role="alert">
                  {downloadError}
                </p>
              )}
              <p className="hint">Không nhận tệp xuất từ Nhanh: chép dữ liệu sang tệp mẫu của CRM.</p>
            </div>
            <div className="card imp-card">
              <h2>2. Chọn tệp đã điền</h2>
              {!canUpload && (
                <Notice tone="err" title="Không có quyền tải tệp.">
                  {TEXT_NO_UPLOAD_RIGHT}
                </Notice>
              )}
              {canUpload && (
                <>
                  <FileDrop
                    label="Chọn tệp .xlsx đã điền"
                    accept={[XLSX_TYPE]}
                    extensions={[".xlsx"]}
                    maxBytes={MAX_BYTES}
                    noun="tệp"
                    onFiles={(files) => {
                      void pick(files[0]);
                    }}
                    onReject={() => {
                      setProblem({ kind: "file" });
                    }}
                  />
                  <p className="hint">Tối đa 20.000 dòng. Ô có công thức sẽ bị từ chối.</p>
                </>
              )}
            </div>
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
      </div>

      {confirm && data?.status === "ready" && (
        <Dialog
          open
          title="Áp dụng tệp nhập?"
          tone="info"
          busy={apply.pending}
          onClose={() => {
            setConfirm(false);
          }}
          footer={
            <>
              <Button
                disabled={apply.pending}
                onClick={() => {
                  setConfirm(false);
                }}
              >
                Quay lại
              </Button>
              <Button
                variant="primary"
                loading={apply.pending}
                loadingLabel="Đang áp dụng…"
                onClick={() => {
                  void doApply();
                }}
              >
                Áp dụng
              </Button>
            </>
          }
        >
          <p>
            Tạo <b>{fmtInt(data.summary.create)}</b> biến thể, cập nhật <b>{fmtInt(data.summary.update)}</b> biến thể
            của <b>{fmtInt(data.summary.models)}</b> mẫu.
          </p>
          <p>Giá đổi của mẫu đang bán hiện trên web ngay sau đó.</p>
        </Dialog>
      )}
    </div>
  );
}

interface ImportViewProps {
  imp: CatalogImport;
  name: string;
  /** Giờ tạo bản nhập đã áp cùng tệp (duplicate); chưa đọc được thì undefined. */
  originalAt: string | undefined;
  /** Chọn tệp khác; null khi thiếu quyền tải tệp (hiện câu báo thay nút). */
  onChoose: (() => void) | null;
  onApply: () => void;
  applyMessage: string | null;
}

/** Dòng tên tệp + chip kết quả + nút ở bên phải: khuôn chung của mọi kết quả kiểm (mockup mục 3). */
function FileRow({
  name,
  chip,
  meta,
  children,
}: {
  name: string;
  chip: ReactNode;
  meta?: string;
  children?: ReactNode;
}) {
  return (
    <div className="imp-file">
      <b className="imp-name" title={name}>
        {name}
      </b>
      {chip}
      {meta !== undefined && <span className="small muted num">{meta}</span>}
      {children !== undefined && <span className="imp-acts">{children}</span>}
    </div>
  );
}

/** Nút "chọn tệp" của một kết quả; thiếu quyền tải tệp thì nói lý do ngay cạnh nút (khóa). */
function ChooseButton({
  onChoose,
  label,
  primary,
}: {
  onChoose: (() => void) | null;
  label: string;
  primary: boolean;
}) {
  return (
    <Button
      variant={primary ? "primary" : "secondary"}
      disabledReason={onChoose === null ? "Chưa có quyền tải tệp" : undefined}
      onClick={onChoose ?? undefined}
    >
      {label}
    </Button>
  );
}

function ImportView({ imp, name, originalAt, onChoose, onApply, applyMessage }: ImportViewProps) {
  const s = imp.summary;
  switch (imp.status) {
    case "validating":
      return (
        <div className="card imp-card">
          <FileRow name={name} chip={<StatusChip tone="current">Đang kiểm</StatusChip>} />
          <p className="small muted">
            Đang đọc và kiểm từng dòng, thường dưới một phút. Có thể rời trang; kết quả giữ ở đây.
          </p>
          <div className="bar is-busy">
            <i />
          </div>
        </div>
      );
    case "invalid":
      if (fileErrors(imp))
        return (
          <div className="stack">
            <FileRow name={name} chip={<StatusChip tone="danger">Không đọc được</StatusChip>}>
              <ChooseButton onChoose={onChoose} label="Chọn tệp khác" primary />
            </FileRow>
            <Notice tone="err" title={TEXT_NOT_READABLE}>
              {imp.errors.map((e) => e.message).join(" ")}
            </Notice>
          </div>
        );
      return (
        <div className="stack">
          <FileRow
            name={name}
            chip={<StatusChip tone="danger">{`${fmtInt(s.errors ?? imp.errors.length)} lỗi`}</StatusChip>}
          >
            <ChooseButton onChoose={onChoose} label="Chọn tệp đã sửa" primary />
          </FileRow>
          <Notice tone="err" title={`Chưa ghi gì: tệp có ${fmtInt(s.errors ?? imp.errors.length)} lỗi.`}>
            Sửa các dòng dưới trong tệp rồi tải lên lại. Số dòng là số dòng trong Excel (dòng 1 là tiêu đề).
          </Notice>
          <ImportErrors errors={imp.errors} />
          <p className="small muted">
            {imp.errors.length < (s.errors ?? 0)
              ? `Đang hiện ${fmtInt(imp.errors.length)} lỗi đầu trong ${fmtInt(s.errors ?? 0)} lỗi.`
              : `Đang hiện ${fmtInt(imp.errors.length)} lỗi.`}
          </p>
        </div>
      );
    case "ready":
      return (
        <div className="stack">
          <FileRow name={name} chip={<StatusChip tone="success">Hợp lệ</StatusChip>}>
            {onChoose !== null && <Button onClick={onChoose}>Chọn tệp khác</Button>}
            <Button variant="primary" onClick={onApply}>
              Áp dụng…
            </Button>
          </FileRow>
          <StatTiles label="Kết quả kiểm">
            <StatTile label="Mẫu" value={fmtInt(s.models)} />
            <StatTile label="Biến thể tạo mới" value={fmtInt(s.create)} />
            <StatTile label="Biến thể cập nhật" value={fmtInt(s.update)} />
            <StatTile label="Giữ nguyên" value={fmtInt(s.unchanged)} />
          </StatTiles>
          <p className="small muted">
            Áp dụng ghi tất cả trong một lần: hoặc đủ {fmtInt(variantTotal(s))} biến thể, hoặc không gì cả.
          </p>
          {applyMessage !== null && <Notice tone="err">{applyMessage}</Notice>}
        </div>
      );
    case "applying":
      return (
        <div className="card imp-card">
          <FileRow name="Đang áp dụng…" chip={<StatusChip tone="current">Đang ghi</StatusChip>} />
          <div className="bar is-busy">
            <i />
          </div>
          <p className="small muted">Thường dưới 20 giây cho 1.000 biến thể.</p>
        </div>
      );
    case "applied":
      return (
        <div className="stack">
          <Notice tone="ok" title="Đã nhập xong.">
            {fmtInt(s.models)} mẫu: tạo {fmtInt(s.create)} biến thể, cập nhật {fmtInt(s.update)}.
          </Notice>
          <div className="row">
            <Button variant="primary" to="/san-pham">
              Xem danh sách sản phẩm
            </Button>
          </div>
        </div>
      );
    case "duplicate":
      return (
        <div className="stack">
          <FileRow name={name} chip={<StatusChip tone="off">Đã nhập trước đây</StatusChip>}>
            <ChooseButton onChoose={onChoose} label="Chọn tệp khác" primary />
          </FileRow>
          <Notice
            tone="info"
            title={
              originalAt === undefined
                ? "Tệp này đã nhập trước đây."
                : `Tệp này đã nhập lúc ${fmtTime(new Date(originalAt))}.`
            }
          >
            Nội dung giống hệt lần đó nên không có gì thay đổi. Muốn sửa thì sửa tệp rồi tải lên lại.
          </Notice>
        </div>
      );
    case "failed": {
      const [only] = imp.errors;
      return (
        <div className="stack">
          <FileRow name={name} chip={<StatusChip tone="danger">Không ghi được</StatusChip>}>
            <ChooseButton onChoose={onChoose} label="Chọn tệp đã sửa" primary />
          </FileRow>
          <Notice tone="err" title="Không ghi được, không có gì thay đổi.">
            {imp.errors.length === 1 && only !== undefined
              ? `${only.row === 0 ? "" : `Dòng ${rowText(only.row)}: `}${only.message.replace(/[.\s]+$/, "")}. Sửa tệp rồi tải lên lại.`
              : "Sửa các dòng dưới trong tệp rồi tải lên lại."}
          </Notice>
          {imp.errors.length > 1 && <ImportErrors errors={imp.errors} />}
        </div>
      );
    }
  }
}
