/**
 * GAD'S PROJECT - shared client types and API helpers.
 */

export type Role = "OWNER" | "VISITOR";
export type MediaType = "VIDEO" | "HIGHLIGHT" | "DOCUMENTARY" | "AUDIO" | "IMAGE";
export type PublishStatus = "DRAFT" | "PUBLISHED" | "SCHEDULED" | "ARCHIVED";
export type ProcessingStatus = "PENDING" | "PROCESSING" | "READY" | "FAILED";
export type RequestStatus = "PENDING" | "APPROVED" | "REJECTED" | "EXPIRED";

export type UserPublic = {
  id: string;
  email: string;
  name: string | null;
  role: Role;
  emailVerified: boolean;
  personalizationOptOut: boolean;
};

export type ThemeConfig = {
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
  scrollbarColor: string;
  accent: string;
  buttonBg: string;
  buttonText: string;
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
  marqueeDirection: "left" | "right";
  marqueeSpeed: number;
  marqueeBg: string;
  marqueeTextColor: string;
};

export type Production = {
  id: string;
  slug: string;
  type: MediaType;
  title: string;
  description: string;
  category: string;
  thumbnailUrl: string | null;
  mediaUrl: string | null;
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
  return ({ VIDEO: "Video", HIGHLIGHT: "Highlight", DOCUMENTARY: "Documentary", AUDIO: "Audio", IMAGE: "Photograph" } as const)[type];
}

export function watchUrl(item: { id: string }): string {
  return `/watch/${item.id}`;
}

export type UploadKind = "video" | "image" | "audio" | "document";
export type UploadProgress = (percent: number) => void;

const LOCAL_CHUNK_BYTES = 8 * 1024 * 1024;

function newUploadId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`.replace(/[^a-f0-9]/gi, "").slice(0, 32);
}

async function readError(response: Response, fallback: string): Promise<string> {
  const data = (await response.json().catch(() => null)) as { error?: string } | null;
  return data?.error || fallback;
}

/**
 * Upload via Vercel Blob client uploads (large, resumable, direct) when object
 * storage is configured, otherwise stream to local disk. Local files larger
 * than one chunk are sent in 8 MB pieces so Node's request timeout can never
 * cut a long upload off with "Failed to fetch".
 */
export async function uploadFile(
  file: File,
  kind: UploadKind,
  storage: "blob" | "local",
  onProgress?: UploadProgress
): Promise<{ url: string; key: string }> {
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
      onUploadProgress: onProgress
        ? (event) => onProgress(Math.min(100, Math.round(event.percentage)))
        : undefined,
    });
    return { url: blob.url, key: blob.pathname };
  }

  if (file.size <= LOCAL_CHUNK_BYTES) {
    const params = new URLSearchParams({ kind });
    let response: Response;
    try {
      response = await fetch(`/api/upload?${params.toString()}`, {
        method: "POST",
        body: file,
        headers: {
          "x-file-name": encodeURIComponent(file.name),
          "x-file-type": file.type || "application/octet-stream",
        },
        credentials: "same-origin",
      });
    } catch {
      throw new Error("The upload was interrupted. Check your connection and try again.");
    }
    const data = (await response.json().catch(() => null)) as { url?: string; key?: string; error?: string } | null;
    if (!response.ok || !data?.url || !data?.key) {
      throw new Error(data?.error || `Upload failed (${response.status}).`);
    }
    onProgress?.(100);
    return { url: data.url, key: data.key };
  }

  const uploadId = newUploadId();
  const totalChunks = Math.ceil(file.size / LOCAL_CHUNK_BYTES);
  for (let index = 0; index < totalChunks; index += 1) {
    const chunk = file.slice(index * LOCAL_CHUNK_BYTES, Math.min(file.size, (index + 1) * LOCAL_CHUNK_BYTES));
    const params = new URLSearchParams({
      kind,
      uploadId,
      index: String(index),
      chunks: String(totalChunks),
    });
    let response: Response;
    try {
      response = await fetch(`/api/upload/chunk?${params.toString()}`, {
        method: "POST",
        body: chunk,
        headers: {
          "x-file-name": encodeURIComponent(file.name),
          "x-file-type": file.type || "application/octet-stream",
        },
        credentials: "same-origin",
      });
    } catch {
      throw new Error(`Upload stopped at ${Math.round((index / totalChunks) * 100)}%. Check your connection and retry.`);
    }
    if (!response.ok) {
      throw new Error(await readError(response, `Upload failed at part ${index + 1} of ${totalChunks}.`));
    }
    onProgress?.(Math.round(((index + 1) / totalChunks) * 100));
  }

  let complete: Response;
  try {
    complete = await fetch("/api/upload/complete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uploadId, totalChunks, kind, name: file.name, type: file.type || "application/octet-stream" }),
      credentials: "same-origin",
    });
  } catch {
    throw new Error("All parts arrived, but the file could not be finished. Try again.");
  }
  const data = (await complete.json().catch(() => null)) as { url?: string; key?: string; error?: string } | null;
  if (!complete.ok || !data?.url || !data?.key) {
    throw new Error(data?.error || "The upload could not be finished. Try again.");
  }
  return { url: data.url, key: data.key };
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read file."));
    reader.readAsDataURL(file);
  });
}
