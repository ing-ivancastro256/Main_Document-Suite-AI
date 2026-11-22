import { extractDominantColorsFromImageData } from '@/lib/branding/colors-wcag';
import type { DominantColor } from '@/lib/branding/types';

export interface ProcessedImagePayload {
  base64: string;
  mimeType: 'image/jpeg' | 'image/png';
  width: number;
  height: number;
  dominantColors: DominantColor[];
  previewDataUrl: string;
}

const MAX_LONG_SIDE_PX = 1568;
const QUANTIZE_SIDE_PX = 200;

function processCanvasToPayload(
  sourceCanvas: HTMLCanvasElement,
  preferPng: boolean
): ProcessedImagePayload {
  const srcW = sourceCanvas.width;
  const srcH = sourceCanvas.height;
  if (srcW < 1 || srcH < 1) {
    throw new Error('La imagen no tiene dimensiones válidas.');
  }

  // 1. Resize long side to <= 1568px
  const longSide = Math.max(srcW, srcH);
  const scale = longSide > MAX_LONG_SIDE_PX ? MAX_LONG_SIDE_PX / longSide : 1;
  const targetW = Math.max(1, Math.round(srcW * scale));
  const targetH = Math.max(1, Math.round(srcH * scale));

  const outCanvas = document.createElement('canvas');
  outCanvas.width = targetW;
  outCanvas.height = targetH;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) {
    throw new Error('No se pudo inicializar el lienzo para procesar la imagen.');
  }
  outCtx.drawImage(sourceCanvas, 0, 0, targetW, targetH);

  const mimeType: 'image/jpeg' | 'image/png' = preferPng ? 'image/png' : 'image/jpeg';
  const dataUrl =
    mimeType === 'image/png'
      ? outCanvas.toDataURL('image/png')
      : outCanvas.toDataURL('image/jpeg', 0.9);
  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '';
  if (!base64) {
    throw new Error('No se pudo codificar la imagen para enviarla al análisis.');
  }

  // 2. Quantize dominant colors on a ~200px canvas (§5.2)
  const qScale = longSide > QUANTIZE_SIDE_PX ? QUANTIZE_SIDE_PX / longSide : 1;
  const qW = Math.max(1, Math.round(srcW * qScale));
  const qH = Math.max(1, Math.round(srcH * qScale));
  const qCanvas = document.createElement('canvas');
  qCanvas.width = qW;
  qCanvas.height = qH;
  const qCtx = qCanvas.getContext('2d');
  let dominantColors: DominantColor[] = [];
  if (qCtx) {
    qCtx.drawImage(sourceCanvas, 0, 0, qW, qH);
    const imgData = qCtx.getImageData(0, 0, qW, qH);
    dominantColors = extractDominantColorsFromImageData(imgData.data, 8);
  }

  return {
    base64,
    mimeType,
    width: targetW,
    height: targetH,
    dominantColors,
    previewDataUrl: dataUrl,
  };
}

export async function processImageFileForBranding(
  file: File
): Promise<ProcessedImagePayload> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () =>
        reject(
          new Error(
            'La imagen no se pudo leer. Verifica que sea PNG, JPG o WebP válido y vuelve a intentarlo.'
          )
        );
      el.src = objectUrl;
    });

    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h) {
      throw new Error('La imagen parece vacía o dañada. Prueba con otro archivo.');
    }

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('No se pudo crear el contexto gráfico en el navegador.');
    }
    ctx.drawImage(img, 0, 0, w, h);

    const preferPng = file.type === 'image/png' || file.name.toLowerCase().endsWith('.png');
    return processCanvasToPayload(canvas, preferPng);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function processPdfCoverForBranding(
  file: File
): Promise<ProcessedImagePayload> {
  try {
    const pdfjsLib = await import('pdfjs-dist');
    pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

    const buffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buffer) }).promise;
    if (!pdf || pdf.numPages < 1) {
      throw new Error('El PDF no contiene páginas legibles.');
    }

    const page1 = await pdf.getPage(1);
    const baseViewport = page1.getViewport({ scale: 1 });
    const longSide = Math.max(baseViewport.width, baseViewport.height) || 1;
    const scale = Math.min(2.5, Math.max(1, MAX_LONG_SIDE_PX / longSide));
    const renderViewport = page1.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(renderViewport.width));
    canvas.height = Math.max(1, Math.floor(renderViewport.height));

    await page1.render({ canvas, viewport: renderViewport }).promise;
    return processCanvasToPayload(canvas, false);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('PDF')) {
      throw new Error(msg);
    }
    throw new Error(
      'No se pudo renderizar la página 1 del PDF. Prueba subir la portada como imagen PNG o JPG.'
    );
  }
}
