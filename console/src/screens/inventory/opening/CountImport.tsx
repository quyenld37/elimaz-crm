// Nhập số đếm từ Excel của phiên mở sổ (Task 273; mockup docs/mockups/m7/kiem-kho-mo-so.html, trạng thái D; HV09). Task 641
// (S21): nằm trong khung bên phải do màn mở sổ mở khi cần, không còn là thẻ luôn mở; ô thả tệp là FileDrop của ui/.
// Chọn chế độ (Đặt bằng số trong tệp là mặc định; Cộng thêm: mỗi tệp một lần) → tải tệp .xlsx (createUpload mục đích
// inventory_count_import → PUT thẳng lên kho → completeUpload) → createStocktakeCountImport → máy chủ đọc ở nền
// (queued → running → done|failed); màn hỏi lại mỗi 2 s. Lỗi từng dòng chỉ có số dòng và mã lỗi, không nội dung ô.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import {
  completeUpload,
  createStocktakeCountImport,
  createUpload,
  getStocktakeCountImport,
  type CountImportMode,
  type StocktakeCountImport,
  type CountImportRowError,
} from "../../../api";
import { ApiError, errorMessage, unwrap } from "../../../app/errors";
import { useAbortOnUnmount, useWriteAction } from "../../../app/idempotency";
import { queryKey } from "../../../app/queryClient";
import { MAX_BYTES, POLL_MS, XLSX_TYPE, checkLocalFile, fmtInt } from "../../imports/importRules";
import { xhrPut } from "../../products/useUpload";
import { importRowReason } from "./openingRules";
import { DataTable, FileDrop, Notice, RadioGroup, type DataColumn } from "../../../ui";

/** Mục đích tệp của số đếm (platform/files: inventory_count_import). */
export const COUNT_IMPORT_PURPOSE = "inventory_count_import";

export const TEXT_ALREADY_APPLIED = "Tệp này đã được cộng vào phiên rồi";
export const TEXT_UPLOAD_INCOMPLETE = "Tệp chưa tải lên hết. Chọn lại tệp để thử lại";

const headers = (key: string) => ({ "Idempotency-Key": key });
const MODE_TEXT: Readonly<Record<CountImportMode, string>> = {
  replace: "đặt bằng số trong tệp",
  add: "cộng thêm vào số đã đếm",
};

interface Problem {
  name: string;
  error: unknown;
}

const MODE_HINT: Readonly<Record<CountImportMode, string>> = {
  replace:
    "Mã có trong tệp lấy đúng số của tệp. Nhập lại cùng tệp không đổi gì. Dùng khi một nhóm đếm xong cả khu vực.",
  add: "Cộng số trong tệp vào số đang có (kể cả số vừa quét). Một tệp chỉ cộng được một lần.",
};

export function CountImport(props: {
  stocktakeId: string;
  onDone?: () => void;
  onReadingChange?: (reading: boolean) => void;
}) {
  const { stocktakeId, onDone, onReadingChange } = props;
  const [mode, setMode] = useState<CountImportMode>("replace");
  const [picked, setPicked] = useState<{ id: string; name: string } | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const abort = useAbortOnUnmount();

  const create = useWriteAction(
    (key, body: { purpose: string; fileName: string; contentType: string; sizeBytes: number }) =>
      unwrap(createUpload({ body, headers: headers(key) })),
  );
  const complete = useWriteAction((key, fileId: string) =>
    unwrap(completeUpload({ path: { id: fileId }, headers: headers(key) })),
  );
  const start = useWriteAction((key, b: { stocktakeId: string; fileId: string; mode: CountImportMode }) =>
    unwrap(
      createStocktakeCountImport({
        path: { id: b.stocktakeId },
        body: { fileId: b.fileId, mode: b.mode },
        headers: headers(key),
      }),
    ),
  );

  const imp = useQuery({
    queryKey: queryKey("inventory.count_import", picked?.id ?? ""),
    enabled: picked !== null,
    queryFn: () => unwrap(getStocktakeCountImport({ path: { id: picked?.id ?? "" } })),
    refetchInterval: (q) => (q.state.data?.status === "queued" || q.state.data?.status === "running" ? POLL_MS : false),
  });
  const data: StocktakeCountImport | undefined = imp.data;

  const finished = data?.status === "done";
  const doneRef = useRef(onDone);
  useEffect(() => {
    doneRef.current = onDone;
  });
  useEffect(() => {
    if (finished) doneRef.current?.();
  }, [finished]);

  const send = async (file: File): Promise<Problem | null> => {
    const signal = abort.current.signal;
    const c = await create.run({
      purpose: COUNT_IMPORT_PURPOSE,
      fileName: file.name,
      contentType: XLSX_TYPE,
      sizeBytes: file.size,
    });
    if (!c.ok) return { name: file.name, error: c.error };
    try {
      await xhrPut(c.data.putUrl, c.data.headers, file, signal);
    } catch {
      return { name: file.name, error: new Error(TEXT_UPLOAD_INCOMPLETE) };
    }
    const d = await complete.run(c.data.fileId);
    if (!d.ok) return { name: file.name, error: d.error };
    const s = await start.run({ stocktakeId, fileId: c.data.fileId, mode });
    if (!s.ok) return { name: file.name, error: s.error };
    setPicked({ id: s.data.id, name: file.name });
    return null;
  };

  const pick = async (file: File | undefined) => {
    if (file === undefined || busy) return;
    setPicked(null);
    setProblem(null);
    // FileDrop đã chặn tệp sai loại, quá dung lượng; còn tệp rỗng.
    if (checkLocalFile(file) !== null) {
      setProblem({ name: file.name, error: new Error(`${file.name}: chỉ nhận tệp .xlsx có dữ liệu, tối đa 5 MB.`) });
      return;
    }
    setBusy(true);
    try {
      setProblem(await send(file));
    } finally {
      setBusy(false);
    }
  };

  const name = picked?.name ?? "Tệp";
  const reading = busy || data?.status === "queued" || data?.status === "running";
  useEffect(() => {
    onReadingChange?.(reading);
  }, [reading, onReadingChange]);

  return (
    <div className="m7-stack">
      <p className="small muted">
        Trang đầu của tệp có hai cột <b>Mã</b> (SKU hoặc barcode) và <b>Số đếm</b>. Cùng một mã xuất hiện nhiều dòng thì
        cộng lại. Ô có công thức không được đọc: dán giá trị.
      </p>
      <RadioGroup
        legend="Cách nhập"
        value={mode}
        disabled={reading}
        onChange={(v) => {
          setMode(v === "add" ? "add" : "replace");
        }}
        options={[
          { value: "replace", label: "Đặt bằng số trong tệp" },
          { value: "add", label: "Cộng thêm vào số đã đếm" },
        ]}
      />
      <p className="small muted">{MODE_HINT[mode]}</p>
      <FileDrop
        label="Tệp số đếm .xlsx"
        accept={[XLSX_TYPE]}
        extensions={[".xlsx"]}
        maxBytes={MAX_BYTES}
        noun="tệp"
        disabled={reading}
        onFiles={(files) => {
          void pick(files[0]);
        }}
      />
      {problem !== null && <ProblemBox problem={problem} />}

      {reading && (
        <Notice tone="info" title="Đang đọc tệp">
          {`${name}: máy đang đọc và cộng vào phiên. Chờ đọc xong mới đóng được khung này.`}
        </Notice>
      )}

      {data?.status === "failed" && (
        <Notice tone="err" title={`Không đọc được ${name}.`}>
          Trang đầu không có cột "Mã" và "Số đếm", hoặc tệp hỏng. Không số nào được đổi.
        </Notice>
      )}

      {data?.status === "done" && (
        <div className="m7-stack">
          <Notice tone="ok" title="Đã nhập">
            {`${fmtInt(data.appliedRows)} dòng đã vào phiên (${MODE_TEXT[data.mode]}).`}
          </Notice>
          {data.errorRows.length > 0 && (
            <>
              <p>
                <b className="err-text">{`${fmtInt(data.errorRows.length)} dòng lỗi`}</b>
                {" không vào; sửa trong tệp rồi nhập lại cả tệp."}
              </p>
              <div className="m7-scroll">
                <DataTable
                  caption="Dòng lỗi của tệp"
                  columns={ERROR_COLUMNS}
                  rows={data.errorRows}
                  rowKey={(r) => `${String(r.row)}-${r.code}`}
                  rowClass={() => "is-err"}
                />
              </div>
            </>
          )}
          <p className="xs muted">Chỉ hiện số dòng và lỗi, không chép nội dung ô.</p>
        </div>
      )}

      {imp.isError && data === undefined && <Notice tone="err" title={errorMessage(imp.error)} />}
    </div>
  );
}

const ERROR_COLUMNS: readonly DataColumn<CountImportRowError>[] = [
  { key: "row", header: "Dòng", kind: "number", phone: "value", cell: (r) => <span className="num">{r.row}</span> },
  { key: "reason", header: "Lỗi", phone: "title", cell: (r) => importRowReason(r) },
];

function ProblemBox({ problem }: { problem: Problem }) {
  const already = problem.error instanceof ApiError && problem.error.code === "import_already_applied";
  if (already) {
    return (
      <Notice tone="warn" title={TEXT_ALREADY_APPLIED}>
        Cộng lần nữa sẽ đếm trùng. Muốn nhập lại thì chọn "Đặt bằng số trong tệp".
      </Notice>
    );
  }
  return <Notice tone="err" title={errorMessage(problem.error)} />;
}
