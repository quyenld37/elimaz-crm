// Tiếng báo khi quét hỏng, tin mới.
let ctx: AudioContext | null = null;

/** Kêu một tiếng ngắn (0,15 s, 880 Hz, nhỏ). */
export function beep(): void {
  try {
    if (typeof AudioContext === "undefined") return;
    ctx ??= new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 880;
    gain.gain.value = 0.08;
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.15);
  } catch {
    // Trình duyệt chặn âm thanh: bỏ qua.
  }
}
