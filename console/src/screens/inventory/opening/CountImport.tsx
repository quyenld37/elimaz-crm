// Nhập số đếm từ Excel của phiên mở sổ (Task 273, HV09; Task 641 S21: nằm trong khung bên; Task 729 làm lại trên khung,
// chọn tệp bằng nút, bỏ kéo thả). Chọn chế độ (Đặt bằng số trong tệp là mặc định; Cộng thêm: mỗi tệp một lần) → tải tệp
// .xlsx (createUpload mục đích inventory_count_import → PUT thẳng lên kho → completeUpload) →
// createStocktakeCountImport → máy chủ đọc ở nền (queued → running → done|failed); màn hỏi lại mỗi 2 s. Lỗi từng dòng
// chỉ có số dòng và mã lỗi, không nội dung ô.
import { useQuery } from "@tanstack/react-query";
import { FileSpreadsheet } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  completeUpload,
  createStocktakeCountImport,
  createUpload,
  getStocktakeCountImport,
  type CountImportMode,
  type StocktakeCountImport,
} from "../../../api";
import { ApiError, errorMessage, unwrap } from "../../../app/errors";
import { useAbortOnUnmount, useWriteAction } from "../../../app/idempotency";
import { queryKey } from "../../../app/queryClient";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ErrorLine, formatCount } from "../../../shared/khung";
import { POLL_MS, XLSX_TYPE, checkLocalFile } from "../../imports/importRules";
import { xhrPut } from "../../products/useUpload";
import { importRowReason } from "./openingRules";

/** Mục đích tệp của số đếm (platform/files: inventory_count_import). */
export const COUNT_IMPORT_PURPOSE = "inventory_count_import";
export const TEXT_ALREADY_APPLIED = "Tệp này đã được cộng vào phiên rồi";
export const TEXT_UPLOAD_INCOMPLETE = "Tệp chưa tải lên hết. Chọn lại tệp để thử lại";

const headers = (key: string) => ({ "Idempotency-Key": key });

const MODE_TEXT: Readonly<Record<CountImportMode, string>> = {
  replace: "đặt bằng số trong tệp",
  add: "cộng thêm vào số đã đếm",
};

const MODE_HINT: Readonly<Record<CountImportMode, string>> = {
  replace:
    "Mã có trong tệp lấy đúng số của tệp. Nhập lại cùng tệp không đổi gì. Dùng khi một nhóm đếm xong cả khu vực.",
  add: "Cộng số trong tệp vào số đang có (kể cả số vừa quét). Một tệp chỉ cộng được một lần.",
};

const MODES: readonly [CountImportMode, string][] = [
  ["replace", "Đặt bằng số trong tệp"],
  ["add", "Cộng thêm vào số đã đếm"],
];

/** Lỗi của lần chọn tệp: lỗi máy chủ, hoặc câu đã viết sẵn (kiểm trên máy, tải lên dở). */
type Problem = { error: unknown } | { text: string };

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
  const fileInput = useRef<HTMLInputElement>(null);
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
    if (!c.ok) return { error: c.error };
    try {
      await xhrPut(c.data.putUrl, c.data.headers, file, signal);
    } catch {
      return { text: TEXT_UPLOAD_INCOMPLETE };
    }
    const d = await complete.run(c.data.fileId);
    if (!d.ok) return { error: d.error };
    const s = await start.run({ stocktakeId, fileId: c.data.fileId, mode });
    if (!s.ok) return { error: s.error };
    setPicked({ id: s.data.id, name: file.name });
    return null;
  };

  const pick = async (file: File | undefined) => {
    if (file === undefined || busy) return;
    setPicked(null);
    setProblem(null);
    if (checkLocalFile(file) !== null || file.size === 0) {
      setProblem({ text: `${file.name}: chỉ nhận tệp .xlsx có dữ liệu, tối đa 5 MB.` });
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
    <div className="flex min-w-0 flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        Trang đầu của tệp có hai cột <b>Mã</b> (SKU hoặc barcode) và <b>Số đếm</b>. Cùng một mã xuất hiện nhiều dòng thì
        cộng lại. Ô có công thức không được đọc: dán giá trị.
      </p>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Cách nhập</legend>
        <RadioGroup
          value={mode}
          disabled={reading}
          onValueChange={(v) => {
            setMode(v === "add" ? "add" : "replace");
          }}
        >
          {MODES.map(([v, label]) => (
            <div key={v} className="flex items-center gap-2">
              <RadioGroupItem id={`dem-${v}`} value={v} />
              <Label htmlFor={`dem-${v}`}>{label}</Label>
            </div>
          ))}
        </RadioGroup>
      </fieldset>
      <p className="text-sm text-muted-foreground">{MODE_HINT[mode]}</p>
      <Input
        ref={fileInput}
        type="file"
        accept={`${XLSX_TYPE},.xlsx`}
        aria-label="Tệp số đếm .xlsx"
        className="hidden"
        onChange={(e) => {
          const f = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          void pick(f);
        }}
      />
      <div>
        <Button variant="outline" disabled={reading} onClick={() => fileInput.current?.click()}>
          <FileSpreadsheet />
          Chọn tệp .xlsx
        </Button>
        <span className="ml-2 text-xs text-muted-foreground">Tối đa 5 MB</span>
      </div>
      {problem !== null && <ProblemBox problem={problem} />}
      {reading && (
        <Alert role="status">
          <AlertTitle>Đang đọc tệp</AlertTitle>
          <AlertDescription>{`${name}: máy đang đọc và cộng vào phiên. Chờ đọc xong mới đóng được khung này.`}</AlertDescription>
        </Alert>
      )}
      {data?.status === "failed" && (
        <ErrorLine
          text={`Không đọc được ${name}.`}
          action={<p>Trang đầu không có cột "Mã" và "Số đếm", hoặc tệp hỏng. Không số nào được đổi.</p>}
        />
      )}
      {data?.status === "done" && (
        <div className="flex min-w-0 flex-col gap-2">
          <Alert role="status">
            <AlertTitle>Đã nhập</AlertTitle>
            <AlertDescription>{`${formatCount(data.appliedRows)} dòng đã vào phiên (${MODE_TEXT[data.mode]}).`}</AlertDescription>
          </Alert>
          {data.errorRows.length > 0 && (
            <>
              <p>
                <b className="text-destructive">{`${formatCount(data.errorRows.length)} dòng lỗi`}</b>
                {" không vào; sửa trong tệp rồi nhập lại cả tệp."}
              </p>
              <div className="max-h-64 overflow-auto rounded-md border">
                <Table aria-label="Dòng lỗi của tệp">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-20 text-right">Dòng</TableHead>
                      <TableHead>Lỗi</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.errorRows.map((r) => (
                      <TableRow key={`${String(r.row)}-${r.code}`}>
                        <TableCell className="text-right tabular-nums">{r.row}</TableCell>
                        <TableCell className="whitespace-normal">{importRowReason(r)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
          <p className="text-xs text-muted-foreground">Chỉ hiện số dòng và lỗi, không chép nội dung ô.</p>
        </div>
      )}
      {imp.isError && data === undefined && <ErrorLine text={errorMessage(imp.error)} />}
    </div>
  );
}

function ProblemBox({ problem }: { problem: Problem }) {
  if ("text" in problem) return <ErrorLine text={problem.text} />;
  const already = problem.error instanceof ApiError && problem.error.code === "import_already_applied";
  if (already) {
    return (
      <Alert>
        <AlertTitle>{TEXT_ALREADY_APPLIED}</AlertTitle>
        <AlertDescription>Cộng lần nữa sẽ đếm trùng. Muốn nhập lại thì chọn "Đặt bằng số trong tệp".</AlertDescription>
      </Alert>
    );
  }
  return <ErrorLine text={errorMessage(problem.error)} />;
}
