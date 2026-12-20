// የ API origin (ለምሳሌ http://localhost:3000)። /files ከ API root ይቀርባል
const rawApiUrl = import.meta.env.VITE_API_URL as string | undefined;
const API_ORIGIN = rawApiUrl ? new URL(rawApiUrl).origin : "";

// Upload service የሚመልሰው ቅርጽ ብቻ። ሌላ ማንኛውም መንገድ (// ፣ /.. ፣ javascript: ወዘተ)
// ወደ API origin አይቀጠልም
const UPLOADED_PATH_RE =
  /^\/files\/(?:image|video)\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.[a-z0-9]{2,5}$/i;

// ከ backend የመጣ ሚዲያ/avatar URL ን ለ <img>/<video> ተስማሚ ያደርጋል።
// - የተሰቀለ ፋይል (/files/…)  → API origin ይጨመርበታል
// - ሙሉ https:// URL           → እንዳለ ያልፋል (የነባር ዳታ እና የወደፊት S3/CDN)
// - ሌላ ሁሉ                    → ባዶ (አይታይም)
export function resolveMediaUrl(url: string | null | undefined): string {
  if (!url) return "";
  if (UPLOADED_PATH_RE.test(url)) return `${API_ORIGIN}${url}`;
  if (url.startsWith("https://")) return url;
  return "";
}
