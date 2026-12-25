const MAX_DIMENSION = 2048;
const JPEG_QUALITY = 0.85;
const SKIP_BELOW_BYTES = 1.5 * 1024 * 1024;

// ትልቅ ፎቶን ከመስቀል በፊት ማሳነስ (5MB → ~0.5MB) ሰቀላውን ያፈጥናል። GIF (እንቅስቃሴ) እና
// ትንሽ ፎቶ ሳይነካ ይመለሳል። ማንኛውም ስህተት ቢኖር ኦሪጅናሉን ይመልሳል።
// ማስታወሻ፦ እንደገና መሳል የ EXIF ሜታዳታን ያስወግዳል፣ ግን ይህ ጥበቃ አይደለም (ማስወገዱ
// በ server/Cloudflare ይረጋገጣል፣ ማንም client ን ማለፍ ይችላል)።
export async function shrinkImage(file: File): Promise<File> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type))
    return file;

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return file;
  }

  try {
    const scale = Math.min(
      1,
      MAX_DIMENSION / Math.max(bitmap.width, bitmap.height),
    );
    if (scale === 1 && file.size <= SKIP_BELOW_BYTES) return file;

    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

    // PNG/WebP ግልጽነት እንዳይጠፋ በራሳቸው ቅርጸት፣ JPEG በ JPEG
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, file.type, JPEG_QUALITY),
    );
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name, {
      type: blob.type,
      lastModified: Date.now(),
    });
  } finally {
    bitmap.close();
  }
}
