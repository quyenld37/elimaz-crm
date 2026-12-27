// Ba bước lưu một phiếu kho (tạo phiếu, ghi dòng, ghi sổ): lỗi giữa chừng thì lần sau làm tiếp đúng phiếu đó.

export interface DocProgress {
  documentId?: string;
  linesSaved?: boolean;
  posted?: boolean;
}
export type DocStep = "document" | "lines" | "post" | "done";

export function nextStep(p: DocProgress): DocStep {
  if (p.posted === true) return "done";
  if (p.documentId === undefined) return "document";
  return p.linesSaved === true ? "post" : "lines";
}

/** Dòng trên màn khác dòng đã ghi vào phiếu: phải ghi lại. */
export function linesChanged(p: DocProgress): DocProgress {
  return p.posted === true ? p : { ...p, linesSaved: false };
}
