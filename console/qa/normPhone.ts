/** SĐT Việt Nam về dạng +84… như máy chủ; không phải SĐT thì null. */
export const normPhone = (raw: unknown): string | null => {
  const m = /^(?:\+84|84|0)([1-9]\d{8,9})$/u.exec(String(raw).replace(/[\s.-]/gu, ""));
  return m?.[1] === undefined ? null : `+84${m[1]}`;
};
