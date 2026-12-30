// Nút tải một tệp do máy chủ xuất (Excel, CSV): đang tải thì khóa nút, xong hay lỗi đều báo.
import { useState } from "react";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { saveFile } from "../saveFile";
import { failToast } from "./failToast";
import { formatDate } from "./format";

export function ExportButton({
  text = "Xuất Excel",
  name,
  ext = "xlsx",
  done = "Đã tải tệp Excel",
  load,
}: {
  text?: string;
  /** Tên tệp, chưa có ngày và đuôi. */
  name: string;
  ext?: string;
  done?: string;
  load: () => Promise<Blob>;
}) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      saveFile(await load(), `${name}-${formatDate(new Date()).replaceAll("/", "-")}.${ext}`);
      toast.success(done);
    } catch (e) {
      failToast("Chưa xuất được tệp", e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button
      variant="outline"
      size="lg"
      className="h-9 max-md:h-11 max-md:flex-1"
      disabled={busy}
      onClick={() => void run()}
    >
      {busy ? <Spinner /> : <Download />} {text}
    </Button>
  );
}
