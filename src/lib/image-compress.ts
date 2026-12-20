export interface CompressAttempt {
  side: number;
  quality: number;
}

// መልዕክት ፎቶ (ከገደቡ እስኪገባ ድረስ እስከ ሦስት ሙከራ)
export const MEDIA_ATTEMPTS: CompressAttempt[] = [
  { side: 1600, quality: 0.8 },
  { side: 1280, quality: 0.65 },
  { side: 900, quality: 0.5 },
];
// avatar ትንሽ ስለሚታይ ይበልጥ ይጨመቃል (ለ ደካማ ኔትወርክ ፈጣን ስቀላ)
export const AVATAR_ATTEMPTS: CompressAttempt[] = [
  { side: 512, quality: 0.85 },
  { side: 384, quality: 0.7 },
];

const MAX_SOURCE_BYTES = 30 * 1024 * 1024;
// backend የፎቶ ገደብ 5MB ነው
const MAX_OUTPUT_BYTES = 4 * 1024 * 1024;

function canvasToBlob(
  canvas: HTMLCanvasElement,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", quality),
  );
}

// ፎቶውን በ browser ውስጥ ወደ JPEG ይጨምቃል (ግልጽ ጀርባ ነጭ ይሆናል)
export async function compressImage(
  file: File,
  attempts: CompressAttempt[] = MEDIA_ATTEMPTS,
): Promise<Blob> {
  if (file.size > MAX_SOURCE_BYTES) {
    throw new Error("This image is too large.");
  }
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("Couldn't read this image.");
  }
  try {
    for (const { side, quality } of attempts) {
      const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
      const width = Math.max(1, Math.round(bitmap.width * scale));
      const height = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Image processing is not available.");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(bitmap, 0, 0, width, height);
      const blob = await canvasToBlob(canvas, quality);
      if (blob && blob.size <= MAX_OUTPUT_BYTES) return blob;
    }
    throw new Error("This image is too large even after compression.");
  } finally {
    bitmap.close();
  }
}
