// Routes remote cover art through Netlify Image CDN (resized, WebP, edge
// cached). Only hosts allow-listed here AND in netlify.toml [images]
// remote_images are proxied; anything else (and dev mode) uses the raw URL.
const STATIC_HOSTS = [
  "media.kitsu.app",
  "meo.comick.pictures",
  "fal.media",
  "i.pinimg.com",
  "encrypted-tbn0.gstatic.com",
  "web.archive.org",
  "s4.anilist.co",
  "supabase.neurolearninglabs.com",
];
const PROXIED_HOSTS = new Set(STATIC_HOSTS);
try {
  const h = new URL(import.meta.env.VITE_SUPABASE_URL ?? "").hostname;
  if (h) PROXIED_HOSTS.add(h);
} catch { /* no supabase url configured */ }

export function coverSrc(url: string | null | undefined, width: number): string {
  if (!url) return "/placeholder.svg";
  if (!import.meta.env.PROD || url.startsWith("data:")) return url;
  try {
    if (!PROXIED_HOSTS.has(new URL(url).hostname)) return url;
  } catch {
    return url;
  }
  return `/.netlify/images?url=${encodeURIComponent(url)}&w=${width}&fm=webp&q=75`;
}

export function coverSrcSet(url: string | null | undefined, widths: number[]): string | undefined {
  const first = coverSrc(url, widths[0]);
  if (first === url || first === "/placeholder.svg") return undefined;
  return widths.map((w) => `${coverSrc(url, w)} ${w}w`).join(", ");
}
