/**
 * GadMediaHouse - shared client types and API helpers.
 */

export type Role = "OWNER" | "VISITOR";
export type MediaType = "VIDEO" | "HIGHLIGHT" | "DOCUMENTARY" | "AUDIO" | "IMAGE";
export type PublishStatus = "DRAFT" | "PUBLISHED" | "SCHEDULED" | "ARCHIVED";
export type ProcessingStatus = "PENDING" | "PROCESSING" | "READY" | "FAILED";
export type RequestStatus = "PENDING" | "APPROVED" | "REJECTED" | "EXPIRED";

/** A Google-Docs-style font picker. `google` fonts are loaded on demand. */
export const PORTFOLIO_FONT_OPTIONS = [
  { label: "Inter", stack: "'Inter', 'Segoe UI', Arial, sans-serif", google: true },
  { label: "Roboto", stack: "'Roboto', Arial, sans-serif", google: true },
  { label: "Open Sans", stack: "'Open Sans', Arial, sans-serif", google: true },
  { label: "Lato", stack: "'Lato', Arial, sans-serif", google: true },
  { label: "Montserrat", stack: "'Montserrat', Arial, sans-serif", google: true },
  { label: "Source Sans 3", stack: "'Source Sans 3', Arial, sans-serif", google: true },
  { label: "Noto Sans", stack: "'Noto Sans', Arial, sans-serif", google: true },
  { label: "DM Sans", stack: "'DM Sans', Arial, sans-serif", google: true },
  { label: "Manrope", stack: "'Manrope', Arial, sans-serif", google: true },
  { label: "Outfit", stack: "'Outfit', Arial, sans-serif", google: true },
  { label: "Work Sans", stack: "'Work Sans', Arial, sans-serif", google: true },
  { label: "Rubik", stack: "'Rubik', Arial, sans-serif", google: true },
  { label: "Nunito", stack: "'Nunito', Arial, sans-serif", google: true },
  { label: "Poppins", stack: "'Poppins', Arial, sans-serif", google: true },
  { label: "Raleway", stack: "'Raleway', Arial, sans-serif", google: true },
  { label: "Ubuntu", stack: "'Ubuntu', Arial, sans-serif", google: true },
  { label: "Cantarell", stack: "'Cantarell', Arial, sans-serif", google: true },
  { label: "Arial", stack: "Arial, Helvetica, sans-serif", google: false },
  { label: "Arial Black", stack: "'Arial Black', Arial, sans-serif", google: false },
  { label: "Helvetica Neue", stack: "'Helvetica Neue', Arial, sans-serif", google: false },
  { label: "Verdana", stack: "Verdana, Geneva, sans-serif", google: false },
  { label: "Tahoma", stack: "Tahoma, Geneva, sans-serif", google: false },
  { label: "Trebuchet MS", stack: "'Trebuchet MS', Arial, sans-serif", google: false },
  { label: "Calibri", stack: "Calibri, Arial, sans-serif", google: false },
  { label: "Cambria", stack: "Cambria, Georgia, serif", google: false },
  { label: "Garamond", stack: "Garamond, Georgia, serif", google: false },
  { label: "Book Antiqua", stack: "'Book Antiqua', Palatino, serif", google: false },
  { label: "Palatino Linotype", stack: "'Palatino Linotype', Palatino, serif", google: false },
  { label: "Georgia", stack: "Georgia, 'Times New Roman', serif", google: false },
  { label: "Times New Roman", stack: "'Times New Roman', Times, serif", google: false },
  { label: "Playfair Display", stack: "'Playfair Display', Georgia, serif", google: true },
  { label: "Merriweather", stack: "'Merriweather', Georgia, serif", google: true },
  { label: "Lora", stack: "'Lora', Georgia, serif", google: true },
  { label: "Libre Baskerville", stack: "'Libre Baskerville', Georgia, serif", google: true },
  { label: "Crimson Text", stack: "'Crimson Text', Georgia, serif", google: true },
  { label: "Cormorant Garamond", stack: "'Cormorant Garamond', Georgia, serif", google: true },
  { label: "Oswald", stack: "'Oswald', 'Arial Narrow', sans-serif", google: true },
  { label: "Bebas Neue", stack: "'Bebas Neue', Impact, sans-serif", google: true },
  { label: "Anton", stack: "'Anton', Impact, sans-serif", google: true },
  { label: "Cabin", stack: "'Cabin', Arial, sans-serif", google: true },
  { label: "Bitter", stack: "'Bitter', Georgia, serif", google: true },
  { label: "Space Grotesk", stack: "'Space Grotesk', Arial, sans-serif", google: true },
  { label: "Sora", stack: "'Sora', Arial, sans-serif", google: true },
  { label: "Pacifico", stack: "'Pacifico', cursive", google: true },
  { label: "Lobster", stack: "'Lobster', cursive", google: true },
  { label: "Caveat", stack: "'Caveat', cursive", google: true },
  { label: "Dancing Script", stack: "'Dancing Script', cursive", google: true },
  { label: "Comic Sans MS", stack: "'Comic Sans MS', cursive", google: false },
  { label: "Impact", stack: "Impact, 'Arial Black', sans-serif", google: false },
  { label: "Courier New", stack: "'Courier New', Courier, monospace", google: false },
  { label: "Consolas", stack: "Consolas, 'Courier New', monospace", google: false },
  { label: "Lucida Console", stack: "'Lucida Console', Monaco, monospace", google: false },
] as const;

export function normalizeFontChoice(value: string): string {
  const match = PORTFOLIO_FONT_OPTIONS.find((option) => option.label === value || option.stack === value);
  return match ? match.stack : value;
}

function firstFontFamily(stack: string): string {
  const quoted = stack.match(/["']([^"']+)["']/);
  if (quoted) return quoted[1];
  return stack.split(",")[0].trim().replace(/^["']|["']$/g, "");
}

/** Returns the Google Fonts stylesheet URL for a saved CSS font stack, if any. */
export function googleFontUrlFor(stack: string): string | null {
  const family = firstFontFamily(stack || "");
  if (!family) return null;
  const option = PORTFOLIO_FONT_OPTIONS.find((item) => item.label === family || item.stack === stack);
  if (option && !option.google) return null;
  return `https://fonts.googleapis.com/css2?family=${family.replace(/\s+/g, "+")}&display=swap`;
}

export type UserPublic = {
  id: string;
  email: string;
  name: string | null;
  role: Role;
  emailVerified: boolean;
  personalizationOptOut: boolean;
};

export type ThemeConfig = {
  navLogo: string;
  navLogoWidth: number;
  navLogoHeight: number;
  homepageLogo: string;
  homepageLogoWidth: number;
  homepageLogoHeight: number;
  homepageLogoMode: "front" | "behind" | "nav";
  homepageLogoPosition: "left" | "center" | "right";
  homepageLogoPositionX: number;
  homepageLogoPositionY: number;
  homepageLogoOpacity: number;
  homepageHeroBackground: string;
  homepageHeroText: string;
  homepageHeroTextAlign: "left" | "center" | "right";
  homepageHeroBackgroundOpacity: number;
  homepageHeroImagePosition: "left" | "center" | "right";
  homepageHeroImageDisplay: "cover" | "contain";
  homepageSpacing: number;
  mode: "dark" | "light" | "auto";
  bg: string;
  sidebarBg: string;
  cardBg: string;
  inputBg: string;
  border: string;
  text: string;
  muted: string;
  heading: string;
  link: string;
  textColor: string;
  mutedTextColor: string;
  scrollbarColor: string;
  accent: string;
  buttonBg: string;
  buttonText: string;
  portfolioButtonBorder: string;
  portfolioButtonFont: string;
  portfolioHeadingFont: string;
  portfolioBodyFont: string;
  glowColor: string;
  glowIntensity: number;
  radius: number;
  fontHeading: string;
  fontBody: string;
  trailEnabled: boolean;
  trailColor: string;
  trailLength: number;
  trailSpeed: number;
  trailOpacity: number;
  marqueeEnabled: boolean;
  marqueeText: string;
  marqueeImage: string;
  marqueeFont: string;
  marqueeDirection: "left" | "right";
  marqueeSpeed: number;
  marqueeBg: string;
  marqueeTextColor: string;
  buttonRadius: number;
  buttonStyle: "solid" | "outline" | "soft";
  portfolioAnimations: boolean;
  portfolioAnimationStyle: "fade" | "slide" | "zoom";
  portfolioAnimationSpeed: "slow" | "normal" | "fast";
  portfolioAnimationDirection: "up" | "down" | "left" | "right";
  portfolioAnimationTrigger: "scroll" | "load";
  portfolioAnimatedSections: string[];
  portfolioAnimImages: boolean;
  portfolioAnimVideos: boolean;
};

export type MediaSourceType = "upload" | "vercel_blob" | "cloudflare_r2" | "youtube_embed" | "direct_url";

export type Production = {
  id: string;
  slug: string;
  type: MediaType;
  title: string;
  description: string;
  category: string;
  thumbnailUrl: string | null;
  mediaUrl: string | null;
  storageKey?: string | null;
  sourceType?: MediaSourceType | string | null;
  sourceUrl?: string | null;
  externalId?: string | null;
  artist: string | null;
  captionsUrl: string | null;
  duration: number | null;
  publishedAt: string | null;
  viewCount: number;
  likeCount: number;
  commentCount: number;
  featured: boolean;
  docLength: string | null;
  downloadAllowed: boolean;
  inMusicLibrary: boolean;
  isDefaultTrack: boolean;
};

export type OwnerProduction = Production & {
  status: PublishStatus;
  processing: ProcessingStatus;
  storageKey: string | null;
  scheduledAt: string | null;
  sortOrder: number;
  collection: string | null;
  collectionOrder: number;
  createdAt: string;
  updatedAt: string;
  sourceType?: MediaSourceType | string | null;
  sourceUrl?: string | null;
  externalId?: string | null;
  parts?: Part[];
  chapters?: Chapter[];
};

export type Part = {
  id: string;
  productionId: string;
  title: string;
  description: string;
  mediaUrl: string | null;
  thumbnailUrl: string | null;
  duration: number | null;
  order: number;
};

export type Chapter = {
  id: string;
  productionId: string;
  title: string;
  startSeconds: number;
  order: number;
};

export type CommentItem = {
  id: string;
  body: string;
  createdAt: string;
  status: "VISIBLE" | "HIDDEN";
  user: { id: string; name: string | null };
  production?: { id: string; title: string; slug: string } | null;
};

export type DownloadItem = {
  id: string;
  email: string;
  status: RequestStatus;
  requestedAt: string;
  decidedAt: string | null;
  tokenExpiresAt: string | null;
  downloadCount: number;
  downloadUrl?: string | null;
  production: { id: string; title: string; slug: string; type: MediaType; thumbnailUrl: string | null };
  user?: { id: string; email: string; name: string | null } | null;
};

export type NotificationItem = {
  id: string;
  type: string;
  title: string;
  body: string;
  link: string | null;
  read: boolean;
  createdAt: string;
};

export type RecSection = {
  key: string;
  title: string;
  reason: string;
  items: Production[];
};

export type PortfolioSectionData = {
  id: string;
  kind: string;
  title: string;
  content: Record<string, unknown>;
  draftContent: Record<string, unknown> | null;
  published: boolean;
  visible: boolean;
  order: number;
};

export type CommentResult = { items: CommentItem[]; total: number };

export type ListResult<T> = { items: T[]; nextCursor: string | null; total: number };

export type ApiError = Error & { status?: number; network?: boolean; transient?: boolean };

const NETWORK_MESSAGE = "Can't reach the server. Check your connection and try again.";

function offlineError(): ApiError {
  const error: ApiError = new Error(NETWORK_MESSAGE);
  error.network = true;
  error.transient = true;
  return error;
}

function timeoutError(): ApiError {
  const error: ApiError = new Error("The server took too long to respond. Try again.");
  error.network = true;
  error.transient = true;
  return error;
}

async function requestOnce<T>(path: string, init: RequestInit | undefined, timeoutMs: number): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const controller = new AbortController();
  const external = init?.signal;
  const onAbort = () => controller.abort();
  if (external) {
    if (external.aborted) controller.abort();
    else external.addEventListener("abort", onAbort);
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetch(path, { ...init, headers, credentials: "same-origin", signal: controller.signal });
  } catch (caught) {
    if (external?.aborted) throw caught;
    if (controller.signal.aborted) throw timeoutError();
    if (caught instanceof TypeError) throw offlineError();
    throw caught;
  } finally {
    clearTimeout(timer);
    external?.removeEventListener("abort", onAbort);
  }

  let payload: unknown = null;
  const text = await response.text();
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = { error: text.slice(0, 300) };
    }
  }
  if (!response.ok) {
    const message =
      payload && typeof payload === "object" && "error" in payload
        ? String((payload as { error: unknown }).error)
        : response.status >= 500
          ? "The server had a problem. Please try again."
          : `Request failed (${response.status})`;
    const error: ApiError = new Error(message);
    error.status = response.status;
    error.transient = response.status === 502 || response.status === 503 || response.status === 504;
    throw error;
  }
  return payload as T;
}

/**
 * API helper with safe retries for reads. Network blips and gateway timeouts
 * are retried for GET/HEAD only, so a mutation is never sent twice. Failures
 * surface as short human messages instead of the raw "Failed to fetch".
 */
export async function api<T = unknown>(path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method || "GET").toUpperCase();
  const safeToRetry = method === "GET" || method === "HEAD";
  const attempts = safeToRetry ? 3 : 1;
  const timeoutMs = safeToRetry ? 25_000 : 45_000;
  let lastError: unknown = offlineError();

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await requestOnce<T>(path, init, timeoutMs);
    } catch (caught) {
      lastError = caught;
      const error = caught as ApiError;
      const transient = Boolean(error?.network || error?.transient);
      if (!safeToRetry || !transient || attempt === attempts - 1) break;
      await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
    }
  }
  throw lastError;
}

export function fmtDate(value?: string | null): string {
  if (!value) return "Unpublished";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown";
  return date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export function fmtDateTime(value?: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function fmtDuration(seconds?: number | null): string {
  if (!seconds || seconds <= 0) return "";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function fmtCount(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1).replace(/\.0$/, "")}K`;
  return String(value);
}

export function cx(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(" ");
}

export function typeLabel(type: MediaType): string {
  return ({ VIDEO: "Video", HIGHLIGHT: "Event Highlight", DOCUMENTARY: "Documentary", AUDIO: "Audio", IMAGE: "The Visual Experience" } as const)[type];
}

export function watchUrl(item: { id: string }): string {
  return `/watch/${item.id}`;
}

export type UploadKind = "video" | "image" | "audio" | "document";
export type StorageProviderChoice = "auto" | "vercel_blob" | "cloudflare_r2" | "local";
/** Where the browser actually sends the bytes. */
export type StorageTarget = "blob" | "local" | "r2";
export type UploadProgressInfo = {
  percent: number;
  loaded: number;
  total: number;
  bytesPerSecond: number;
  etaSeconds: number | null;
};
export type UploadProgress = (info: UploadProgressInfo) => void;
export type UploadOptions = {
  signal?: AbortSignal;
  onResume?: (completedChunks: number, totalChunks: number) => void;
};

// 4 MB pieces keep each request short enough that a dropped connection only
// costs one small part. Up to three parts travel at the same time, which is
// dramatically faster than a single sequential stream without flooding a
// local Node process.
const LOCAL_CHUNK_BYTES = 4 * 1024 * 1024;
const LOCAL_CHUNK_CONCURRENCY = 3;
const UPLOAD_RETRIES = 4;

// A finished file is reused for the rest of the session. Re-selecting the same
// photo or clip (for example after a form reset) never creates a second copy in
// storage or sends the same bytes twice.
const uploadCache = new Map<string, Promise<{ url: string; key: string }>>();

/**
 * Stable per-file id. The same file retried after a reload maps to the same
 * server-side chunk directory, so completed parts are skipped instead of
 * being uploaded again.
 */
function uploadIdFor(file: File): string {
  const seed = `${file.name}|${file.size}|${file.lastModified}|${file.type}`;
  let a = 0x811c9dc5;
  let b = 0x1000193;
  for (let index = 0; index < seed.length; index += 1) {
    const code = seed.charCodeAt(index);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b + code, 0x85ebca6b);
  }
  const hex = (value: number) => (value >>> 0).toString(16).padStart(8, "0");
  return `${hex(a)}${hex(b)}`;
}

function abortError(): DOMException {
  return new DOMException("Upload cancelled.", "AbortError");
}

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function withRetry<T>(
  task: () => Promise<T>,
  options: { signal?: AbortSignal; retries?: number; onRetry?: (attempt: number, error: unknown) => void }
): Promise<T> {
  const retries = options.retries ?? UPLOAD_RETRIES;
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (options.signal?.aborted) throw abortError();
    try {
      return await task();
    } catch (error) {
      lastError = error;
      if (isAbortError(error) || options.signal?.aborted) throw error;
      if (attempt === retries) break;
      options.onRetry?.(attempt + 1, error);
      await delay(Math.min(4000, 350 * 2 ** attempt), options.signal);
    }
  }
  throw lastError instanceof Error ? lastError : new Error("The upload was interrupted.");
}

type XhrResult = { status: number; text: string };

function xhrUpload(
  url: string,
  body: Blob,
  headers: Record<string, string>,
  onLoaded: (loaded: number) => void,
  signal?: AbortSignal
): Promise<XhrResult> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.withCredentials = true;
    for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);

    const onAbort = () => xhr.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    const cleanup = () => signal?.removeEventListener("abort", onAbort);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onLoaded(event.loaded);
    };
    xhr.onload = () => {
      cleanup();
      resolve({ status: xhr.status, text: xhr.responseText });
    };
    xhr.onerror = () => {
      cleanup();
      reject(new Error("Network error during upload."));
    };
    xhr.onabort = () => {
      cleanup();
      reject(abortError());
    };
    xhr.ontimeout = () => {
      cleanup();
      reject(new Error("The upload timed out."));
    };
    xhr.send(body);
  });
}

function responseError(text: string, status: number, fallback: string): string {
  try {
    const data = JSON.parse(text) as { error?: string };
    if (data?.error) return data.error;
  } catch {
    // Not JSON.
  }
  return `${fallback} (${status}).`;
}

/** Shared real progress meter: measured bytes, measured speed, measured ETA. */
function progressMeter(total: number, onProgress?: UploadProgress) {
  const started = performance.now();
  let lastAt = started;
  let lastLoaded = 0;
  let smoothed = 0;
  let current = 0;
  let finished = false;

  const emit = (loaded: number) => {
    const clamped = Math.max(0, Math.min(total, loaded));
    current = clamped;
    const now = performance.now();
    const seconds = (now - lastAt) / 1000;
    if (seconds >= 0.12) {
      const instant = Math.max(0, (clamped - lastLoaded) / seconds);
      // Measurement only: pause/backoff lowers the number instead of hiding it.
      smoothed = instant > 0 ? (smoothed > 0 ? smoothed * 0.7 + instant * 0.3 : instant) : smoothed * 0.6;
      lastLoaded = clamped;
      lastAt = now;
    }
    onProgress?.({
      percent: total > 0 ? Math.min(100, Math.round((clamped / total) * 1000) / 10) : 0,
      loaded: clamped,
      total,
      bytesPerSecond: Math.round(smoothed),
      etaSeconds: smoothed > 1024 ? Math.max(1, Math.round((total - clamped) / smoothed)) : null,
    });
  };

  const heartbeat = setInterval(() => {
    if (!finished) emit(current);
  }, 500);

  return {
    update: emit,
    done: () => {
      finished = true;
      clearInterval(heartbeat);
      emit(total);
    },
    stop: () => {
      finished = true;
      clearInterval(heartbeat);
    },
  };
}

/** Server-side completed chunk list (used to resume interrupted uploads). */
async function receivedChunks(uploadId: string, totalChunks: number, signal?: AbortSignal): Promise<Set<number>> {
  try {
    const response = await fetch(
      `/api/upload/status?uploadId=${encodeURIComponent(uploadId)}&chunks=${totalChunks}`,
      { credentials: "same-origin", signal }
    );
    if (!response.ok) return new Set();
    const data = (await response.json()) as { completed?: number[] };
    return new Set((data.completed || []).filter((index) => Number.isInteger(index)));
  } catch {
    return new Set();
  }
}

/**
 * Upload via Vercel Blob client uploads (large, resumable, direct) when object
 * storage is configured, otherwise stream to local disk. Local files larger
 * than one chunk are sent as parallel, retryable, resumable pieces so a long
 * video never depends on one fragile request.
 */
export async function uploadFileToR2(
  file: File,
  kind: UploadKind,
  onProgress?: UploadProgress,
  options: UploadOptions = {}
): Promise<{ url: string; key: string; provider: "cloudflare_r2" }> {
  const cacheKey = `r2|${kind}|${file.name}|${file.size}|${file.lastModified}|${file.type}`;
  const cached = uploadCache.get(cacheKey);
  if (cached) {
    if (options.signal?.aborted) throw abortError();
    const result = await cached;
    onProgress?.({ percent: 100, loaded: file.size, total: file.size, bytesPerSecond: 0, etaSeconds: 0 });
    return { ...result, provider: "cloudflare_r2" };
  }

  const task = (async () => {
    const meter = progressMeter(file.size, onProgress);
    let multipart: { key: string; uploadId: string } | null = null;
    try {
      // Small files: single presigned PUT
      const SIMPLE_LIMIT = 8 * 1024 * 1024; // 8MB
      if (file.size <= SIMPLE_LIMIT) {
        const presign = await api<{ url: string; key: string; publicUrl: string }>("/api/r2/presign", {
          method: "POST",
          body: JSON.stringify({ name: file.name, type: file.type || "application/octet-stream", kind, size: file.size }),
        });
        await withRetry(async () => {
          const res = await xhrUpload(presign.url, file, { "Content-Type": file.type || "application/octet-stream" }, (loaded) => meter.update(loaded), options.signal);
          if (res.status < 200 || res.status >= 300) throw new Error(`R2 upload failed (${res.status}).`);
        }, { signal: options.signal });
        meter.done();
        return { url: presign.publicUrl, key: presign.key };
      }

      // Large files: multipart upload via presigned part URLs
      const created = await api<{ uploadId: string; key: string }>("/api/r2/multipart/create", {
        method: "POST",
        body: JSON.stringify({ name: file.name, type: file.type || "application/octet-stream", kind, size: file.size }),
      });
      multipart = { key: created.key, uploadId: created.uploadId };
      const MIN_PART = 10 * 1024 * 1024; // 10MB (S3 minimum is 5MB except last)
      // Keep within the 10,000-part provider limit even for very large files.
      const PART_SIZE = Math.max(MIN_PART, Math.ceil(file.size / 10000 / MIN_PART) * MIN_PART);
      const totalParts = Math.ceil(file.size / PART_SIZE);
      const partEtags: Array<{ ETag: string; PartNumber: number }> = [];
      const loadedByPart = new Map<number, number>();
      let loadedTotal = 0;

      const uploadPart = async (partNumber: number) => {
        const start = (partNumber - 1) * PART_SIZE;
        const end = Math.min(file.size, start + PART_SIZE);
        const blob = file.slice(start, end);
        const signed = await api<{ url: string }>("/api/r2/multipart/sign", {
          method: "POST",
          body: JSON.stringify({ key: created.key, uploadId: created.uploadId, partNumber }),
        });
        await withRetry(async () => {
          const res = await new Promise<{ status: number; etag: string }>((resolve, reject) => {
            if (options.signal?.aborted) { reject(abortError()); return; }
            const xhr = new XMLHttpRequest();
            xhr.open("PUT", signed.url);
            const onAbort = () => xhr.abort();
            options.signal?.addEventListener("abort", onAbort, { once: true });
            const cleanup = () => options.signal?.removeEventListener("abort", onAbort);
            xhr.upload.onprogress = (e) => {
              if (e.lengthComputable) {
                loadedByPart.set(partNumber, Math.min(e.loaded, blob.size));
                meter.update([...loadedByPart.values()].reduce((s,v)=>s+v,0));
              }
            };
            xhr.onload = () => { cleanup(); const etag = (xhr.getResponseHeader("ETag") || xhr.getResponseHeader("etag") || "").replace(/"/g, ""); resolve({ status: xhr.status, etag }); };
            xhr.onerror = () => { cleanup(); reject(new Error("Network error during R2 upload.")); };
            xhr.onabort = () => { cleanup(); reject(abortError()); };
            xhr.send(blob);
          });
          if (res.status < 200 || res.status >= 300) throw new Error(`R2 part upload failed (${res.status}).`);
          if (!res.etag) throw new Error("R2 did not return a part ETag. Ensure the R2 bucket CORS exposes ETag.");
          partEtags.push({ ETag: res.etag, PartNumber: partNumber });
          loadedByPart.set(partNumber, blob.size);
          meter.update([...loadedByPart.values()].reduce((s,v)=>s+v,0));
        }, { signal: options.signal, retries: UPLOAD_RETRIES });
      };

      const CONCURRENCY = 3;
      let cursor = 1;
      const worker = async () => { while (cursor <= totalParts) { const n = cursor++; await uploadPart(n); } };
      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, totalParts) }, () => worker()));

      const completed = await api<{ url: string; key: string }>("/api/r2/multipart/complete", {
        method: "POST",
        body: JSON.stringify({ key: created.key, uploadId: created.uploadId, parts: partEtags }),
      });
      multipart = null;
      meter.done();
      return { url: completed.url, key: completed.key };
    } catch (error) {
      meter.stop();
      if (multipart) {
        // Best effort: release reserved parts so a failed/cancelled large upload
        // does not leave an incomplete multipart upload in the bucket.
        void api("/api/r2/multipart/abort", {
          method: "POST",
          body: JSON.stringify(multipart),
        }).catch(() => undefined);
      }
      throw error;
    }
  })();

  uploadCache.set(cacheKey, task);
  try {
    return { ...(await task), provider: "cloudflare_r2" };
  } catch (error) {
    uploadCache.delete(cacheKey);
    throw error;
  }
}

export async function uploadFile(
  file: File,
  kind: UploadKind,
  storage: StorageTarget,
  onProgress?: UploadProgress,
  options: UploadOptions = {}
): Promise<{ url: string; key: string; provider?: "vercel_blob" | "cloudflare_r2" | "local" }> {
  if (storage === "r2") {
    const result = await uploadFileToR2(file, kind, onProgress, options);
    return { url: result.url, key: result.key, provider: "cloudflare_r2" };
  }
  const cacheKey = `${storage}|${kind}|${file.name}|${file.size}|${file.lastModified}|${file.type}`;
  const cached = uploadCache.get(cacheKey);
  if (cached) {
    if (options.signal?.aborted) throw abortError();
    const result = await cached;
    onProgress?.({ percent: 100, loaded: file.size, total: file.size, bytesPerSecond: 0, etaSeconds: 0 });
    return result;
  }
  const task = performUpload(file, kind, storage, onProgress, options);
  uploadCache.set(cacheKey, task);
  try {
    return await task;
  } catch (error) {
    uploadCache.delete(cacheKey);
    throw error;
  }
}

async function performUpload(
  file: File,
  kind: UploadKind,
  storage: "blob" | "local",
  onProgress?: UploadProgress,
  options: UploadOptions = {}
): Promise<{ url: string; key: string; provider: "vercel_blob" | "local" }> {
  const meter = progressMeter(file.size, onProgress);
  try {
    if (storage === "blob") {
      const { upload } = await import("@vercel/blob/client");
      const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "-");
      const blob = await upload(`${kind}s/${Date.now()}-${safe}`, file, {
        access: "public",
        handleUploadUrl: "/api/blob",
        clientPayload: JSON.stringify({ kind }),
        // Chunked, resumable upload: movies of tens of gigabytes go straight to
        // Blob storage instead of through a serverless function body limit.
        multipart: true,
        abortSignal: options.signal,
        onUploadProgress: (event) => {
          const loaded = typeof event.loaded === "number" ? event.loaded : (event.percentage / 100) * file.size;
          meter.update(loaded);
        },
      });
      meter.done();
      return { url: blob.url, key: blob.pathname, provider: "vercel_blob" };
    }

    if (file.size <= LOCAL_CHUNK_BYTES) {
      const params = new URLSearchParams({ kind });
      let completed: XhrResult | null = null;
      await withRetry(async () => {
        completed = await xhrUpload(
          `/api/upload?${params.toString()}`,
          file,
          {
            "x-file-name": encodeURIComponent(file.name),
            "x-file-type": file.type || "application/octet-stream",
          },
          (loaded) => meter.update(loaded),
          options.signal
        );
        if (completed.status >= 500) throw new Error(`Upload failed (${completed.status}).`);
      }, { signal: options.signal });
      const result = completed as XhrResult | null;
      if (!result || result.status < 200 || result.status >= 300) {
        throw new Error(responseError(result?.text || "", result?.status || 0, "Upload failed"));
      }
      const data = (() => {
        try {
          return JSON.parse(result.text) as { url?: string; key?: string };
        } catch {
          return null;
        }
      })();
      if (!data?.url || !data?.key) throw new Error("Upload failed.");
      meter.done();
      return { url: data.url, key: data.key, provider: "local" };
    }

    const uploadId = uploadIdFor(file);
    const totalChunks = Math.ceil(file.size / LOCAL_CHUNK_BYTES);
    const completed = await receivedChunks(uploadId, totalChunks, options.signal);
    options.onResume?.(completed.size, totalChunks);

    const loadedByChunk = new Map<number, number>();
    let loadedTotal = 0;
    for (const index of completed) {
      const size = Math.min(LOCAL_CHUNK_BYTES, file.size - index * LOCAL_CHUNK_BYTES);
      loadedByChunk.set(index, size);
      loadedTotal += size;
    }
    meter.update(loadedTotal);

    const missing: number[] = [];
    for (let index = 0; index < totalChunks; index += 1) {
      if (!completed.has(index)) missing.push(index);
    }

    let cursor = 0;
    let failed = false;
    const worker = async () => {
      while (!failed && cursor < missing.length) {
        const index = missing[cursor];
        cursor += 1;
        const start = index * LOCAL_CHUNK_BYTES;
        const end = Math.min(file.size, start + LOCAL_CHUNK_BYTES);
        const chunk = file.slice(start, end);
        const params = new URLSearchParams({
          kind,
          uploadId,
          index: String(index),
          chunks: String(totalChunks),
        });
        try {
          await withRetry(async () => {
            const result = await xhrUpload(
              `/api/upload/chunk?${params.toString()}`,
              chunk,
              {
                "x-file-name": encodeURIComponent(file.name),
                "x-file-type": file.type || "application/octet-stream",
              },
              (loaded) => {
                loadedByChunk.set(index, Math.min(loaded, chunk.size));
                meter.update([...loadedByChunk.values()].reduce((sum, value) => sum + value, 0));
              },
              options.signal
            );
            if (result.status < 200 || result.status >= 300) {
              throw new Error(responseError(result.text, result.status, "A part of the upload failed"));
            }
            loadedByChunk.set(index, chunk.size);
            loadedTotal = [...loadedByChunk.values()].reduce((sum, value) => sum + value, 0);
            meter.update(loadedTotal);
          }, { signal: options.signal });
        } catch (error) {
          failed = true;
          throw error;
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(LOCAL_CHUNK_CONCURRENCY, missing.length) }, () => worker()));

    const complete = await withRetry(async () => {
      const response = await fetch("/api/upload/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uploadId, totalChunks, kind, name: file.name, type: file.type || "application/octet-stream" }),
        credentials: "same-origin",
        signal: options.signal,
      });
      if (response.status >= 500) throw new Error(`Could not finish the upload (${response.status}).`);
      return response;
    }, { signal: options.signal });

    const data = (await complete.json().catch(() => null)) as { url?: string; key?: string; error?: string } | null;
    if (!complete.ok || !data?.url || !data?.key) {
      throw new Error(data?.error || `The upload could not be finished (${complete.status}).`);
    }
    meter.done();
    return { url: data.url, key: data.key, provider: "local" };
  } catch (error) {
    meter.stop();
    throw error;
  }
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read file."));
    reader.readAsDataURL(file);
  });
}
