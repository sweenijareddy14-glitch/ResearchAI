import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

export const ORB_IMAGE_SRC = '/src/assets/images/glass_orb_plate_1794824367576.jpg';

const ORB_CANVAS_SIZE = 380;

interface ProcessedOrbAsset {
  canvas: HTMLCanvasElement;
  dataUrl: string;
}

let cachedOrbAsset: ProcessedOrbAsset | null = null;
let orbAssetPromise: Promise<ProcessedOrbAsset> | null = null;

function processOrbBitmap(sourceImg: HTMLImageElement): ProcessedOrbAsset {
  const size = ORB_CANVAS_SIZE;
  const alphaCanvas = document.createElement('canvas');
  alphaCanvas.width = size;
  alphaCanvas.height = size;
  const alphaCtx = alphaCanvas.getContext('2d');
  if (!alphaCtx) {
    return { canvas: alphaCanvas, dataUrl: '' };
  }

  alphaCtx.drawImage(sourceImg, 0, 0, size, size);
  const imgData = alphaCtx.getImageData(0, 0, size, size);
  const data = imgData.data;
  const half = size / 2;

  for (let y = 0; y < size; y++) {
    const dy = (y - half) / half;
    for (let x = 0; x < size; x++) {
      const dx = (x - half) / half;
      const dist = Math.hypot(dx, dy);
      const idx = (y * size + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];

      let edgeMask = 1;
      if (dist >= 0.78) {
        edgeMask = 0;
      } else if (dist > 0.68) {
        const t = (dist - 0.68) / (0.78 - 0.68);
        edgeMask = 1 - t * t * (3 - 2 * t);
      }

      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const lum = maxC / 255;
      const cleanLum = lum <= 0.024 ? 0 : (lum - 0.024) / (1 - 0.024);
      const rawAlpha = Math.min(1, Math.pow(cleanLum, 0.72) * 1.2) * edgeMask;

      if (rawAlpha <= 0.01) {
        data[idx + 3] = 0;
      } else {
        const whiteness = maxC > 0 ? Math.pow(minC / maxC, 1.35) : 0;
        const cyanBias =
          maxC > minC ? Math.max(0, Math.min(1, (g - r) / (maxC - minC))) : 0;
        const t = Math.min(1, cleanLum * 0.72 + cyanBias * 0.34);

        let pr: number;
        let pg: number;
        let pb: number;
        if (t < 0.38) {
          const k = t / 0.38;
          pr = 109 + (139 - 109) * k;
          pg = 40 + (92 - 40) * k;
          pb = 217 + (246 - 217) * k;
        } else if (t < 0.72) {
          const k = (t - 0.38) / (0.72 - 0.38);
          pr = 139 + (168 - 139) * k;
          pg = 92 + (85 - 92) * k;
          pb = 246 + (247 - 246) * k;
        } else {
          const k = (t - 0.72) / (1 - 0.72);
          pr = 168 + (192 - 168) * k;
          pg = 85 + (132 - 85) * k;
          pb = 247 + (252 - 247) * k;
        }

        const gain = Math.min(1.16, 0.78 + cleanLum * 0.4);
        const specMix = whiteness * 0.85;
        const outR = pr * gain * (1 - specMix) + 248 * specMix;
        const outG = pg * gain * (1 - specMix) + 242 * specMix;
        const outB = pb * gain * (1 - specMix) + 255 * specMix;

        data[idx] = Math.min(255, Math.round(outR));
        data[idx + 1] = Math.min(255, Math.round(outG));
        data[idx + 2] = Math.min(255, Math.round(outB));
        data[idx + 3] = Math.min(255, Math.round(rawAlpha * 255));
      }
    }
  }

  alphaCtx.putImageData(imgData, 0, 0);
  let dataUrl = '';
  try {
    dataUrl = alphaCanvas.toDataURL('image/png');
  } catch {
    dataUrl = '';
  }
  return { canvas: alphaCanvas, dataUrl };
}

function loadProcessedOrbAsset(): Promise<ProcessedOrbAsset> {
  if (cachedOrbAsset) {
    return Promise.resolve(cachedOrbAsset);
  }
  if (orbAssetPromise) {
    return orbAssetPromise;
  }

  orbAssetPromise = new Promise<ProcessedOrbAsset>((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => {
      try {
        cachedOrbAsset = processOrbBitmap(img);
        resolve(cachedOrbAsset);
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => {
      orbAssetPromise = null;
      reject(new Error('Failed to load orb image asset.'));
    };
    img.src = ORB_IMAGE_SRC;
  });

  return orbAssetPromise;
}

function renderOrbFrame(
  ctx: CanvasRenderingContext2D,
  alphaCanvas: HTMLCanvasElement,
  elapsedMs: number
) {
  const size = ORB_CANVAS_SIZE;
  const half = size / 2;
  const LOOP_MS = 4000;
  const phase = (elapsedMs % LOOP_MS) / LOOP_MS;
  const theta = phase * Math.PI * 2;
  const pulse = 1 + 0.032 * Math.sin(theta);

  ctx.clearRect(0, 0, size, size);

  ctx.save();
  ctx.translate(half, half);
  ctx.scale(pulse, pulse);
  ctx.rotate(theta * 0.25);
  ctx.globalAlpha = 0.76 + 0.24 * Math.cos(theta);
  ctx.drawImage(alphaCanvas, -half, -half, size, size);
  ctx.restore();

  ctx.save();
  ctx.translate(half, half);
  ctx.scale(1 + 0.024 * Math.cos(theta), 1 + 0.024 * Math.cos(theta));
  ctx.rotate((theta - Math.PI * 2) * 0.25);
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 0.4 * (1 - Math.cos(theta)) * 0.5;
  ctx.drawImage(alphaCanvas, -half, -half, size, size);
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.arc(half, half, size * 0.33, 0, Math.PI * 2);
  ctx.clip();

  ctx.save();
  ctx.translate(half, half);
  ctx.rotate(theta);
  ctx.globalCompositeOperation = 'lighter';
  const grad = ctx.createRadialGradient(
    -size * 0.12,
    -size * 0.14,
    size * 0.03,
    0,
    0,
    size * 0.34
  );
  grad.addColorStop(0, 'rgba(192, 132, 252, 0.2)');
  grad.addColorStop(0.5, 'rgba(139, 92, 246, 0.14)');
  grad.addColorStop(1, 'rgba(109, 40, 217, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.34, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const topSpec = ctx.createRadialGradient(
    half,
    size * 0.23,
    2,
    half,
    size * 0.25,
    size * 0.2
  );
  topSpec.addColorStop(
    0,
    `rgba(192, 132, 252, ${0.15 + 0.05 * Math.sin(theta)})`
  );
  topSpec.addColorStop(0.6, 'rgba(168, 85, 247, 0.06)');
  topSpec.addColorStop(1, 'rgba(109, 40, 217, 0)');
  ctx.fillStyle = topSpec;
  ctx.beginPath();
  ctx.arc(half, half, size * 0.34, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.restore();
}

interface ResearchOrbProps {
  reducedMotion?: boolean;
}

export function ResearchOrb({ reducedMotion = false }: ResearchOrbProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [plateSrc, setPlateSrc] = useState<string>(
    () => cachedOrbAsset?.dataUrl || ORB_IMAGE_SRC
  );
  const [canvasReady, setCanvasReady] = useState<boolean>(() =>
    Boolean(cachedOrbAsset)
  );

  useLayoutEffect(() => {
    const asset = cachedOrbAsset;
    const displayCanvas = canvasRef.current;
    if (!asset || !displayCanvas) return;
    if (displayCanvas.width !== ORB_CANVAS_SIZE) {
      displayCanvas.width = ORB_CANVAS_SIZE;
      displayCanvas.height = ORB_CANVAS_SIZE;
    }
    const ctx = displayCanvas.getContext('2d', { alpha: true });
    if (ctx) {
      renderOrbFrame(ctx, asset.canvas, 0);
      setCanvasReady(true);
    }
  }, []);

  useEffect(() => {
    let active = true;
    let rafId: number | null = null;

    const startOrb = async () => {
      try {
        const asset = await loadProcessedOrbAsset();
        if (!active) return;

        if (asset.dataUrl) {
          setPlateSrc(asset.dataUrl);
        }

        const displayCanvas = canvasRef.current;
        if (!displayCanvas) return;

        if (displayCanvas.width !== ORB_CANVAS_SIZE) {
          displayCanvas.width = ORB_CANVAS_SIZE;
          displayCanvas.height = ORB_CANVAS_SIZE;
        }
        const ctx = displayCanvas.getContext('2d', { alpha: true });
        if (!ctx) return;

        // Draw frame 0 synchronously so the orb is visible on the exact mount tick
        renderOrbFrame(ctx, asset.canvas, 0);
        setCanvasReady(true);

        if (reducedMotion) {
          return;
        }

        const startTime = performance.now();
        const tick = (now: number) => {
          if (!active) return;
          renderOrbFrame(ctx, asset.canvas, now - startTime);
          rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
      } catch {
        // Keep base plate visible if processing fails
      }
    };

    void startOrb();

    return () => {
      active = false;
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
      }
    };
  }, [reducedMotion]);

  return (
    <div className="orb-stage" data-anim="orb" aria-hidden="true">
      <img
        className={`orb-plate ${canvasReady && !reducedMotion ? 'is-hidden' : ''}`}
        src={plateSrc}
        alt=""
        referrerPolicy="no-referrer"
      />
      <canvas
        ref={canvasRef}
        className={`orb-video ${canvasReady ? 'is-ready' : ''}`}
      />
    </div>
  );
}
