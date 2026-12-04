// Ô quét / gõ mã vận đơn của trang Nhận hàng hoàn (G11, Task 649; mockup nhom-giao-hang.html mục G11). Gõ tay hoặc bấm
// "Quét mã": camera sau đọc mã vạch nhãn hãng bằng BarcodeDetector của trình duyệt (không thêm thư viện); trình duyệt
// không có BarcodeDetector hay camera thì chỉ còn ô nhập. Màn không tự tìm phiếu: đưa mã lên qua onCode.
import { useEffect, useRef, useState } from "react";
import { Button, Notice, Stack, TextField } from "../../ui";
import "./warehouse.css";

/** Phần dùng của BarcodeDetector (chưa có trong kiểu DOM chuẩn). */
interface Detector {
  detect(src: HTMLVideoElement): Promise<{ rawValue: string }[]>;
}

function isDetector(x: unknown): x is Detector {
  return typeof x === "object" && x !== null && "detect" in x && typeof x.detect === "function";
}

/** Dựng BarcodeDetector nếu trình duyệt có. */
function makeDetector(): Detector | undefined {
  const ctor: unknown = Reflect.get(globalThis, "BarcodeDetector");
  if (typeof ctor !== "function") return undefined;
  const d: unknown = Reflect.construct(ctor, [{ formats: FORMATS }]);
  return isDetector(d) ? d : undefined;
}

const FORMATS = ["code_128", "code_39", "code_93", "codabar", "itf", "ean_13", "ean_8", "qr_code"];

/** Camera quét có dùng được trên trình duyệt này không. */
export function canScan(): boolean {
  return typeof Reflect.get(globalThis, "BarcodeDetector") === "function" && "mediaDevices" in navigator;
}

function Camera({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState("");
  const latest = useRef(onCode);
  useEffect(() => {
    latest.current = onCode;
  }, [onCode]);
  useEffect(() => {
    const det = makeDetector();
    if (det === undefined) return;
    const st = { stop: false };
    const stopped = () => st.stop;
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      const v = video.current;
      if (st.stop || v === null) return;
      try {
        const found = await det.detect(v);
        const raw = found[0]?.rawValue.trim();
        if (raw !== undefined && raw !== "" && !stopped()) {
          st.stop = true;
          latest.current(raw);
          return;
        }
      } catch {
        // khung hình chưa sẵn sàng: thử lại
      }
      timer = setTimeout(() => void tick(), 250);
    };
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        if (st.stop) {
          for (const t of stream.getTracks()) t.stop();
          return;
        }
        if (video.current !== null) {
          video.current.srcObject = stream;
          await video.current.play();
        }
        void tick();
      } catch {
        setErr("Không mở được camera. Cho phép dùng camera cho trang này, hoặc gõ mã vào ô.");
      }
    })();
    return () => {
      st.stop = true;
      if (timer !== undefined) clearTimeout(timer);
      if (stream !== undefined) for (const t of stream.getTracks()) t.stop();
    };
  }, []);
  return (
    <div className="scan-cam">
      {err === "" ? (
        <video ref={video} muted playsInline aria-label="Camera quét mã vận đơn" />
      ) : (
        <Notice tone="err">{err}</Notice>
      )}
      <Button onClick={onClose}>Đóng camera</Button>
    </div>
  );
}

export function TrackingScan({
  onCode,
  pending,
  error,
}: {
  onCode: (code: string) => void;
  pending: boolean;
  error: string;
}) {
  const [text, setText] = useState("");
  const [cam, setCam] = useState(false);
  const submit = () => {
    if (text.trim() !== "") onCode(text.trim());
  };
  return (
    <section className="card" aria-label="Quét mã vận đơn">
      <Stack gap="md">
        <h2>Mở phiếu theo mã vận đơn</h2>
        <form
          className="scan-form"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <TextField
            label="Mã vận đơn"
            value={text}
            onChange={setText}
            placeholder="Ví dụ: SPX0123456789"
            hint="Quét nhãn hoặc gõ tay."
            maxLength={64}
            error={error === "" ? undefined : error}
            disabled={pending}
          />
          <div className="scan-acts">
            <Button type="submit" disabled={pending || text.trim() === ""}>
              {pending ? "Đang tìm…" : "Mở phiếu"}
            </Button>
            {canScan() && (
              <Button
                onClick={() => {
                  setCam((c) => !c);
                }}
              >
                Quét mã
              </Button>
            )}
          </div>
        </form>
        {cam && (
          <Camera
            onClose={() => {
              setCam(false);
            }}
            onCode={(c) => {
              setCam(false);
              setText(c);
              onCode(c);
            }}
          />
        )}
      </Stack>
    </section>
  );
}
