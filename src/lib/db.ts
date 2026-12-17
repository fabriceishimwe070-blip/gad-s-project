/**
 * GadMediaHouse - server data layer.
 * Prisma client, theme, storage, notifications, activity logs and the
 * personalized recommendation engine.
 *
 * This file is server-only. Never import it from a client component.
 */
import { PrismaClient, Prisma, NotificationType } from "@prisma/client";
import { put } from "@vercel/blob";
import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

/* ----------------------------------------------------------------------------
 * Theme
 * ------------------------------------------------------------------------- */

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

export const DEFAULT_THEME: ThemeConfig = {
  navLogo: "/assets/gad-shingiro-portfolio.png",
  navLogoWidth: 220,
  navLogoHeight: 58,
  homepageLogo: "/assets/gad-shingiro-portfolio.png",
  homepageLogoWidth: 620,
  homepageLogoHeight: 170,
  homepageLogoMode: "front",
  homepageLogoPosition: "center",
  homepageLogoPositionX: 50,
  homepageLogoPositionY: 50,
  homepageLogoOpacity: 1,
  homepageHeroBackground: "",
  homepageHeroText: "",
  homepageHeroTextAlign: "left",
  homepageHeroBackgroundOpacity: 0.72,
  homepageHeroImagePosition: "center",
  homepageHeroImageDisplay: "cover",
  homepageSpacing: 24,
  mode: "auto",
  bg: "#000000",
  sidebarBg: "#080808",
  cardBg: "#111111",
  inputBg: "#0b0b0b",
  border: "#2a2a2a",
  text: "#ffffff",
  muted: "#a1a1aa",
  heading: "#ffffff",
  link: "#f4f4f5",
  textColor: "",
  mutedTextColor: "",
  scrollbarColor: "",
  accent: "#22d3ee",
  buttonBg: "#111111",
  buttonText: "#ffffff",
  portfolioButtonBorder: "#22d3ee",
  portfolioButtonFont: "'Inter', 'Segoe UI', Arial, sans-serif",
  portfolioHeadingFont: "'Helvetica Neue', Arial, sans-serif",
  portfolioBodyFont: "'Inter', 'Segoe UI', Arial, sans-serif",
  glowColor: "#22d3ee",
  glowIntensity: 0.55,
  radius: 14,
  fontHeading: "'Helvetica Neue', Arial, sans-serif",
  fontBody: "'Inter', 'Segoe UI', Arial, sans-serif",
  trailEnabled: true,
  trailColor: "#22d3ee",
  trailLength: 18,
  trailSpeed: 0.18,
  trailOpacity: 0.55,
  marqueeEnabled: false,
  marqueeText: "",
  marqueeImage: "",
  marqueeFont: "",
  marqueeDirection: "left",
  marqueeSpeed: 28,
  marqueeBg: "#050505",
  marqueeTextColor: "#d4d4d8",
  buttonRadius: 9,
  buttonStyle: "solid" as const,
  portfolioAnimations: true,
  portfolioAnimationStyle: "fade" as const,
  portfolioAnimationSpeed: "normal" as const,
  portfolioAnimationDirection: "up" as const,
  portfolioAnimationTrigger: "scroll" as const,
  portfolioAnimatedSections: [] as string[],
  portfolioAnimImages: true,
  portfolioAnimVideos: true,
};

const COLOR_RE = /^(#[0-9a-fA-F]{3,8}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%]+\))$/;
const FONT_RE = /^[a-zA-Z0-9\s,'"\-]+$/;

function color(value: unknown, fallback: string): string {
  return typeof value === "string" && COLOR_RE.test(value.trim()) ? value.trim() : fallback;
}
function optionalColor(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  return trimmed === "" || COLOR_RE.test(trimmed) ? trimmed : fallback;
}
function text(value: unknown, fallback: string, max = 400): string {
  return typeof value === "string" ? value.slice(0, max) : fallback;
}
function font(value: unknown, fallback: string): string {
  return typeof value === "string" && FONT_RE.test(value) && value.length <= 120 ? value : fallback;
}
function optionalFont(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  if (trimmed === "") return "";
  return FONT_RE.test(trimmed) && trimmed.length <= 120 ? trimmed : fallback;
}
function imageUrl(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  if (trimmed === "") return "";
  if (trimmed.startsWith("/")) return trimmed.slice(0, 800);
  if (/^https?:\/\//i.test(trimmed)) return trimmed.slice(0, 800);
  return fallback;
}
function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}
function num(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

export function normalizeTheme(input: unknown): ThemeConfig {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const d = DEFAULT_THEME;
  return {
    navLogo: imageUrl(raw.navLogo, d.navLogo),
    navLogoWidth: num(raw.navLogoWidth, d.navLogoWidth, 40, 500),
    navLogoHeight: num(raw.navLogoHeight, d.navLogoHeight, 20, 180),
    homepageLogo: imageUrl(raw.homepageLogo, d.homepageLogo),
    homepageLogoWidth: num(raw.homepageLogoWidth, d.homepageLogoWidth, 80, 1000),
    homepageLogoHeight: num(raw.homepageLogoHeight, d.homepageLogoHeight, 40, 300),
    homepageLogoMode: raw.homepageLogoMode === "behind" || raw.homepageLogoMode === "nav" ? raw.homepageLogoMode : "front",
    homepageLogoPosition: raw.homepageLogoPosition === "left" || raw.homepageLogoPosition === "right" ? raw.homepageLogoPosition : "center",
    homepageLogoPositionX: num(raw.homepageLogoPositionX, d.homepageLogoPositionX, 0, 100),
    homepageLogoPositionY: num(raw.homepageLogoPositionY, d.homepageLogoPositionY, 0, 100),
    homepageLogoOpacity: num(raw.homepageLogoOpacity, d.homepageLogoOpacity, 0.05, 1),
    homepageHeroBackground: imageUrl(raw.homepageHeroBackground, d.homepageHeroBackground),
    homepageHeroText: text(raw.homepageHeroText, d.homepageHeroText, 240),
    homepageHeroTextAlign: raw.homepageHeroTextAlign === "center" || raw.homepageHeroTextAlign === "right" ? raw.homepageHeroTextAlign : "left",
    homepageHeroBackgroundOpacity: num(raw.homepageHeroBackgroundOpacity, d.homepageHeroBackgroundOpacity, 0.1, 1),
    homepageHeroImagePosition: raw.homepageHeroImagePosition === "left" || raw.homepageHeroImagePosition === "right" ? raw.homepageHeroImagePosition : "center",
    homepageHeroImageDisplay: raw.homepageHeroImageDisplay === "contain" ? "contain" : "cover",
    homepageSpacing: num(raw.homepageSpacing, d.homepageSpacing, 0, 80),
    mode: raw.mode === "light" ? "light" : raw.mode === "auto" ? "auto" : "dark",
    bg: color(raw.bg, d.bg),
    sidebarBg: color(raw.sidebarBg, d.sidebarBg),
    cardBg: color(raw.cardBg, d.cardBg),
    inputBg: color(raw.inputBg, d.inputBg),
    border: color(raw.border, d.border),
    text: color(raw.text, d.text),
    muted: color(raw.muted, d.muted),
    heading: color(raw.heading, d.heading),
    link: color(raw.link, d.link),
    textColor: optionalColor(raw.textColor, d.textColor),
    mutedTextColor: optionalColor(raw.mutedTextColor, d.mutedTextColor),
    scrollbarColor: optionalColor(raw.scrollbarColor, d.scrollbarColor),
    accent: color(raw.accent, d.accent),
    buttonBg: color(raw.buttonBg, d.buttonBg),
    buttonText: color(raw.buttonText, d.buttonText),
    portfolioButtonBorder: color(raw.portfolioButtonBorder, d.portfolioButtonBorder),
    portfolioButtonFont: font(raw.portfolioButtonFont, d.portfolioButtonFont),
    portfolioHeadingFont: font(raw.portfolioHeadingFont, d.portfolioHeadingFont),
    portfolioBodyFont: font(raw.portfolioBodyFont, d.portfolioBodyFont),
    glowColor: color(raw.glowColor, d.glowColor),
    glowIntensity: num(raw.glowIntensity, d.glowIntensity, 0, 1),
    radius: num(raw.radius, d.radius, 0, 32),
    fontHeading: font(raw.fontHeading, d.fontHeading),
    fontBody: font(raw.fontBody, d.fontBody),
    trailEnabled: bool(raw.trailEnabled, d.trailEnabled),
    trailColor: color(raw.trailColor, d.trailColor),
    trailLength: num(raw.trailLength, d.trailLength, 4, 60),
    trailSpeed: num(raw.trailSpeed, d.trailSpeed, 0.02, 1),
    trailOpacity: num(raw.trailOpacity, d.trailOpacity, 0.05, 1),
    marqueeEnabled: bool(raw.marqueeEnabled, d.marqueeEnabled),
    marqueeText: text(raw.marqueeText, d.marqueeText, 240),
    marqueeImage: text(raw.marqueeImage, d.marqueeImage, 800),
    marqueeFont: optionalFont(raw.marqueeFont, d.marqueeFont),
    marqueeDirection: raw.marqueeDirection === "right" ? "right" : "left",
    marqueeSpeed: num(raw.marqueeSpeed, d.marqueeSpeed, 6, 120),
    marqueeBg: color(raw.marqueeBg, d.marqueeBg),
    marqueeTextColor: color(raw.marqueeTextColor, d.marqueeTextColor),
    buttonRadius: num(raw.buttonRadius, d.buttonRadius, 0, 40),
    buttonStyle: raw.buttonStyle === "outline" || raw.buttonStyle === "soft" ? raw.buttonStyle : "solid",
    portfolioAnimations: bool(raw.portfolioAnimations, d.portfolioAnimations),
    portfolioAnimationStyle:
      raw.portfolioAnimationStyle === "slide" || raw.portfolioAnimationStyle === "zoom" ? raw.portfolioAnimationStyle : "fade",
    portfolioAnimationSpeed:
      raw.portfolioAnimationSpeed === "slow" || raw.portfolioAnimationSpeed === "fast" ? raw.portfolioAnimationSpeed : "normal",
    portfolioAnimationDirection:
      raw.portfolioAnimationDirection === "down" || raw.portfolioAnimationDirection === "left" || raw.portfolioAnimationDirection === "right"
        ? raw.portfolioAnimationDirection
        : "up",
    portfolioAnimationTrigger: raw.portfolioAnimationTrigger === "load" ? "load" : "scroll",
    portfolioAnimatedSections: Array.isArray(raw.portfolioAnimatedSections)
      ? raw.portfolioAnimatedSections.filter((value): value is string => typeof value === "string").slice(0, 40)
      : [],
    portfolioAnimImages: bool(raw.portfolioAnimImages, d.portfolioAnimImages),
    portfolioAnimVideos: bool(raw.portfolioAnimVideos, d.portfolioAnimVideos),
  };
}

export async function getTheme(): Promise<ThemeConfig> {
  try {
    const row = await prisma.theme.findUnique({ where: { id: "default" } });
    return normalizeTheme(row?.config);
  } catch {
    return DEFAULT_THEME;
  }
}

export async function saveTheme(config: unknown): Promise<ThemeConfig> {
  const value = normalizeTheme(config);
  await prisma.theme.upsert({
    where: { id: "default" },
    update: { config: value },
    create: { id: "default", config: value },
  });
  return value;
}

/* ----------------------------------------------------------------------------
 * Storage (object storage on Vercel, local disk in development)
 * ------------------------------------------------------------------------- */

export function storageMode(): "blob" | "local" {
  return process.env.BLOB_READ_WRITE_TOKEN ? "blob" : "local";
}

const MIME_GROUPS: Record<string, RegExp[]> = {
  video: [/^video\//],
  image: [/^image\//],
  audio: [/^audio\//],
  document: [/^application\/pdf$/, /^image\//],
};

const EXTENSION_MIME: Record<string, string> = {
  ".mp4": "video/mp4",
  ".m4v": "video/x-m4v",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
  ".mkv": "video/x-matroska",
  ".ogv": "video/ogg",
  ".avi": "video/x-msvideo",
  ".wmv": "video/x-ms-wmv",
  ".flv": "video/x-flv",
  ".mts": "video/mp2t",
  ".m2ts": "video/mp2t",
  ".3gp": "video/3gpp",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".flac": "audio/flac",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".avif": "image/avif",
  ".pdf": "application/pdf",
};

function resolvedMime(name: string, type: string): string {
  if (type && type !== "application/octet-stream") return type;
  return EXTENSION_MIME[path.extname(name).toLowerCase()] || type || "application/octet-stream";
}

export function mimeForName(name: string): string {
  return resolvedMime(name, "");
}

// Inline SVG can run script on our own origin, so it is never accepted as media.
function unsafeType(mime: string): boolean {
  return mime === "image/svg+xml";
}

export function uploadLimitMb(): number {
  const value = Number(process.env.MAX_UPLOAD_MB || 51200);
  return Number.isFinite(value) && value > 0 ? value : 51200;
}

/** Local disk works for `next dev` / `next start` on a real machine, but never on Vercel. */
function localDiskPersistent(): boolean {
  return !process.env.VERCEL;
}

export function validateFile(file: File, kind: keyof typeof MIME_GROUPS): string | null {
  if (!file || file.size === 0) return "No file selected.";
  const limitMb = uploadLimitMb();
  if (storageMode() === "local" && file.size > limitMb * 1024 * 1024) {
    return `This upload endpoint accepts up to ${limitMb} MB. Raise MAX_UPLOAD_MB or configure BLOB_READ_WRITE_TOKEN for object storage.`;
  }
  const patterns = MIME_GROUPS[kind] || [];
  const type = resolvedMime(file.name, file.type);
  if (unsafeType(type) || !patterns.some((re) => re.test(type))) {
    return `Unsupported file type: ${type || "unknown"}.`;
  }
  return null;
}

export function validateMeta(name: string, type: string, kind: keyof typeof MIME_GROUPS): string | null {
  const patterns = MIME_GROUPS[kind] || [];
  const mime = resolvedMime(name, type);
  if (unsafeType(mime) || !patterns.some((re) => re.test(mime))) return `Unsupported file type: ${mime || "unknown"}.`;
  return null;
}

function safeName(name: string): string {
  const base = path.basename(name).replace(/[^a-zA-Z0-9._-]/g, "-").slice(-80);
  return base || "file";
}

export async function saveUpload(file: File, kind: keyof typeof MIME_GROUPS): Promise<{ url: string; key: string }> {
  const invalid = validateFile(file, kind);
  if (invalid) throw new Error(invalid);

  const folder = kind === "document" ? "documents" : `${kind}s`;
  const key = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safeName(file.name)}`;

  // Vercel's filesystem is read-only and ephemeral, so local disk only works
  // when running the app on your own machine. On Vercel, require object storage
  // so media is genuinely persistent instead of silently disappearing.
  if (storageMode() === "local" && !localDiskPersistent()) {
    throw new Error("Uploads need persistent storage: add BLOB_READ_WRITE_TOKEN to this deployment's environment variables.");
  }

  if (storageMode() === "blob") {
    const blob = await put(key, file, {
      access: "public",
      token: process.env.BLOB_READ_WRITE_TOKEN,
      addRandomSuffix: true,
      contentType: file.type || undefined,
    });
    return { url: blob.url, key: blob.pathname };
  }

  const dir = path.join(process.cwd(), "public", "uploads", folder);
  await fs.mkdir(dir, { recursive: true });
  const filename = path.basename(key);
  await fs.writeFile(path.join(dir, filename), Buffer.from(await file.arrayBuffer()));
  return { url: `/api/media/${folder}/${filename}`, key };
}

/**
 * Stream a raw request body to local disk. This is what makes multi-gigabyte
 * videos possible without buffering the whole file in memory, both in
 * development and in `next start` on your own machine. On Vercel, uploads use
 * Vercel Blob client uploads instead.
 */
export async function saveUploadStream(
  body: ReadableStream<Uint8Array>,
  meta: { name: string; type: string; kind: keyof typeof MIME_GROUPS }
): Promise<{ url: string; key: string; size: number }> {
  if (storageMode() === "blob") {
    throw new Error("Use the Blob client upload for object storage.");
  }
  if (!localDiskPersistent()) {
    throw new Error("Uploads need persistent storage: add BLOB_READ_WRITE_TOKEN to this deployment's environment variables.");
  }
  const invalid = validateMeta(meta.name, meta.type, meta.kind);
  if (invalid) throw new Error(invalid);

  const folder = meta.kind === "document" ? "documents" : `${meta.kind}s`;
  const key = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safeName(meta.name)}`;
  const dir = path.join(process.cwd(), "public", "uploads", folder);
  await fs.mkdir(dir, { recursive: true });
  const filename = path.basename(key);
  const target = path.join(dir, filename);

  const limit = uploadLimitMb() * 1024 * 1024;
  let size = 0;
  const counter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      size += chunk.length;
      if (size > limit) {
        callback(new Error(`File is larger than ${uploadLimitMb()} MB. Raise MAX_UPLOAD_MB or configure BLOB_READ_WRITE_TOKEN.`));
        return;
      }
      callback(null, chunk);
    },
  });

  try {
    await pipeline(Readable.fromWeb(body as never), counter, fsSync.createWriteStream(target));
  } catch (error) {
    await fs.rm(target, { force: true }).catch(() => undefined);
    throw error;
  }

  return { url: `/api/media/${folder}/${filename}`, key, size };
}

/* --------------------------- chunked local uploads --------------------------- */

const CHUNK_ROOT = path.join(process.cwd(), ".uploads-tmp");
const UPLOAD_ID = /^[a-f0-9-]{8,64}$/i;
const MAX_CHUNKS = 20000;
const MAX_CHUNK_BYTES = 64 * 1024 * 1024;

function diskUploadCheck(): void {
  if (storageMode() === "blob") throw new Error("Use the Blob client upload for object storage.");
  if (!localDiskPersistent()) {
    throw new Error("Uploads need persistent storage: add BLOB_READ_WRITE_TOKEN to this deployment's environment variables.");
  }
}

/**
 * Store one piece of a chunked upload. Browsers send 8 MB slices, so a very
 * large film never sits in a single request that Node's 5-minute request
 * timeout could cut off. Chunks live outside public/ and are assembled only
 * when the client confirms every part arrived.
 */
export async function saveUploadChunk(
  body: ReadableStream<Uint8Array>,
  meta: { name: string; type: string; kind: keyof typeof MIME_GROUPS; uploadId: string; index: number; totalChunks: number }
): Promise<void> {
  diskUploadCheck();
  const invalid = validateMeta(meta.name, meta.type, meta.kind);
  if (invalid) throw new Error(invalid);
  if (!UPLOAD_ID.test(meta.uploadId)) throw new Error("Invalid upload id.");
  if (!Number.isInteger(meta.index) || !Number.isInteger(meta.totalChunks) || meta.totalChunks < 1 || meta.totalChunks > MAX_CHUNKS) {
    throw new Error("Invalid chunk count.");
  }
  if (meta.index < 0 || meta.index >= meta.totalChunks) throw new Error("Invalid chunk index.");

  const dir = path.join(CHUNK_ROOT, meta.uploadId);
  await fs.mkdir(dir, { recursive: true });
  const target = path.join(dir, String(meta.index).padStart(5, "0"));

  let size = 0;
  const counter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      size += chunk.length;
      if (size > MAX_CHUNK_BYTES) {
        callback(new Error("A single upload chunk was too large."));
        return;
      }
      callback(null, chunk);
    },
  });

  try {
    await pipeline(Readable.fromWeb(body as never), counter, fsSync.createWriteStream(target));
  } catch (error) {
    await fs.rm(target, { force: true }).catch(() => undefined);
    throw error;
  }
}

/**
 * Report which pieces of an interrupted upload already reached the server.
 * The browser keeps a stable id per file, so reselecting the same file after
 * a lost connection only sends the missing parts.
 */
export async function listUploadChunks(uploadId: string, totalChunks: number): Promise<number[]> {
  diskUploadCheck();
  if (!UPLOAD_ID.test(uploadId)) throw new Error("Invalid upload id.");
  if (!Number.isInteger(totalChunks) || totalChunks < 1 || totalChunks > MAX_CHUNKS) {
    throw new Error("Invalid chunk count.");
  }
  const dir = path.join(CHUNK_ROOT, uploadId);
  const names = await fs.readdir(dir).catch(() => [] as string[]);
  const completed = new Set<number>();
  for (const name of names) {
    const index = Number(name);
    if (Number.isInteger(index) && index >= 0 && index < totalChunks) completed.add(index);
  }
  return [...completed].sort((a, b) => a - b);
}

export async function finalizeChunkedUpload(args: {
  uploadId: string;
  name: string;
  type: string;
  kind: keyof typeof MIME_GROUPS;
  totalChunks: number;
}): Promise<{ url: string; key: string; size: number }> {
  diskUploadCheck();
  const invalid = validateMeta(args.name, args.type, args.kind);
  if (invalid) throw new Error(invalid);
  if (!UPLOAD_ID.test(args.uploadId)) throw new Error("Invalid upload id.");
  if (!Number.isInteger(args.totalChunks) || args.totalChunks < 1 || args.totalChunks > MAX_CHUNKS) {
    throw new Error("Invalid chunk count.");
  }

  const marker = path.join(CHUNK_ROOT, `${args.uploadId}.done.json`);
  const previous = await fs.readFile(marker, "utf8").catch(() => null);
  if (previous) {
    try {
      const parsed = JSON.parse(previous) as { url?: string; key?: string; size?: number };
      const stored = parsed.key ? path.join(process.cwd(), "public", "uploads", parsed.key) : "";
      if (parsed.url && parsed.key && stored && (await fs.stat(stored).catch(() => null))?.isFile()) {
        // A resend of an already finished file returns the stored object and
        // clears any freshly written parts instead of creating a second copy.
        await fs.rm(path.join(CHUNK_ROOT, args.uploadId), { recursive: true, force: true }).catch(() => undefined);
        return { url: parsed.url, key: parsed.key, size: Number(parsed.size) || 0 };
      }
    } catch {
      // Ignore a damaged marker and finish the upload normally.
    }
  }

  const source = path.join(CHUNK_ROOT, args.uploadId);
  const folder = args.kind === "document" ? "documents" : `${args.kind}s`;
  const key = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safeName(args.name)}`;
  const dir = path.join(process.cwd(), "public", "uploads", folder);
  await fs.mkdir(dir, { recursive: true });
  const filename = path.basename(key);
  const target = path.join(dir, filename);
  const limit = uploadLimitMb() * 1024 * 1024;

  await fs.writeFile(target, Buffer.alloc(0));
  let size = 0;
  try {
    for (let index = 0; index < args.totalChunks; index += 1) {
      const part = path.join(source, String(index).padStart(5, "0"));
      const stat = await fs.stat(part).catch(() => null);
      if (!stat?.isFile()) throw new Error("The upload is incomplete. Please try again.");
      size += stat.size;
      if (size > limit) throw new Error(`File is larger than ${uploadLimitMb()} MB. Raise MAX_UPLOAD_MB.`);
      await fs.appendFile(target, await fs.readFile(part));
    }
  } catch (error) {
    await fs.rm(target, { force: true }).catch(() => undefined);
    throw error;
  }

  await fs.rm(source, { recursive: true, force: true }).catch(() => undefined);
  const result = { url: `/api/media/${folder}/${filename}`, key, size };
  // A retried finalize for the same file returns the original object instead
  // of creating a second copy on disk.
  await fs.writeFile(marker, JSON.stringify(result)).catch(() => undefined);
  return result;
}

/* ----------------------------------------------------------------------------
 * Notifications + activity
 * ------------------------------------------------------------------------- */

export async function notifyOwner(type: NotificationType | keyof typeof NotificationType, title: string, body: string, link?: string) {
  return prisma.notification.create({ data: { type: type as never, title, body, link } });
}

export async function logActivity(action: string, detail?: string, actor?: { id?: string | null; email?: string | null }) {
  const cleanDetail = detail?.slice(0, 1000) ?? null;
  // Never record the same event twice in quick succession (double clicks,
  // retried requests). Existing history is left untouched.
  try {
    const recent = await prisma.activityLog.findFirst({
      where: {
        action,
        detail: cleanDetail,
        actorId: actor?.id || null,
        createdAt: { gte: new Date(Date.now() - 15_000) },
      },
      orderBy: { createdAt: "desc" },
    });
    if (recent) return recent;
  } catch {
    /* logging must never block the real action */
  }
  return prisma.activityLog.create({
    data: { action, detail: cleanDetail ?? undefined, actorId: actor?.id || null, actorEmail: actor?.email || null },
  });
}

/* ----------------------------------------------------------------------------
 * Recommendation engine (real, database-backed, per viewer)
 * Signals: explicit likes > chosen interests > audio selections > views/search.
 * It never invents productions.
 * ------------------------------------------------------------------------- */

export const CARD_SELECT = {
  id: true,
  slug: true,
  type: true,
  title: true,
  description: true,
  category: true,
  thumbnailUrl: true,
  mediaUrl: true,
  storageKey: true,
  sourceType: true,
  sourceUrl: true,
  externalId: true,
  duration: true,
  publishedAt: true,
  viewCount: true,
  likeCount: true,
  commentCount: true,
  featured: true,
  docLength: true,
  downloadAllowed: true,
  inMusicLibrary: true,
  isDefaultTrack: true,
  collection: true,
} satisfies Prisma.ProductionSelect;

export type ProductionCard = Prisma.ProductionGetPayload<{ select: typeof CARD_SELECT }>;

export type RecSection = {
  key: string;
  title: string;
  reason: string;
  items: ProductionCard[];
};

function recencyScore(date: Date | null): number {
  if (!date) return 0;
  const days = (Date.now() - new Date(date).getTime()) / 86400000;
  return Math.max(0, 14 - Math.min(14, days / 7));
}

function popularityScore(item: ProductionCard): number {
  return Math.log10(1 + item.likeCount * 3 + item.viewCount + item.commentCount * 2) * 3;
}

export async function personalizedRecommendations(userId: string): Promise<{
  optedOut: boolean;
  sections: RecSection[];
}> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { personalizationOptOut: true },
  });
  if (!user) return { optedOut: false, sections: [] };

  const [interests, recentViews, latestView] = await Promise.all([
    prisma.viewerInterest.findMany({ where: { userId }, orderBy: { weight: "desc" }, take: 12 }),
    prisma.viewEvent.findMany({
      where: { userId, kind: { in: ["view", "search", "audio"] } },
      orderBy: { createdAt: "desc" },
      take: 40,
      select: { category: true, productionId: true, kind: true },
    }),
    prisma.viewEvent.findFirst({
      where: { userId, kind: "view", productionId: { not: null } },
      orderBy: { createdAt: "desc" },
      include: { production: { select: { id: true, title: true, category: true } } },
    }),
  ]);

  if (user.personalizationOptOut) {
    const latest = await prisma.production.findMany({
      where: { status: "PUBLISHED" },
      orderBy: { publishedAt: "desc" },
      take: 12,
      select: CARD_SELECT,
    });
    return {
      optedOut: true,
      sections: latest.length
        ? [{ key: "latest", title: "Latest Productions", reason: "Personalization is disabled, so these are the newest published productions.", items: latest }]
        : [],
    };
  }

  const categoryScore = new Map<string, number>();
  for (const interest of interests) categoryScore.set(interest.category, (categoryScore.get(interest.category) || 0) + interest.weight * 4);
  for (const view of recentViews) {
    if (!view.category) continue;
    categoryScore.set(view.category, (categoryScore.get(view.category) || 0) + (view.kind === "audio" ? 2 : 1));
  }

  const likedCategories = await prisma.like.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 30,
    select: { production: { select: { category: true } } },
  });
  for (const like of likedCategories) {
    categoryScore.set(like.production.category, (categoryScore.get(like.production.category) || 0) + 5);
  }

  const all = await prisma.production.findMany({
    where: { status: "PUBLISHED" },
    orderBy: [{ publishedAt: "desc" }],
    take: 200,
    select: CARD_SELECT,
  });

  const ranked = all
    .map((item) => ({
      item,
      score:
        (categoryScore.get(item.category) || 0) +
        (item.featured ? 6 : 0) +
        recencyScore(item.publishedAt) +
        popularityScore(item),
    }))
    .sort((a, b) => b.score - a.score);

  const sections: RecSection[] = [];
  const used = new Set<string>();
  const takeUnique = (list: ProductionCard[], limit: number, exclude?: Set<string>) => {
    const out: ProductionCard[] = [];
    for (const item of list) {
      if (used.has(item.id) || exclude?.has(item.id)) continue;
      out.push(item);
      used.add(item.id);
      if (out.length >= limit) break;
    }
    return out;
  };

  const recommended = takeUnique(ranked.map((r) => r.item), 10);
  if (recommended.length) {
    sections.push({
      key: "for-you",
      title: "Recommended for You",
      reason: "Based on your likes, interests and viewing activity.",
      items: recommended,
    });
  }

  if (latestView?.production) {
    const related = takeUnique(
      ranked.filter((r) => r.item.category === latestView.production!.category).map((r) => r.item),
      8
    );
    if (related.length) {
      sections.push({
        key: "because-watched",
        title: `Because You Watched “${latestView.production.title}”`,
        reason: `More from ${latestView.production.category}.`,
        items: related,
      });
    }
  }

  const topCategories = [...categoryScore.entries()].sort((a, b) => b[1] - a[1]).filter(([, w]) => w > 0).slice(0, 3);
  if (topCategories.length) {
    sections.push({
      key: "favorite-categories",
      title: "Your Favorite Categories",
      reason: topCategories.map(([c]) => c).join(" · "),
      items: takeUnique(
        ranked.filter((r) => topCategories.some(([c]) => c === r.item.category)).map((r) => r.item),
        10
      ),
    });
  }

  sections.push({
    key: "matching-interests",
    title: "New Productions Matching Your Interests",
    reason: "Recent productions connected to what you enjoy.",
    items: takeUnique(
      all.filter((item) => (categoryScore.get(item.category) || 0) > 0),
      10
    ),
  });

  sections.push({
    key: "discover",
    title: "Discover Something Different",
    reason: "Published productions outside your usual categories.",
    items: takeUnique(
      all.filter((item) => !categoryScore.has(item.category)),
      8
    ),
  });

  return {
    optedOut: false,
    sections: sections.filter((section) => section.items.length > 0),
  };
}

/* ----------------------------------------------------------------------------
 * Small helpers
 * ------------------------------------------------------------------------- */

export function slugify(input: string): string {
  const base = input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 70);
  return base || "production";
}

export async function uniqueSlug(title: string): Promise<string> {
  const base = slugify(title);
  let slug = base;
  let n = 1;
  while (await prisma.production.findUnique({ where: { slug }, select: { id: true } })) {
    n += 1;
    slug = `${base}-${n}`;
  }
  return slug;
}

export function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = typeof value === "number" ? value : parseInt(String(value ?? ""), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}
