/**
 * Video URL parsing/validation for YouTube and direct video URLs.
 * Server-side only. Prevents SSRF by restricting hosts/schemes.
 */
import dns from "node:dns/promises";
import net from "node:net";

export type ResolvedVideo =
  | { kind: "youtube"; videoId: string; embedUrl: string; thumbnailUrl: string; sourceUrl: string }
  | { kind: "direct"; mediaUrl: string; sourceUrl: string; mimeHint?: string };

const YT_ID = /^[a-zA-Z0-9_-]{6,20}$/;

export function pickYouTubeId(url: URL): string | null {
  const host = url.hostname.toLowerCase().replace(/^www\./, "").replace(/^m\./, "");
  // youtu.be/<id>
  if (host === "youtu.be") {
    const id = url.pathname.split("/").filter(Boolean)[0] || "";
    return YT_ID.test(id) ? id : null;
  }
  if (host === "youtube.com" || host === "youtube-nocookie.com") {
    // /watch?v=<id>
    const v = url.searchParams.get("v");
    if (v && YT_ID.test(v)) return v;
    // /shorts/<id>, /embed/<id>, /v/<id>, /live/<id>
    const m = url.pathname.match(/^\/(?:shorts|embed|v|live)\/([a-zA-Z0-9_-]{6,20})/);
    if (m) return m[1];
  }
  return null;
}

function isPrivateIp(ip: string): boolean {
  const kind = net.isIP(ip);
  if (kind === 4) {
    const parts = ip.split(".").map((n) => Number(n));
    const [a, b] = parts;
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a === 192 && b === 0 && parts[2] === 0) return true;
    if (a >= 224) return true; // multicast/reserved
    return false;
  }
  if (kind === 6) {
    const n = ip.toLowerCase();
    if (n === "::1" || n === "::") return true;
    if (n.startsWith("fc") || n.startsWith("fd")) return true; // ULA
    if (n.startsWith("fe80")) return true; // link-local
    if (n.startsWith("::ffff:")) return isPrivateIp(n.slice(7));
    return false;
  }
  return false;
}

async function assertSafeRemoteUrl(raw: string): Promise<URL> {
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error("Enter a valid URL."); }
  if (!["https:", "http:"].includes(url.protocol)) throw new Error("Only http/https URLs are allowed.");
  const host = url.hostname.toLowerCase();
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("This URL host is not allowed.");
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new Error("This URL host is not allowed.");
    return url;
  }
  // Resolve DNS to block private addresses (SSRF protection).
  try {
    const results = await dns.lookup(host, { all: true, verbatim: true });
    if (!results.length) throw new Error("Could not resolve the URL host.");
    for (const r of results) {
      if (isPrivateIp(r.address)) throw new Error("This URL host is not allowed.");
    }
  } catch (e) {
    if (e instanceof Error && e.message === "This URL host is not allowed.") throw e;
    // DNS failure: be conservative and reject.
    throw new Error("Could not verify the URL host. Check the URL and try again.");
  }
  return url;
}

const DIRECT_VIDEO_EXT = /\.(mp4|m4v|webm|ogv|mov)(\?|#|$)/i;
const DIRECT_VIDEO_MIME = /^video\/(mp4|webm|ogg|quicktime|x-m4v)(;|$)/i;

export async function resolveVideoUrl(input: string): Promise<ResolvedVideo> {
  const raw = String(input || "").trim();
  if (!raw) throw new Error("Paste a video URL.");
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error("Enter a valid video URL."); }
  if (!["https:", "http:"].includes(url.protocol)) throw new Error("Only http/https URLs are allowed.");

  const ytId = pickYouTubeId(url);
  if (ytId) {
    return {
      kind: "youtube",
      videoId: ytId,
      embedUrl: `https://www.youtube.com/embed/${ytId}`,
      thumbnailUrl: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
      sourceUrl: `https://www.youtube.com/watch?v=${ytId}`,
    };
  }

  // Direct/other URL: SSRF guard then HEAD check when possible.
  const safe = await assertSafeRemoteUrl(raw);
  const href = safe.toString();
  const looksLikeVideo = DIRECT_VIDEO_EXT.test(safe.pathname + safe.search);

  // Try a HEAD request to confirm it's reachable and (when possible) a video.
  let mimeHint: string | undefined;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(href, { method: "HEAD", redirect: "manual", signal: controller.signal, headers: { "user-agent": "GadMediaHouse/1.0 (+video-url-check)" } });
    clearTimeout(timer);
    const ct = (res.headers.get("content-type") || "").toLowerCase();
    if (ct) mimeHint = ct.split(";")[0].trim();
    // If server gives us a clear content-type, enforce it.
    if (ct && !DIRECT_VIDEO_MIME.test(ct) && !ct.startsWith("application/octet-stream")) {
      // Some servers misreport; if URL has a video extension allow it, otherwise reject.
      if (!looksLikeVideo) {
        throw new Error("This URL does not appear to be a direct video file. Use a YouTube link or a direct .mp4/.webm URL.");
      }
    }
    // Redirects to private hosts are risky; we disallow redirects for safety.
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (loc) {
        // Validate redirect target too.
        await assertSafeRemoteUrl(new URL(loc, safe).toString());
        // Allow single redirect only by returning the target as the media URL.
        const target = new URL(loc, safe).toString();
        if (!DIRECT_VIDEO_EXT.test(new URL(target).pathname) && !looksLikeVideo) {
          throw new Error("This URL redirects to a non-video location. Use a direct video URL.");
        }
        return { kind: "direct", mediaUrl: target, sourceUrl: raw, mimeHint };
      }
    }
    if (res.status >= 400 && res.status !== 405) {
      // 405 Method Not Allowed - some hosts block HEAD; allow if extension looks like video.
      if (!looksLikeVideo) throw new Error("Could not access this video URL (server returned an error).");
    }
  } catch (e) {
    if (e instanceof Error && /not appear|not allowed|Could not access|redirects/i.test(e.message)) throw e;
    // Network/timeout: allow only when extension clearly indicates a direct video.
    if (!looksLikeVideo) {
      throw new Error("Could not verify this URL. Use a direct .mp4/.webm URL or a YouTube link.");
    }
  }

  if (!looksLikeVideo && !mimeHint?.startsWith("video/")) {
    throw new Error("Unsupported video URL. Use a YouTube link or a direct .mp4/.webm video URL.");
  }

  return { kind: "direct", mediaUrl: href, sourceUrl: raw, mimeHint };
}

/** Cheap shape check used when persisting a URL that was already resolved. */
export function isRecognizedVideoUrl(raw: string): boolean {
  try {
    const url = new URL(String(raw || "").trim());
    if (!["https:", "http:"].includes(url.protocol)) return false;
    if (pickYouTubeId(url)) return true;
    return DIRECT_VIDEO_EXT.test(url.pathname + url.search);
  } catch {
    return false;
  }
}

export function youtubeEmbedUrl(videoId: string): string {
  return `https://www.youtube.com/embed/${encodeURIComponent(videoId)}`;
}

export function youtubeThumbUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`;
}
