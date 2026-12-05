/**
 * 环境色采样。
 *
 * HyperOS 4 的柔光玻璃宣称「感知环境颜色」。浏览器里没有真正的环境光探针，
 * 但我们可以做一件等价的事：把 .app-bg 背后那层渐变的色团解析成数据，
 * 在玻璃所在的位置上求值，得到「这块玻璃正下方是什么颜色」。
 *
 * 代价是色团数据必须与 index.css 的 .app-bg 手工同步。这不优雅，但比截图取色
 * （需要 html2canvas、会同步渲染、会污染主线程）便宜两个数量级，且随窗口尺寸
 * 变化天然正确。改 .app-bg 时记得同步这里。
 */

export type Rgb = { r: number; g: number; b: number };

type Blob = {
  /** 色团中心，0..1，相对视口宽高。 */
  cx: number;
  cy: number;
  /** 半径，0..1，分别相对视口宽高。 */
  rx: number;
  ry: number;
  rgb: [number, number, number];
  /** 中心处 alpha。 */
  alpha: number;
  /** 从中心到完全透明的位置，椭圆归一化半径。 */
  stop: number;
};

type Palette = { base: [number, number, number]; blobs: Blob[] };

/** 与 .app-bg 的 background-image 顺序一致：数组靠前的在上层。 */
const DARK: Palette = {
  base: [11, 13, 19],
  blobs: [
    { cx: 0.3, cy: 0.04, rx: 0.26, ry: 0.2, rgb: [45, 212, 191], alpha: 0.2, stop: 0.62 },
    { cx: 0.64, cy: 0.2, rx: 0.22, ry: 0.16, rgb: [56, 189, 248], alpha: 0.13, stop: 0.6 },
    { cx: 0.42, cy: -0.06, rx: 0.7, ry: 0.55, rgb: [45, 212, 191], alpha: 0.1, stop: 0.7 },
    { cx: 1, cy: 0.34, rx: 0.46, ry: 0.42, rgb: [79, 70, 229], alpha: 0.2, stop: 0.72 },
    { cx: 0.62, cy: 1.04, rx: 0.6, ry: 0.5, rgb: [139, 92, 246], alpha: 0.17, stop: 0.72 },
  ],
};

const LIGHT: Palette = {
  base: [244, 246, 249],
  blobs: [
    { cx: 0.3, cy: 0.04, rx: 0.26, ry: 0.2, rgb: [16, 185, 129], alpha: 0.16, stop: 0.62 },
    { cx: 0.64, cy: 0.2, rx: 0.22, ry: 0.16, rgb: [56, 189, 248], alpha: 0.14, stop: 0.6 },
    { cx: 0.42, cy: -0.06, rx: 0.7, ry: 0.55, rgb: [45, 212, 191], alpha: 0.12, stop: 0.7 },
    { cx: 1, cy: 0.34, rx: 0.46, ry: 0.42, rgb: [99, 102, 241], alpha: 0.15, stop: 0.72 },
    { cx: 0.62, cy: 1.04, rx: 0.6, ry: 0.5, rgb: [168, 85, 247], alpha: 0.13, stop: 0.72 },
  ],
};

/**
 * 求 glass 位置（视口百分比 0..1）上的背景颜色。
 *
 * CSS 径向渐变在 stop 处线性插值到透明，所以 alpha 随椭圆归一化距离线性衰减；
 * 合成按 source-over 从底层往上层叠。
 */
export function sampleAmbient(x: number, y: number, light: boolean): Rgb {
  const palette = light ? LIGHT : DARK;
  let r = palette.base[0];
  let g = palette.base[1];
  let b = palette.base[2];

  for (let i = palette.blobs.length - 1; i >= 0; i--) {
    const blob = palette.blobs[i];
    const d = Math.hypot((x - blob.cx) / blob.rx, (y - blob.cy) / blob.ry);
    const falloff = 1 - d / blob.stop;
    if (falloff <= 0) continue;
    const a = blob.alpha * falloff;
    r = blob.rgb[0] * a + r * (1 - a);
    g = blob.rgb[1] * a + g * (1 - a);
    b = blob.rgb[2] * a + b * (1 - a);
  }

  return { r: Math.round(r), g: Math.round(g), b: Math.round(b) };
}

/**
 * 把环境色转成玻璃的染色层参数。
 *
 * 关键取舍：只借色相，不借亮度。直接拿采样色当蒙版会把深色背景压到玻璃上，
 * 面板立刻变暗发灰；而只取 hue、把亮度重新锚定到中等，玻璃就只是「透出一点环境色的倾向」，
 * 这正是官方所说的「自然融合」。
 *
 * 强度用「相对中性灰的偏移」衡量，而不是色度。原因：背景底色 #0b0d13 本身就带一点蓝，
 * 色度永远不是 0，用它当强度等于给每块玻璃都加了层假蓝。偏移量以调色板底色为基线，
 * 只有真正被色团染到的位置才有增量。
 */
export function tintOf(color: Rgb, baseline: number): { rgb: Rgb; alpha: number } {
  const delta = lumaDistance(color) - baseline;
  const alpha = Math.min(0.2, Math.max(0, delta * 0.01));

  // 低于这个量级肉眼看不见，直接不染，省掉一次色彩换算。
  if (alpha < 0.005) return { rgb: color, alpha: 0 };

  const { h, s } = rgbToHsl(color.r, color.g, color.b);
  return { rgb: hslToRgb(h, Math.min(1, s * 1.7), 0.58), alpha };
}

/** 到同亮度中性灰的距离。用来区分「背景本色」和「被环境色染到」。 */
function lumaDistance({ r, g, b }: Rgb) {
  const mean = (r + g + b) / 3;
  return Math.hypot(r - mean, g - mean, b - mean);
}

/** 无色团覆盖时的基线偏移量，由各主题的底色算出。 */
export const AMBIENT_BASELINE = {
  dark: lumaDistance({
    r: DARK.base[0],
    g: DARK.base[1],
    b: DARK.base[2],
  }),
  light: lumaDistance({
    r: LIGHT.base[0],
    g: LIGHT.base[1],
    b: LIGHT.base[2],
  }),
};

function rgbToHsl(r: number, g: number, b: number) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };

  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
  else if (max === gn) h = ((bn - rn) / d + 2) / 6;
  else h = ((rn - gn) / d + 4) / 6;

  return { h, s, l };
}

function hslToRgb(h: number, s: number, l: number): Rgb {
  if (s === 0) {
    const v = Math.round(l * 255);
    return { r: v, g: v, b: v };
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (t: number) => {
    let tn = t;
    if (tn < 0) tn += 1;
    if (tn > 1) tn -= 1;
    if (tn < 1 / 6) return p + (q - p) * 6 * tn;
    if (tn < 1 / 2) return q;
    if (tn < 2 / 3) return p + (q - p) * (2 / 3 - tn) * 6;
    return p;
  };
  return {
    r: Math.round(channel(h + 1 / 3) * 255),
    g: Math.round(channel(h) * 255),
    b: Math.round(channel(h - 1 / 3) * 255),
  };
}
