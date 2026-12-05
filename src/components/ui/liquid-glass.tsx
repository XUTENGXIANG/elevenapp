import {
  useEffect,
  useId,
  useRef,
  useState,
  type HTMLAttributes,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { cn } from "../../lib/utils";
import { AMBIENT_BASELINE, sampleAmbient, tintOf } from "../../lib/ambient";

/** 面板内取样的相对坐标：中心 + 四角内缩，兼顾小控件与大面板。 */
const AMBIENT_POINTS: ReadonlyArray<readonly [number, number]> = [
  [0.5, 0.5],
  [0.25, 0.25],
  [0.75, 0.25],
  [0.25, 0.75],
  [0.75, 0.75],
];

export type LiquidGlassProps = HTMLAttributes<HTMLDivElement> & {
  contentClassName?: string;
  /** Corner radius in px. Default 999 (pill). */
  radius?: number;
  /** 边缘折射带宽度，单位 px。 */
  refract?: number;
  /** 折射强度系数，实际最大位移 = strength × refract。 */
  strength?: number;
  /** 可选色散宽度，单位 px。0 = 单次位移（shuding 原版行为）。 */
  aberration?: number;
  /** 可选折射后模糊，单位 px。 */
  frost?: number;
  /**
   * 感知环境色：采样玻璃正下方的背景色，把色相染进材质。
   * 这是柔光玻璃与普通液态玻璃的第一个差别；关掉则退回纯主题色。
   */
  ambient?: boolean;
  /** 指针光效：点按/拖拽时有光跟随，HyperOS 称之为「点按有光」。 */
  interactive?: boolean;
};

/** 面板宽高有 300ms 过渡，位图重建必须防抖，否则动画期间逐帧重算会卡死主线程。 */
const RESIZE_SETTLE_MS = 140;

/**
 * 液态玻璃表面。
 *
 * 位移贴图由「采样点函数」生成：对每个像素算出它应该从画面哪个位置取色
 * （shuding/liquid-glass 的做法），再用单次 feDisplacementMap 把背景弯折。
 * 位移量会先扫一遍取绝对值最大，据此反推 feDisplacementMap 的 scale 属性，
 * 所以同一套参数在任何尺寸上都成立，不需要按面板大小调 numeric magic。
 *
 * 与 shuding 原版的差异见 PROJECT.md；核心是 SDF 改用像素空间，
 * 因为原版在 UV 空间里算圆角，非正方形元素上的圆角会被拉扁。
 *
 * 材质色不在这里定：由 index.css 的 --glass-fill / --glass-sheen-* 按主题给出，
 * 组件只产出折射与模糊。切换深浅主题时玻璃自动换底色，不需要调用方传参。
 */
export function LiquidGlass({
  children,
  className,
  contentClassName,
  radius = 999,
  refract = 24,
  strength = 0.6,
  aberration = 0,
  frost = 0,
  ambient = true,
  interactive = true,
  style,
  ...rest
}: LiquidGlassProps) {
  const reactId = useId().replace(/:/g, "");
  const rootRef = useRef<HTMLDivElement>(null);
  const blobRef = useRef<string | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [filter, setFilter] = useState<{ id: string; svg: string } | null>(
    null,
  );
  const [mode, setMode] = useState<"pending" | "simple" | "opaque">("pending");

  useEffect(() => {
    if (prefersReducedTransparency()) setMode("opaque");
    else if (isSafariLike() || !supportsUrlBackdropFilter()) setMode("simple");
  }, []);

  useEffect(() => {
    const el = rootRef.current;
    if (!el || mode !== "pending") return;
    let timer: number | undefined;
    const ro = new ResizeObserver(([entry]) => {
      if (!entry) return;
      // Border box, so the map matches the backdrop-filter layer.
      const box = entry.borderBoxSize?.[0];
      const width = box?.inlineSize ?? entry.contentRect.width;
      const height = box?.blockSize ?? entry.contentRect.height;
      const next = {
        w: Math.max(1, Math.round(width)),
        h: Math.max(1, Math.round(height)),
      };
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setSize(next), RESIZE_SETTLE_MS);
    });
    ro.observe(el);
    return () => {
      window.clearTimeout(timer);
      ro.disconnect();
    };
  }, [mode]);

  useEffect(() => {
    if (mode !== "pending" || size.w <= 1 || size.h <= 1) return;
    let cancelled = false;

    (async () => {
      const { canvas, scale } = buildDisplacementMap({
        width: size.w,
        height: size.h,
        radius,
        refract,
        strength,
      });
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/png"),
      );
      if (!blob || cancelled) return;
      const mapUrl = URL.createObjectURL(blob);

      // 先解码再挂滤镜，否则首帧会用未就绪的贴图。
      await new Promise<void>((resolve) => {
        const img = new Image();
        img.onload = img.onerror = () => resolve();
        img.src = mapUrl;
      });
      if (cancelled) {
        URL.revokeObjectURL(mapUrl);
        return;
      }
      if (blobRef.current) URL.revokeObjectURL(blobRef.current);
      blobRef.current = mapUrl;

      // 每次重建都换 id：浏览器会按 id 缓存滤镜输出。
      const id = `lg-${reactId}-${size.w}x${size.h}-${Date.now().toString(36)}`;
      setFilter({
        id,
        svg: buildFilterSvg({
          id,
          mapUrl,
          width: size.w,
          height: size.h,
          scale,
          aberration,
          frost,
        }),
      });
    })();

    return () => {
      cancelled = true;
    };
  }, [
    mode,
    size.w,
    size.h,
    radius,
    refract,
    strength,
    aberration,
    frost,
    reactId,
  ]);

  useEffect(
    () => () => {
      if (blobRef.current) URL.revokeObjectURL(blobRef.current);
    },
    [],
  );

  /* ── 环境色 ──
   * 面板挪位置、窗口改尺寸、主题切换都会改变「玻璃下面是什么颜色」，
   * 三者任一发生就重采一次。只写两个自定义属性，不触发 React 重渲染。 */
  useEffect(() => {
    const el = rootRef.current;
    if (!el || !ambient || mode === "opaque") return;

    const apply = () => {
      const rect = el.getBoundingClientRect();
      const vw = window.innerWidth || 1;
      const vh = window.innerHeight || 1;
      const light = document.documentElement.dataset.theme === "light";
      const baseline = light ? AMBIENT_BASELINE.light : AMBIENT_BASELINE.dark;

      // 单点采样对大面板太粗糙：一块 232×800 的面板只取中心，会漏掉它明显覆盖到的色团。
      // 取九宫格里五点，挑染色最强的那一个——玻璃整体透出它覆盖范围内最浓的那抹环境色。
      let best = { r: 0, g: 0, b: 0, alpha: 0 };
      for (const [fx, fy] of AMBIENT_POINTS) {
        const sample = sampleAmbient(
          (rect.left + rect.width * fx) / vw,
          (rect.top + rect.height * fy) / vh,
          light,
        );
        const tint = tintOf(sample, baseline);
        if (tint.alpha <= best.alpha) continue;
        best = { ...tint.rgb, alpha: tint.alpha };
      }

      if (best.alpha <= 0) {
        // 这块面板正下方就是纯底色，没有可感知的环境色。留着 0 值只会让人误以为是 bug。
        el.style.removeProperty("--glass-ambient");
        el.style.removeProperty("--glass-ambient-alpha");
        return;
      }

      el.style.setProperty("--glass-ambient", `${best.r} ${best.g} ${best.b}`);
      el.style.setProperty("--glass-ambient-alpha", best.alpha.toFixed(3));
    };

    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    window.addEventListener("resize", apply);
    // 主题挂在 <html data-theme>，不是 class，只能靠属性观察。
    const mo = new MutationObserver(apply);
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });

    return () => {
      ro.disconnect();
      mo.disconnect();
      window.removeEventListener("resize", apply);
      el.style.removeProperty("--glass-ambient");
      el.style.removeProperty("--glass-ambient-alpha");
    };
  }, [ambient, mode]);

  /* ── 指针光效 ──
   * pointermove 每帧可能来几十次，直接 setProperty 会反复触发样式重算，
   * 用 rAF 合并成每帧一次。 */
  const lightRaf = useRef(0);
  const lightPoint = useRef({ x: 0, y: 0 });
  const lightOn = interactive && mode !== "opaque";

  useEffect(
    () => () => {
      if (lightRaf.current) cancelAnimationFrame(lightRaf.current);
    },
    [],
  );

  const setLightStrength = (power: number, size: number) => {
    const el = rootRef.current;
    if (!el || !lightOn) return;
    el.style.setProperty("--light-power", String(power));
    el.style.setProperty("--light-size", `${size}px`);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!lightOn) return;
    const el = rootRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    lightPoint.current = {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    };
    if (lightRaf.current) return;
    lightRaf.current = requestAnimationFrame(() => {
      lightRaf.current = 0;
      const node = rootRef.current;
      if (!node) return;
      node.style.setProperty("--light-x", `${lightPoint.current.x}px`);
      node.style.setProperty("--light-y", `${lightPoint.current.y}px`);
    });
  };

  const backdrop =
    mode === "opaque"
      ? "none"
      : mode === "simple"
        ? "blur(20px) saturate(1.3)"
        : filter
          ? // 不加 brightness()：深色主题下抬亮度会让整块玻璃泛白，厚度交给材质色和高光。
            `url(#${filter.id}) blur(0.4px) contrast(1.05) saturate(1.3)`
          : "blur(10px) saturate(1.35)";

  return (
    <div
      ref={rootRef}
      data-refract={mode === "pending" && filter ? "true" : "false"}
      {...rest}
      className={cn(
        "relative overflow-hidden",
        mode === "opaque" ? "bg-[var(--glass-opaque)]" : "glass-fill",
        className,
      )}
      style={{
        borderRadius: radius,
        backdropFilter: backdrop,
        WebkitBackdropFilter: backdrop,
        ...style,
      }}
      onPointerMove={handlePointerMove}
      onPointerEnter={() => setLightStrength(0.26, 96)}
      onPointerDown={() => setLightStrength(0.6, 112)}
      onPointerUp={() => setLightStrength(0.26, 96)}
      onPointerCancel={() => setLightStrength(0.26, 96)}
      onPointerLeave={() => setLightStrength(0, 96)}
    >
      {filter ? (
        <span
          key={filter.id}
          aria-hidden
          className="pointer-events-none absolute size-0 overflow-hidden"
          dangerouslySetInnerHTML={{ __html: filter.svg }}
        />
      ) : null}
      {contentClassName ? (
        <div className={contentClassName}>{children}</div>
      ) : (
        children
      )}
    </div>
  );
}

function supportsUrlBackdropFilter() {
  if (typeof CSS === "undefined" || !CSS.supports) return false;
  return (
    CSS.supports("backdrop-filter", "url(#x)") ||
    CSS.supports("-webkit-backdrop-filter", "url(#x)")
  );
}

function prefersReducedTransparency() {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-transparency: reduce)").matches;
}

function isSafariLike() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  return /Safari/.test(ua) && !/Chrome|Chromium|Edg|OPR/.test(ua);
}

/* ---------------------------------------------------------------------------
 * 位移贴图
 *
 * R/G 是采样偏移，128 表示不偏移。alpha 恒为 255：形状之外偏移为 0，
 * 所以不会在边界外侧画出任何东西。
 * ------------------------------------------------------------------------- */

/** 圆角矩形有符号距离，<0 在内部。单位 px，原点在中心。 */
function sdRoundedBox(
  px: number,
  py: number,
  halfW: number,
  halfH: number,
  r: number,
) {
  const qx = Math.abs(px) - halfW + r;
  const qy = Math.abs(py) - halfH + r;
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  return Math.min(Math.max(qx, qy), 0) + outside - r;
}

type MapOptions = {
  width: number;
  height: number;
  radius: number;
  refract: number;
  strength: number;
};

/**
 * 建贴图并返回实际使用的 feDisplacementMap scale。
 *
 * 采样点沿内法线向里拉：边缘看到的其实是靠内侧的像素，于是边带被压紧、
 * 出现坡度，玻璃就有了厚度。位移在 d = -refract 处衰减到 0。
 *
 * shuding 原版把 uv 直接塞给 fragment，圆角在 UV 空间算；非正方形元素上
 * 圆角会被按宽高比拉扁。这里改成像素空间 SDF，形状是真的圆角矩形。
 */
function buildDisplacementMap({
  width,
  height,
  radius,
  refract,
  strength,
}: MapOptions) {
  const W = Math.max(1, Math.round(width));
  const H = Math.max(1, Math.round(height));
  const halfW = W / 2;
  const halfH = H / 2;
  const r = Math.max(0, Math.min(radius, halfW, halfH));
  const band = Math.max(1, Math.min(refract, Math.min(halfW, halfH)));

  const dxs = new Float32Array(W * H);
  const dys = new Float32Array(W * H);
  let maxAbs = 0;

  for (let y = 0; y < H; y++) {
    const py = y + 0.5 - halfH;
    for (let x = 0; x < W; x++) {
      const px = x + 0.5 - halfW;
      const d = sdRoundedBox(px, py, halfW, halfH, r);
      if (d >= 0) continue;

      // 0 = 边带内缘，1 = 恰好压在边界上。
      const t = 1 - Math.min(1, -d / band);
      if (t <= 0) continue;

      // 外法线取 SDF 梯度；只在边带里做，内部直接跳过省四次求值。
      const gx =
        sdRoundedBox(px + 1, py, halfW, halfH, r) -
        sdRoundedBox(px - 1, py, halfW, halfH, r);
      const gy =
        sdRoundedBox(px, py + 1, halfW, halfH, r) -
        sdRoundedBox(px, py - 1, halfW, halfH, r);
      const len = Math.hypot(gx, gy) || 1;

      const shift = strength * band * t * t;
      const dx = (-gx / len) * shift;
      const dy = (-gy / len) * shift;

      const i = y * W + x;
      dxs[i] = dx;
      dys[i] = dy;
      const m = Math.max(Math.abs(dx), Math.abs(dy));
      if (m > maxAbs) maxAbs = m;
    }
  }

  // R/G 只有 8 bit，必须按实际最大位移归一化，否则会削顶。
  const scale = Math.max(0.5, maxAbs * 2);
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const o = i << 2;
    data[o] = 127.5 + (dxs[i] / scale) * 255;
    data[o + 1] = 127.5 + (dys[i] / scale) * 255;
    data[o + 2] = 128;
    data[o + 3] = 255;
  }

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2d context unavailable");
  ctx.putImageData(new ImageData(data, W, H), 0, 0);

  return { canvas, scale };
}

/* ---------------------------------------------------------------------------
 * SVG 滤镜
 * ------------------------------------------------------------------------- */

type FilterOptions = {
  id: string;
  mapUrl: string;
  width: number;
  height: number;
  scale: number;
  aberration: number;
  frost: number;
};

function buildFilterSvg({
  id,
  mapUrl,
  width,
  height,
  scale,
  aberration,
  frost,
}: FilterOptions) {
  // 采样点最多偏出边界 scale/2，滤镜区域要相应放宽，否则边缘取不到外部像素。
  const pad = Math.ceil(scale / 2 + Math.max(0, aberration) + 2);
  const region = `filterUnits="userSpaceOnUse" x="${-pad}" y="${-pad}" width="${width + pad * 2}" height="${height + pad * 2}"`;

  const map = `<feImage href="${mapUrl}" xlink:href="${mapUrl}" x="0" y="0" width="${width}" height="${height}" preserveAspectRatio="none" result="map"/>`;
  const displace = (s: number, result: string) =>
    `<feDisplacementMap in="SourceGraphic" in2="map" scale="${s.toFixed(2)}" xChannelSelector="R" yChannelSelector="G" result="${result}"/>`;

  // 无色散：单次位移，就是 shuding 原版的滤镜链。
  const body =
    aberration > 0
      ? `${displace(scale + aberration, "dispR")}
  <feColorMatrix in="dispR" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="red"/>
  ${displace(scale, "dispG")}
  <feColorMatrix in="dispG" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="green"/>
  ${displace(Math.max(0, scale - aberration), "dispB")}
  <feColorMatrix in="dispB" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="blue"/>
  <feBlend in="red" in2="green" mode="screen" result="rg"/>
  <feBlend in="rg" in2="blue" mode="screen" result="rgb"/>`
      : displace(scale, "rgb");

  const tail =
    frost > 0 ? `\n  <feGaussianBlur in="rgb" stdDeviation="${frost}"/>` : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="0" height="0" aria-hidden="true" style="position:absolute;width:0;height:0;overflow:hidden"><filter id="${id}" color-interpolation-filters="sRGB" ${region}>
  ${map}
  ${body}${tail}
</filter></svg>`;
}
