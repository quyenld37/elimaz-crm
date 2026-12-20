// Ô quét / gõ mã vận đơn của trang Nhận hàng hoàn (G11, Task 649; Task 729 làm lại trên khung). Gõ tay hoặc bấm "Quét
// mã": camera sau đọc mã vạch nhãn hãng bằng BarcodeDetector của trình duyệt (không thêm thư viện); trình duyệt không có
// BarcodeDetector hay camera thì chỉ còn ô nhập. Màn không tự tìm phiếu: đưa mã lên qua onCode.
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ErrorLine, Section } from "../../shared/khung";

/** Phần dùng của BarcodeDetector (chưa có trong kiểu DOM chuẩn). */
interface Detector {
  detect(src: HTMLVideoElement): Promise<{ rawValue: string }[]>;
}

function isDetector(x: unknown): x is Detector {
  return typeof x === "object" && x !== null && "detect" in x && typeof x.detect === "function";
}

const FORMATS = ["code_128", "code_39", "code_93", "codabar", "itf", "ean_13", "ean_8", "qr_code"];

/** Dựng BarcodeDetector nếu trình duyệt có. */
function makeDetector(): Detector | undefined {
  const ctor: unknown = Reflect.get(globalThis, "BarcodeDetector");
  if (typeof ctor !== "function") return undefined;
  const d: unknown = Reflect.construct(ctor, [{ formats: FORMATS }]);
  return isDetector(d) ? d : undefined;
}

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
    <div className="flex flex-col gap-2">
      {err === "" ? (
        <video
          ref={video}
          muted
          playsInline
          aria-label="Camera quét mã vận đơn"
          className="aspect-video w-full rounded-md bg-black object-cover"
        />
      ) : (
        <ErrorLine text={err} />
      )}
      <div>
        <Button variant="outline" onClick={onClose}>
          Đóng camera
        </Button>
      </div>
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
    <Section title="Mở phiếu theo mã vận đơn">
      <div className="flex min-w-0 flex-col gap-3">
        <form
          className="flex min-w-0 flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <Field data-invalid={error !== "" || undefined}>
            <FieldLabel htmlFor="ma-van-don">Mã vận đơn</FieldLabel>
            <Input
              id="ma-van-don"
              value={text}
              placeholder="Ví dụ: SPX0123456789"
              maxLength={64}
              disabled={pending}
              aria-invalid={error !== ""}
              onChange={(e) => {
                setText(e.target.value);
              }}
            />
            {error === "" ? (
              <FieldDescription>Quét nhãn hoặc gõ tay.</FieldDescription>
            ) : (
              <FieldError>{error}</FieldError>
            )}
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={pending || text.trim() === ""}>
              {pending ? "Đang tìm…" : "Mở phiếu"}
            </Button>
            {canScan() && (
              <Button
                type="button"
                variant="outline"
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
      </div>
    </Section>
  );
}
