// Mã QR từ một chuỗi: SVG để hiện trên màn và in phiếu, PNG để nhân viên tải về gửi khách.
import { encode, renderSVG } from "uqr";

/** SVG nền trắng; `border`: số ô trắng quanh mã. */
export const qrSvg = (text: string, border = 0) => renderSVG(text, { border });

export const qrImage = (text: string) => `data:image/svg+xml,${encodeURIComponent(qrSvg(text, 2))}`;

/** Ảnh PNG nền trắng, có viền trắng để máy quét đọc được trên nền tối của ứng dụng chat. */
export async function qrPng(text: string): Promise<Blob> {
  const { data, size } = encode(text, { border: 4 });
  const cell = Math.ceil(720 / size);
  const canvas = document.createElement("canvas");
  canvas.width = size * cell;
  canvas.height = size * cell;
  const g = canvas.getContext("2d");
  if (g === null) throw new Error("trình duyệt không vẽ được ảnh");
  g.fillStyle = "white";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = "black";
  data.forEach((row, y) => {
    row.forEach((on, x) => {
      if (on) g.fillRect(x * cell, y * cell, cell, cell);
    });
  });
  return new Promise((done, fail) => {
    canvas.toBlob((b) => {
      if (b === null) fail(new Error("trình duyệt không lưu được ảnh"));
      else done(b);
    }, "image/png");
  });
}
