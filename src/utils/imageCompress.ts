export interface CompressedImageResult {
  dataUrl: string;
  originalKB: number;
  compressedKB: number;
  width: number;
  height: number;
}

/**
 * Compresses storefront camera/gallery images client-side using HTML5 Canvas
 * to max 800px width and 70% JPEG quality (~80-120KB) for weak rural 4G uploads.
 */
export function compressStorefrontPhoto(
  file: File,
  maxWidth = 800,
  quality = 0.7
): Promise<CompressedImageResult> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Unable to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file selected.'));
      img.onload = () => {
        let targetWidth = img.width;
        let targetHeight = img.height;

        if (targetWidth > maxWidth) {
          const ratio = maxWidth / targetWidth;
          targetWidth = maxWidth;
          targetHeight = Math.round(targetHeight * ratio);
        }

        const canvas = document.createElement('canvas');
        canvas.width = targetWidth;
        canvas.height = targetHeight;

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas compression unavailable in this browser.'));
          return;
        }

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, targetWidth, targetHeight);
        ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        const compressedBytes = Math.round((dataUrl.length * 3) / 4);

        resolve({
          dataUrl,
          originalKB: Math.max(1, Math.round(file.size / 1024)),
          compressedKB: Math.max(1, Math.round(compressedBytes / 1024)),
          width: targetWidth,
          height: targetHeight,
        });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
