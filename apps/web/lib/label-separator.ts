import type { PackGroup } from "./packing-order";

/**
 * The separator label printed in front of each packing group (phase 2): what the next labels are, big enough to read
 * from across the table, drawn straight onto a canvas at the printer's resolution — pure black on white, so it prints
 * the same on a thermal head and on paper. Browser only.
 */
export function renderSeparatorImage(group: PackGroup, opts: { wMm: number; hMm: number; dpi: number }): string {
  const px = (mm: number) => Math.max(1, Math.round((mm / 25.4) * opts.dpi));
  const w = px(opts.wMm);
  const h = px(opts.hMm);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not available");

  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#000";
  ctx.strokeStyle = "#000";
  const border = Math.max(2, Math.round(Math.min(w, h) * 0.025));
  ctx.lineWidth = border;
  ctx.strokeRect(border, border, w - border * 2, h - border * 2);

  const pad = Math.round(Math.min(w, h) * 0.08);
  const maxW = w - pad * 2;
  const font = (size: number, weight = 700) => `${weight} ${size}px system-ui, -apple-system, "Segoe UI", Arial, sans-serif`;
  /** The largest font (up to `start`) at which `text` fits the width. */
  const fit = (text: string, start: number, weight = 700) => {
    let size = start;
    ctx.font = font(size, weight);
    while (size > 8 && ctx.measureText(text).width > maxW) {
      size -= 2;
      ctx.font = font(size, weight);
    }
    return size;
  };

  const orders = group.orderIds.length;
  const top = group.mixed ? "Mixed orders" : (group.productName ?? "");
  const big = group.mixed ? `${orders}` : [group.color, group.size].filter(Boolean).join(" · ") || (group.productName ?? "");
  const bottom = `${orders} order${orders === 1 ? "" : "s"} · ${group.units} pc${group.units === 1 ? "" : "s"}`;

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const topSize = fit(top, Math.round(h * 0.1), 600);
  ctx.font = font(topSize, 600);
  ctx.fillText(top, w / 2, pad + topSize / 2);

  const bigSize = fit(big, Math.round(h * 0.26), 800);
  ctx.font = font(bigSize, 800);
  ctx.fillText(big, w / 2, h / 2);

  const bottomSize = fit(bottom, Math.round(h * 0.09), 600);
  ctx.font = font(bottomSize, 600);
  ctx.fillText(bottom, w / 2, h - pad - bottomSize / 2);

  return canvas.toDataURL("image/png");
}
