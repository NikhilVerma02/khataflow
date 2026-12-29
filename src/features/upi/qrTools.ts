import jsQR from 'jsqr';
import { extractUpiFromQrPayload, type ParsedUpiQr } from '../../domain';

const ALLOWED_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_RAW_BYTES = 10 * 1024 * 1024;
const MAX_DATA_URL_LENGTH = 175_000;

interface NativeBarcodeDetector {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
}

type BarcodeDetectorCtor = new (opts?: { formats?: string[] }) => NativeBarcodeDetector;

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not read that image file.'));
    };
    img.src = objectUrl;
  });
}

function validateImageFile(file: File): void {
  if (!ALLOWED_TYPES.has(file.type)) {
    throw new Error('Please choose a PNG, JPG, or WebP screenshot of your UPI QR code.');
  }
  if (file.size > MAX_RAW_BYTES) {
    throw new Error('Image is too large (max 10 MB).');
  }
}

/**
 * Decodes a PhonePe / GPay / Paytm / BHIM receive QR image strictly on-device.
 * Uses native `BarcodeDetector` when available, falling back to open-source `jsQR`.
 */
export async function decodeUpiQrFromFile(file: File): Promise<ParsedUpiQr | null> {
  validateImageFile(file);
  const img = await loadImageElement(file);

  // 1. Try native browser BarcodeDetector (instant on Android Chrome)
  const Ctor = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  if (typeof Ctor === 'function') {
    try {
      const detector = new Ctor({ formats: ['qr_code'] });
      const results = await detector.detect(img);
      for (const item of results) {
        if (item.rawValue) {
          const parsed = extractUpiFromQrPayload(item.rawValue);
          if (parsed) return parsed;
        }
      }
    } catch {
      // Fall through cleanly to jsQR
    }
  }

  // 2. Open-source jsQR fallback (works everywhere including desktop & iOS)
  const maxDim = 1200;
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight, 1));
  const width = Math.max(1, Math.round(img.naturalWidth * scale));
  const height = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.drawImage(img, 0, 0, width, height);
  const imageData = ctx.getImageData(0, 0, width, height);
  const decoded = jsQR(imageData.data, width, height, { inversionAttempts: 'attemptBoth' });
  if (!decoded?.data) return null;
  return extractUpiFromQrPayload(decoded.data);
}

/**
 * Compresses a receive QR image locally into a crisp WebP data URL (≤ ~130 KB)
 * suitable for offline IndexedDB storage and private sync to connected friends.
 */
export async function compressQrImageToDataUrl(file: File): Promise<string> {
  validateImageFile(file);
  const img = await loadImageElement(file);

  const sizes = [600, 480, 380];
  const qualities = [0.78, 0.58, 0.42];

  for (const maxSide of sizes) {
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight, 1));
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Your browser could not compress that image.');

    // Crisp white backdrop so transparent QR PNGs stay scannable in dark mode
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    for (const q of qualities) {
      const webp = canvas.toDataURL('image/webp', q);
      if (webp.startsWith('data:image/webp') && webp.length <= MAX_DATA_URL_LENGTH) {
        return webp;
      }
      const jpeg = canvas.toDataURL('image/jpeg', q);
      if (jpeg.length <= MAX_DATA_URL_LENGTH) {
        return jpeg;
      }
    }
  }

  throw new Error('Could not compress that QR image small enough. Try cropping closer to the QR square.');
}
