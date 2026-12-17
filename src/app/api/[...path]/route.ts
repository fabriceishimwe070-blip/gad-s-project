/**
 * GadMediaHouse - API.
 * One route handler for the whole application, grouped by feature.
 * Every owner-only operation is authorized on the server.
 */
import { NextRequest } from "next/server";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { Prisma, MediaType, CommentStatus } from "@prisma/client";
import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { Readable } from "node:stream";
import { AccessToken, RoomServiceClient, TrackType } from "livekit-server-sdk";
import {
  prisma,
  CARD_SELECT,
  getTheme,
  saveTheme,
  personalizedRecommendations,
  notifyOwner,
  logActivity,
  saveUpload,
  saveUploadStream,
  saveUploadChunk,
  finalizeChunkedUpload,
  listUploadChunks,
  storageMode,
  uploadLimitMb,
  validateFile,
  validateMeta,
  uniqueSlug,
  clampInt,
  normalizeTheme,
  mimeForName,
} from "@/lib/db";
import {
  getCurrentUser,
  requireOwner,
  requireViewer,
  createSession,
  destroySession,
  normalizeEmail,
  isValidEmail,
  hashPassword,
  verifyPassword,
  rateLimit,
  clientIp,
  assertSameOrigin,
  safeUser,
  createDownloadLinkToken,
  verifyDownloadLinkToken,
  sha256,
  type SessionUser,
} from "@/lib/auth";

import { r2Enabled, r2Key, r2PresignPut, r2CreateMultipart, r2SignPart, r2CompleteMultipart, r2AbortMultipart } from "@/lib/r2";
import { isRecognizedVideoUrl, pickYouTubeId, resolveVideoUrl, youtubeEmbedUrl } from "@/lib/videoUrl";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

class HttpError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}
function fail(message: string, status = 400): never {
  throw new HttpError(message, status);
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

async function readJson<T = Record<string, unknown>>(request: Request): Promise<T> {
  try {
    const data = await request.json();
    return (data || {}) as T;
  } catch {
    return {} as T;
  }
}

function str(value: unknown, max = 5000): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/** Strip control characters before storing user-authored text; React escapes the rest. */
function cleanText(value: unknown, max = 5000): string {
  return str(value, max).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
}

const R2_SINGLE_PUT_LIMIT = 5 * 1024 * 1024 * 1024; // 5 GB per presigned PUT
const R2_MULTIPART_LIMIT = 5 * 1024 * 1024 * 1024 * 1024; // 5 TB per object

function requireR2Configured(): void {
  if (r2Enabled()) return;
  fail("Cloudflare R2 is not configured. Set CLOUDFLARE_ACCOUNT_ID (or R2_ENDPOINT), R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME and R2_PUBLIC_URL.", 503);
}

function r2UploadRequest(body: Record<string, unknown>, limitBytes: number) {
  const kind = String(body.kind || "video").toLowerCase();
  if (!["video", "image", "audio", "document"].includes(kind)) fail("Invalid upload type.");
  const name = str(body.name, 200) || "upload";
  const type = str(body.type, 200) || "application/octet-stream";
  const problem = validateMeta(name, type, kind as "video");
  if (problem) fail(problem);
  if (body.size !== undefined) {
    const size = Number(body.size);
    if (!Number.isFinite(size) || size <= 0) fail("Invalid file size.");
    if (size > limitBytes) fail(`This file exceeds the ${Math.floor(limitBytes / 1024 ** 3)} GB provider upload limit.`);
  }
  const folder = kind === "document" ? "documents" : `${kind}s`;
  return { kind, name, type, folder, key: r2Key(folder, name) };
}

async function releaseScheduled() {
  await prisma.production.updateMany({
    where: { status: "SCHEDULED", scheduledAt: { lte: new Date() } },
    data: { status: "PUBLISHED", publishedAt: new Date() },
  });
}

const MEDIA_READY: Prisma.ProductionWhereInput = {
  OR: [{ mediaUrl: { not: null } }, { thumbnailUrl: { not: null } }],
};

/* --------------------------------- LiveKit -------------------------------- */
/*
 * The LiveKit WebSocket URL is only ever handed to the LiveKit SDK. Opening it
 * in a browser tab is what produces the "temporarily unavailable" page.
 * Secrets stay on the server; clients receive short-lived, scoped JWTs.
 */
type LiveKitConfig = { url: string; httpUrl: string; apiKey: string; apiSecret: string; missing: string[] };

function livekitConfig(): LiveKitConfig {
  const url = (process.env.LIVEKIT_URL || process.env.STREAMING_PLAYBACK_URL || "").trim().replace(/\/+$/, "");
  const apiKey = (process.env.LIVEKIT_API_KEY || "").trim();
  const apiSecret = (process.env.LIVEKIT_API_SECRET || process.env.STREAMING_SERVICE_KEY || "").trim();
  const missing: string[] = [];
  if (!/^wss?:\/\//i.test(url)) missing.push("LIVEKIT_URL");
  if (!apiKey) missing.push("LIVEKIT_API_KEY");
  if (!apiSecret) missing.push("LIVEKIT_API_SECRET");
  return { url, httpUrl: url.replace(/^ws/i, "http"), apiKey, apiSecret, missing };
}

function requireLiveKit(): LiveKitConfig {
  const config = livekitConfig();
  if (config.missing.length) {
    fail(`Live video is not configured. Add ${config.missing.join(", ")} in Vercel → Settings → Environment Variables, then redeploy.`, 503);
  }
  return config;
}

function liveRoomName(streamId: string): string {
  return `asyv-${streamId}`;
}

function roomService(config: LiveKitConfig): RoomServiceClient {
  return new RoomServiceClient(config.httpUrl, config.apiKey, config.apiSecret);
}

function cardWhere(search: URLSearchParams, owner: boolean): Prisma.ProductionWhereInput {
  const where: Prisma.ProductionWhereInput = {};
  const ownerView = owner && search.get("all") === "1";
  if (!ownerView) where.status = "PUBLISHED";
  const and = (clause: Prisma.ProductionWhereInput) => {
    where.AND = [...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []), clause];
  };

  // Public feeds only list records that actually have a file (or at least a
  // poster). Empty drafts-in-disguise never render as broken cards.
  if (!ownerView) and(MEDIA_READY);

  const type = search.get("type");
  if (type) {
    const types = type.split(",").filter((t) => ["VIDEO", "HIGHLIGHT", "DOCUMENTARY", "AUDIO", "IMAGE"].includes(t)) as MediaType[];
    if (types.length === 1) where.type = types[0];
    else if (types.length > 1) where.type = { in: types };
  }
  const category = search.get("category");
  if (category) where.category = category;
  const docLength = search.get("docLength");
  if (docLength === "LONG") {
    and({ OR: [{ docLength: "LONG" }, { docLength: null }] });
  } else if (docLength) {
    where.docLength = docLength;
  }
  if (search.get("shorts") === "1") {
    and({ type: { in: ["VIDEO", "DOCUMENTARY", "HIGHLIGHT"] } });
    and({ OR: [{ type: "HIGHLIGHT" }, { docLength: "SHORT" }] });
  }
  if (search.get("featured") === "1") where.featured = true;
  if (search.get("music") === "1") where.inMusicLibrary = true;
  const collection = search.get("collection");
  if (collection) where.collection = collection;
  const ids = search.get("ids");
  if (ids) where.id = { in: ids.split(",").filter(Boolean).slice(0, 50) };
  const q = search.get("q");
  if (q) {
    where.OR = [
      { title: { contains: q, mode: "insensitive" } },
      { description: { contains: q, mode: "insensitive" } },
      { category: { contains: q, mode: "insensitive" } },
      { artist: { contains: q, mode: "insensitive" } },
    ];
  }
  return where;
}

function orderFor(sort: string | null): Prisma.ProductionOrderByWithRelationInput[] {
  switch (sort) {
    case "oldest":
      return [{ publishedAt: "asc" }, { id: "asc" }];
    case "popular":
      return [{ viewCount: "desc" }, { likeCount: "desc" }, { id: "desc" }];
    case "title":
      return [{ title: "asc" }, { id: "asc" }];
    default:
      return [{ publishedAt: "desc" }, { id: "desc" }];
  }
}

async function listContent(request: NextRequest, owner: SessionUser | null) {
  await releaseScheduled();
  const url = new URL(request.url);
  const where = cardWhere(url.searchParams, Boolean(owner));
  const limit = clampInt(url.searchParams.get("limit"), 12, 1, 48);
  const cursor = url.searchParams.get("cursor");
  const [items, total] = await Promise.all([
    prisma.production.findMany({
      where,
      select: { ...CARD_SELECT, artist: true, captionsUrl: true },
      orderBy: orderFor(url.searchParams.get("sort")),
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    }),
    prisma.production.count({ where }),
  ]);
  const hasMore = items.length > limit;
  const page = hasMore ? items.slice(0, limit) : items;
  return json({ items: page, total, nextCursor: hasMore ? page[page.length - 1]?.id ?? null : null });
}

async function contentDetail(id: string, user: SessionUser | null) {
  await releaseScheduled();
  const item = await prisma.production.findFirst({
    where: { OR: [{ id }, { slug: id }] },
    include: {
      parts: { orderBy: { order: "asc" } },
      chapters: { orderBy: { order: "asc" } },
    },
  });
  if (!item) fail("Production not found.", 404);
  const owner = user?.role === "OWNER";
  if (item.status !== "PUBLISHED" && !owner) fail("Production not found.", 404);

  const relatedWhere: Prisma.ProductionWhereInput = item.type === "IMAGE" || item.type === "AUDIO"
    ? { type: item.type, AND: [MEDIA_READY] }
    : { type: { in: ["VIDEO", "DOCUMENTARY"] }, AND: [{ OR: [{ docLength: "LONG" }, { docLength: null }] }, MEDIA_READY] };

  const [liked, request, primaryRelated] = await Promise.all([
    user && item.type !== "AUDIO"
      ? prisma.like.findUnique({ where: { productionId_userId: { productionId: item.id, userId: user.id } }, select: { id: true } })
      : null,
    user ? prisma.downloadRequest.findFirst({ where: { productionId: item.id, userId: user.id }, orderBy: { requestedAt: "desc" } }) : null,
    prisma.production.findMany({
      where: { status: "PUBLISHED", id: { not: item.id }, category: item.category, ...relatedWhere },
      select: CARD_SELECT,
      orderBy: [{ publishedAt: "desc" }],
      take: 8,
    }),
  ]);
  let related = primaryRelated;
  if (related.length < 4) {
    const more = await prisma.production.findMany({
      where: {
        status: "PUBLISHED",
        id: { notIn: [item.id, ...related.map((row) => row.id)] },
        ...relatedWhere,
      },
      select: CARD_SELECT,
      orderBy: [{ viewCount: "desc" }],
      take: 8 - related.length,
    });
    related = [...related, ...more];
  }
  return json({ production: item, liked: Boolean(liked), downloadRequest: request, related });
}

async function homeData(user: SessionUser | null) {
  await releaseScheduled();
  const personalized =
    user && user.role === "VISITOR" ? await personalizedRecommendations(user.id) : null;

  const [latest, trending, documentaries, highlights, photography, audio, featured] = await Promise.all([
    prisma.production.findMany({ where: { status: "PUBLISHED" }, select: CARD_SELECT, orderBy: [{ publishedAt: "desc" }], take: 18 }),
    prisma.production.findMany({ where: { status: "PUBLISHED" }, select: CARD_SELECT, orderBy: [{ viewCount: "desc" }], take: 10 }),
    prisma.production.findMany({ where: { status: "PUBLISHED", type: "DOCUMENTARY" }, select: CARD_SELECT, orderBy: [{ publishedAt: "desc" }], take: 8 }),
    prisma.production.findMany({ where: { status: "PUBLISHED", type: "HIGHLIGHT" }, select: CARD_SELECT, orderBy: [{ publishedAt: "desc" }], take: 8 }),
    prisma.production.findMany({ where: { status: "PUBLISHED", type: "IMAGE" }, select: CARD_SELECT, orderBy: [{ publishedAt: "desc" }], take: 8 }),
    prisma.production.findMany({ where: { status: "PUBLISHED", type: "AUDIO" }, select: CARD_SELECT, orderBy: [{ publishedAt: "desc" }], take: 8 }),
    prisma.production.findFirst({ where: { status: "PUBLISHED", featured: true }, select: CARD_SELECT, orderBy: [{ updatedAt: "desc" }] }),
  ]);

  const used = new Set<string>();
  type Section = { key: string; title: string; reason: string; items: typeof latest };
  const sections: Section[] = [];
  if (personalized?.sections.length) {
    for (const section of personalized.sections.slice(0, 3)) {
      sections.push({ key: section.key, title: section.title, reason: section.reason, items: section.items as typeof latest });
      for (const item of section.items) used.add(item.id);
    }
  }
  const take = (items: typeof latest, limit: number) => {
    const out: typeof latest = [];
    for (const item of items) {
      if (used.has(item.id)) continue;
      out.push(item);
      used.add(item.id);
      if (out.length >= limit) break;
    }
    return out;
  };
  const add = (key: string, title: string, reason: string, items: typeof latest, limit: number) => {
    const selected = take(items, limit);
    if (selected.length) sections.push({ key, title, reason, items: selected });
  };
  add("latest", "Latest Productions", "The most recent work published on GadMediaHouse.", latest, 12);
  add("trending", "Trending Now", "The most viewed published productions.", trending, 10);
  add("documentaries", "Documentary videos", "Short and long-form documentary work.", documentaries, 8);
  add("highlights", "Event Highlight", "Short vertical moments.", highlights, 8);
  add("photography", "The Visual Experience", "Selected work from The Visual Experience.", photography, 8);
  add("audio", "Audio", "Music and sound productions.", audio, 8);

  return json({
    sections,
    featured,
    personalized: Boolean(personalized?.sections.length),
    optedOut: Boolean(personalized?.optedOut),
  });
}

function portContent(row: { content: unknown; draftContent: unknown }, preferDraft: boolean): Record<string, unknown> {
  // Visitors must only ever see the published snapshot. The owner sees the
  // draft so edits are not lost while working.
  const value = preferDraft ? row.draftContent ?? row.content : row.content;
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

/** Order-independent comparison so an unchanged draft never re-publishes. */
function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((entry) => stableJson(entry)).join(",")}]`;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

async function portfolioData(user: SessionUser | null) {
  const owner = user?.role === "OWNER";
  const setting = await prisma.siteSetting.findUnique({ where: { key: "portfolio" } });
  const published = Boolean(setting?.value && typeof setting.value === "object" && (setting.value as Record<string, unknown>).published);
  if (!published && !owner) return json({ published: false, sections: [], productions: [] });

  const sections = await prisma.portfolioSection.findMany({
    where: owner ? {} : { published: true, visible: true },
    orderBy: { order: "asc" },
  });
  const ids = new Set<string>();
  for (const section of sections) {
    const content = portContent(section, owner);
    if (Array.isArray(content.productionIds)) {
      for (const id of content.productionIds) if (typeof id === "string") ids.add(id);
    }
  }
  const productions = ids.size
    ? await prisma.production.findMany({ where: { id: { in: [...ids] }, status: "PUBLISHED" }, select: CARD_SELECT })
    : [];
  return json({
    published,
    sections: sections.map((section) => ({
      id: section.id,
      kind: section.kind,
      title: section.title,
      content: section.content,
      draftContent: owner ? section.draftContent : null,
      published: section.published,
      visible: section.visible,
      order: section.order,
    })),
    productions,
  });
}

async function blobUpload(request: NextRequest, owner: SessionUser) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) fail("Vercel Blob storage is not configured (BLOB_READ_WRITE_TOKEN missing). Add BLOB_READ_WRITE_TOKEN or use Cloudflare R2.", 503);
  const body = (await request.json()) as HandleUploadBody;
  try {
    const result = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async () => ({
        allowedContentTypes: ["video/*", "image/*", "audio/*", "application/pdf"],
        // 100 GB per file with multipart upload. Vercel Blob supports up to 5 TB.
        maximumSizeInBytes: 100 * 1024 * 1024 * 1024,
        addRandomSuffix: true,
        tokenPayload: JSON.stringify({ userId: owner.id }),
      }),
    });
    return json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error || "");
    if (/suspended|disabled|unauthorized|forbidden|token|store/i.test(message)) {
      fail("Vercel Blob storage is unavailable (the store may be suspended or the token is invalid). Existing Blob media is preserved; fix the Blob store/token or use Cloudflare R2.", 503);
    }
    fail(message || "Blob upload could not be started.", 500);
  }
}

/* ----------------------- local disk media (dev / self-host) ----------------------- */

const MEDIA_DIRS = new Set(["videos", "images", "audios", "documents"]);

/**
 * Stream uploaded files from public/uploads with HTTP range support so large
 * videos can be scrubbed and paused. On Vercel the client uploads to Blob and
 * these URLs are never used; /uploads/* is rewritten here for older records.
 */
async function serveLocalMedia(request: NextRequest, segments: string[], headOnly: boolean): Promise<Response> {
  if (segments.length !== 2 || !MEDIA_DIRS.has(segments[0])) fail("Media not found.", 404);
  const [folder, rawName] = segments;
  const name = path.basename(rawName);
  if (!name || name !== rawName) fail("Media not found.", 404);

  const filePath = path.join(process.cwd(), "public", "uploads", folder, name);
  const stat = await fs.stat(filePath).catch(() => null);
  if (!stat || !stat.isFile()) fail("Media not found.", 404);

  const total = stat.size;
  const headers: Record<string, string> = {
    "Content-Type": mimeForName(name),
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
  };

  const range = request.headers.get("range");
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (match) {
      let start = match[1] ? Number(match[1]) : 0;
      let end = match[2] ? Number(match[2]) : total - 1;
      if (!match[1] && match[2]) {
        start = Math.max(0, total - Number(match[2]));
        end = total - 1;
      }
      if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= total) {
        return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${total}` } });
      }
      end = Math.min(end, total - 1);
      const length = end - start + 1;
      const partial = { ...headers, "Content-Length": String(length), "Content-Range": `bytes ${start}-${end}/${total}` };
      if (headOnly) return new Response(null, { status: 206, headers: partial });
      const stream = fsSync.createReadStream(filePath, { start, end });
      return new Response(Readable.toWeb(stream) as ReadableStream, { status: 206, headers: partial });
    }
  }

  const full = { ...headers, "Content-Length": String(total) };
  if (headOnly) return new Response(null, { status: 200, headers: full });
  return new Response(Readable.toWeb(fsSync.createReadStream(filePath)) as ReadableStream, { status: 200, headers: full });
}

async function handle(request: NextRequest, context: { params: Promise<{ path?: string[] }> }) {
  const { path = [] } = await context.params;
  const route = path.join("/");
  const method = request.method.toUpperCase();
  const url = new URL(request.url);

  if (!["GET", "HEAD", "OPTIONS"].includes(method) && !assertSameOrigin(request)) {
    fail("Cross-origin request rejected.", 403);
  }

  // Live broadcasting has been retired. Existing records are preserved, but
  // no live page or API action can create, join or moderate a broadcast.
  if (route === "live" || route.startsWith("live/")) {
    fail("Live streaming is no longer available.", 410);
  }

  if ((method === "GET" || method === "HEAD") && path[0] === "media") {
    return serveLocalMedia(request, path.slice(1), method === "HEAD");
  }

  const user = await getCurrentUser();
  const ip = clientIp(request);

  /* --------------------------------- public -------------------------------- */
  if (method === "GET" && route === "bootstrap") {
    let dbConnected = true;
    let theme = await getTheme().catch(() => null);
    const notifications = user?.role === "OWNER"
      ? await prisma.notification.findMany({ orderBy: { createdAt: "desc" }, take: 8 }).catch(() => [])
      : [];
    const unread = user?.role === "OWNER" ? await prisma.notification.count({ where: { read: false } }).catch(() => 0) : 0;
    if (!theme) {
      dbConnected = false;
      theme = normalizeTheme(null);
    }
    const site = await prisma.siteSetting.findUnique({ where: { key: "site" } }).catch(() => null);
    const portfolio = await prisma.siteSetting.findUnique({ where: { key: "portfolio" } }).catch(() => null);
    return json({
      user: safeUser(user),
      theme,
      dbConnected,
      notifications,
      unread,
      config: {
        storage: storageMode(),
        r2Enabled: r2Enabled(),
        storageProviders: {
          vercelBlob: Boolean(process.env.BLOB_READ_WRITE_TOKEN),
          cloudflareR2: r2Enabled(),
          local: !process.env.VERCEL && !process.env.BLOB_READ_WRITE_TOKEN,
        },
        streamingConfigured: false,
        livekitMissing: [],
        maxUploadMb: uploadLimitMb(),
        site: site?.value || { name: "GadMediaHouse", ownerName: "Ishimwe Fabrice", tagline: "Stories worth keeping." },
        portfolioPublished: Boolean((portfolio?.value as Record<string, unknown> | null)?.published),
      },
    });
  }

  if (method === "GET" && route === "theme") return json({ theme: await getTheme() });
  if (method === "GET" && route === "site") {
    const rows = await prisma.siteSetting.findMany({ where: { key: { in: ["site", "portfolio"] } } });
    return json({ settings: Object.fromEntries(rows.map((row) => [row.key, row.value])) });
  }
  if (method === "GET" && route === "home") return homeData(user);
  if (method === "GET" && route === "recommendations") {
    if (!user) return json({ optedOut: false, sections: [] });
    return json(await personalizedRecommendations(user.id));
  }
  if (method === "GET" && route === "content") return listContent(request, user);
  if (method === "GET" && route === "categories") {
    const rows = await prisma.production.groupBy({
      by: ["category"],
      where: { status: "PUBLISHED" },
      _count: { _all: true },
      orderBy: { _count: { category: "desc" } },
      take: 100,
    });
    return json({ categories: rows.map((row) => ({ category: row.category, count: row._count._all })) });
  }
  if (method === "GET" && route.startsWith("content/")) {
    return contentDetail(decodeURIComponent(route.slice("content/".length)), user);
  }
  if (method === "GET" && route === "related") {
    const id = url.searchParams.get("id") || "";
    const base = await prisma.production.findUnique({ where: { id }, select: { category: true, type: true } });
    if (!base) return json({ items: [] });
    return json({
      items: await prisma.production.findMany({
        where: { status: "PUBLISHED", id: { not: id }, OR: [{ category: base.category }, { type: base.type }] },
        select: CARD_SELECT,
        orderBy: [{ publishedAt: "desc" }],
        take: 8,
      }),
    });
  }
  if (method === "GET" && route === "music") {
    const tracks = await prisma.production.findMany({
      where: { status: "PUBLISHED", type: "AUDIO", inMusicLibrary: true },
      select: { ...CARD_SELECT, artist: true },
      orderBy: [{ isDefaultTrack: "desc" }, { publishedAt: "desc" }],
    });
    return json({ tracks });
  }
  if (method === "GET" && route === "comments") {
    const productionId = url.searchParams.get("productionId") || "";
    const rows = await prisma.comment.findMany({
      where: { productionId, status: "VISIBLE" },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { user: { select: { id: true, name: true } } },
    });
    return json({ items: rows, total: rows.length });
  }
  if (method === "GET" && route === "portfolio") return portfolioData(user);
  if (method === "GET" && route === "live") {
    const streams = await prisma.liveStream.findMany({ orderBy: { createdAt: "desc" }, take: 12 });
    const withRoom = streams.map((stream) => ({ ...stream, roomName: liveRoomName(stream.id) }));
    const active = withRoom.find((stream) => stream.status === "LIVE") || null;
    const comments = active
      ? await prisma.liveComment.findMany({ where: { liveStreamId: active.id, hidden: false }, orderBy: { createdAt: "desc" }, take: 60 })
      : [];
    return json({ streams: withRoom, active, comments: comments.reverse() });
  }
  if (method === "GET" && route === "live/comments") {
    const streamId = url.searchParams.get("streamId") || "";
    const rows = await prisma.liveComment.findMany({ where: { liveStreamId: streamId, hidden: false }, orderBy: { createdAt: "desc" }, take: 100 });
    return json({ items: rows.reverse() });
  }
  if (method === "GET" && route === "live/participants") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    const config = requireLiveKit();
    const streamId = url.searchParams.get("streamId") || "";
    const stream = await prisma.liveStream.findUnique({ where: { id: streamId }, select: { id: true, status: true } });
    if (!stream) fail("Broadcast not found.", 404);
    try {
      const participants = await roomService(config).listParticipants(liveRoomName(stream.id));
      return json({
        items: participants
          .map((participant) => ({
            identity: participant.identity,
            name: participant.name || participant.identity,
            state: participant.state,
            joinedAt: Number(participant.joinedAt) * 1000,
            isPublisher: participant.isPublisher,
            tracks: participant.tracks.filter((track) => track.type === TrackType.AUDIO || track.type === TrackType.VIDEO).length,
          }))
          .sort((a, b) => a.joinedAt - b.joinedAt),
      });
    } catch {
      // The room is created the moment the host goes live, so an empty room
      // before then is a normal state, not an error.
      return json({ items: [] });
    }
  }
  if (method === "GET" && route === "download") {
    const token = url.searchParams.get("token") || "";
    const payload = verifyDownloadLinkToken(token);
    if (!payload) fail("This download link is invalid or has expired.", 403);
    const request_ = await prisma.downloadRequest.findUnique({ where: { id: payload.requestId }, include: { production: true } });
    if (!request_ || request_.status !== "APPROVED") fail("This download is not approved.", 403);
    if (!request_.tokenExpiresAt || request_.tokenExpiresAt < new Date()) fail("This download link has expired. Request access again.", 403);
    if (!request_.production.downloadAllowed || !request_.production.mediaUrl) fail("This production is not available for download.", 403);
    await prisma.downloadRequest.update({ where: { id: request_.id }, data: { downloadCount: { increment: 1 } } });
    await logActivity("download.completed", `${request_.production.title} (${request_.email})`);
    return Response.redirect(request_.production.mediaUrl, 302);
  }

  /* ---------------------------------- auth --------------------------------- */
  if (method === "POST" && route === "auth/login") {
    if (!rateLimit(`login:${ip}`, 12, 10 * 60_000)) fail("Too many attempts. Try again later.", 429);
    const body = await readJson<{ email?: string; password?: string }>(request);
    const email = normalizeEmail(body.email);
    const password = typeof body.password === "string" ? body.password : "";
    if (!isValidEmail(email) || !password) fail("Enter a valid email and password.");
    const found = await prisma.user.findUnique({ where: { email } });
    if (!found || !(await verifyPassword(password, found.passwordHash))) fail("Invalid email or password.", 401);
    await createSession(found.id);
    if (found.role === "OWNER") await logActivity("owner.login", "Owner signed in", found);
    return json({ user: safeUser({ ...found, emailVerified: found.emailVerified, personalizationOptOut: found.personalizationOptOut } as SessionUser) });
  }

  if (method === "POST" && route === "auth/logout") {
    await destroySession();
    return json({ ok: true });
  }

  if (method === "POST" && route === "auth/register") {
    if (!rateLimit(`register:${ip}`, 6, 60 * 60_000)) fail("Too many accounts created from this network. Try again later.", 429);
    const body = await readJson<{ email?: string; password?: string; name?: string }>(request);
    const email = normalizeEmail(body.email);
    const password = typeof body.password === "string" ? body.password : "";
    const name = str(body.name, 80) || null;
    if (!isValidEmail(email)) fail("Enter a valid email address.");
    if (password.length < 10) fail("Choose a password with at least 10 characters.");
    const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (existing) fail("An account with that email already exists. Sign in instead.", 409);
    const account = await prisma.user.create({
      data: { email, name, passwordHash: await hashPassword(password), role: "VISITOR", emailVerified: true },
    });
    await createSession(account.id);
    await logActivity("viewer.registered", "Viewer created an account", account);
    return json({ user: safeUser(account as SessionUser) });
  }

  if (method === "PATCH" && route === "auth/profile") {
    if (!user) fail("Sign in first.", 401);
    const body = await readJson<{
      name?: string;
      personalizationOptOut?: boolean;
      email?: string;
      password?: string;
      currentPassword?: string;
    }>(request);
    const data: Prisma.UserUpdateInput = {};
    if (typeof body.name === "string") data.name = str(body.name, 80) || null;
    if (typeof body.personalizationOptOut === "boolean") data.personalizationOptOut = body.personalizationOptOut;

    const wantsEmail = body.email !== undefined;
    const wantsPassword = body.password !== undefined;
    if (wantsEmail || wantsPassword) {
      if (user.role !== "OWNER") fail("Only the owner can change account credentials.", 403);
      if (!rateLimit(`credentials:${user.id}`, 8, 15 * 60_000)) fail("Too many credential changes. Try again later.", 429);
      const account = await prisma.user.findUnique({
        where: { id: user.id },
        select: { id: true, email: true, passwordHash: true },
      });
      if (!account) fail("Account not found.", 404);
      if (typeof body.currentPassword !== "string" || !(await verifyPassword(body.currentPassword, account.passwordHash))) {
        fail("Your current password is incorrect.", 403);
      }
      if (wantsEmail) {
        const nextEmail = normalizeEmail(body.email);
        if (!isValidEmail(nextEmail)) fail("Enter a valid email address.");
        if (nextEmail !== account.email) {
          const taken = await prisma.user.findUnique({ where: { email: nextEmail }, select: { id: true } });
          if (taken && taken.id !== account.id) fail("That email is already in use.", 409);
          data.email = nextEmail;
        }
      }
      if (wantsPassword) {
        if (typeof body.password !== "string" || body.password.length < 10) fail("Choose a password with at least 10 characters.");
        data.passwordHash = await hashPassword(body.password);
      }
    }

    if (body.personalizationOptOut === true) {
      await prisma.viewEvent.deleteMany({ where: { userId: user.id } });
      await prisma.viewerInterest.deleteMany({ where: { userId: user.id } });
    }

    let updated;
    try {
      updated = await prisma.user.update({ where: { id: user.id }, data });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        fail("That email is already in use.", 409);
      }
      throw error;
    }
    if (data.email) await logActivity("owner.email_changed", `Email updated from ${user.email}`, user);
    if (data.passwordHash) await logActivity("owner.password_changed", "Owner password updated", user);
    return json({ user: safeUser(updated as SessionUser) });
  }

  /* -------------------------------- interactions --------------------------- */
  if (method === "POST" && route === "events") {
    const body = await readJson<{ kind?: string; productionId?: string; category?: string }>(request);
    const kind = str(body.kind, 20) || "view";
    let category = str(body.category, 120) || null;
    let productionId: string | null = str(body.productionId, 40) || null;
    if (productionId) {
      const production = await prisma.production.findUnique({ where: { id: productionId }, select: { category: true, status: true } });
      if (!production || production.status !== "PUBLISHED") productionId = null;
      else category = production.category;
    }
    if (!rateLimit(`event:${ip}:${productionId || category || kind}`, 1, 30_000)) return json({ ok: true, throttled: true });
    await prisma.viewEvent.create({ data: { userId: user?.id || null, productionId, category, kind } });
    if (user && category && ["view", "audio"].includes(kind)) {
      await prisma.viewerInterest.upsert({
        where: { userId_category: { userId: user.id, category } },
        update: { weight: { increment: kind === "audio" ? 2 : 1 } },
        create: { userId: user.id, category, weight: kind === "audio" ? 2 : 1 },
      });
    }
    if (kind === "view" && productionId) {
      await prisma.production.update({ where: { id: productionId }, data: { viewCount: { increment: 1 } } }).catch(() => undefined);
    }
    return json({ ok: true });
  }

  if (method === "POST" && route === "like") {
    const viewer = await requireViewer();
    if (!viewer) fail("Sign in to like productions.", 401);
    const body = await readJson<{ productionId?: string }>(request);
    const productionId = str(body.productionId, 40);
    const production = await prisma.production.findUnique({ where: { id: productionId }, select: { id: true, category: true, likeCount: true, title: true } });
    if (!production) fail("Production not found.", 404);
    const existing = await prisma.like.findUnique({ where: { productionId_userId: { productionId, userId: viewer.id } } });
    const result = await prisma.$transaction(async (tx) => {
      if (existing) {
        await tx.like.delete({ where: { id: existing.id } });
        await tx.production.update({ where: { id: productionId }, data: { likeCount: { decrement: 1 } } });
        return { liked: false, likeCount: Math.max(0, production.likeCount - 1) };
      }
      await tx.like.create({ data: { productionId, userId: viewer.id } });
      await tx.production.update({ where: { id: productionId }, data: { likeCount: { increment: 1 } } });
      return { liked: true, likeCount: production.likeCount + 1 };
    });
    if (result.liked) {
      await prisma.viewerInterest.upsert({
        where: { userId_category: { userId: viewer.id, category: production.category } },
        update: { weight: { increment: 5 } },
        create: { userId: viewer.id, category: production.category, weight: 5 },
      });
      await prisma.viewEvent.create({ data: { userId: viewer.id, productionId, category: production.category, kind: "like" } });
    }
    return json(result);
  }

  if (method === "POST" && route === "comments") {
    const viewer = await requireViewer();
    if (!viewer) fail("Sign in to comment.", 401);
    if (!rateLimit(`comment:${viewer.id}`, 6, 60_000)) fail("You are commenting too quickly.", 429);
    const body = await readJson<{ productionId?: string; body?: string }>(request);
    const productionId = str(body.productionId, 40);
    const text = str(body.body, 2000);
    if (text.length < 2) fail("Write a comment first.");
    const production = await prisma.production.findUnique({ where: { id: productionId }, select: { id: true, title: true, slug: true } });
    if (!production) fail("Production not found.", 404);
    const comment = await prisma.comment.create({
      data: { productionId, userId: viewer.id, body: text },
      include: { user: { select: { id: true, name: true } } },
    });
    await prisma.production.update({ where: { id: productionId }, data: { commentCount: { increment: 1 } } });
    await notifyOwner("COMMENT", "New comment", `${viewer.name || viewer.email} commented on "${production.title}".`, `/watch/${production.id}`);
    return json({ comment });
  }

  if (method === "DELETE" && route === "comments") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    const id = url.searchParams.get("id") || "";
    const action = url.searchParams.get("action") || "hide";
    const comment = await prisma.comment.findUnique({ where: { id }, select: { id: true, productionId: true, status: true } });
    if (!comment) fail("Comment not found.", 404);
    if (action === "delete") {
      await prisma.comment.delete({ where: { id } });
    } else {
      await prisma.comment.update({ where: { id }, data: { status: "HIDDEN" } });
    }
    if (comment.status === "VISIBLE") {
      await prisma.production.update({ where: { id: comment.productionId }, data: { commentCount: { decrement: 1 } } }).catch(() => undefined);
    }
    await logActivity("comment.moderated", `${action} ${id}`, owner);
    return json({ ok: true });
  }

  if (method === "POST" && route === "contact") {
    if (!rateLimit(`contact:${ip}`, 4, 10 * 60_000)) fail("Too many messages. Try again later.", 429);
    const body = await readJson<{ name?: string; email?: string; body?: string }>(request);
    const name = str(body.name, 100);
    const email = normalizeEmail(body.email);
    const message = str(body.body, 4000);
    if (!name || !isValidEmail(email) || message.length < 5) fail("Enter your name, a valid email and a message.");
    await prisma.contactMessage.create({ data: { name, email, body: message } });
    const preview = message.replace(/\s+/g, " ").trim().slice(0, 160);
    await notifyOwner("CONTACT", "New contact message", `${name} (${email}): ${preview}`, "/studio/messages").catch(() => undefined);
    return json({ ok: true });
  }

  /* ------------------------------- downloads ------------------------------- */
  if (method === "POST" && route === "downloads/request") {
    const viewer = await requireViewer();
    if (!viewer) return json({ error: "Sign in before requesting a download." }, 401);
    if (!rateLimit(`dlreq:${viewer.id}`, 8, 60 * 60_000)) fail("Too many download requests. Try again later.", 429);
    const body = await readJson<{ productionId?: string; note?: string }>(request);
    const productionId = str(body.productionId, 40);
    const email = viewer.email;
    const production = await prisma.production.findUnique({ where: { id: productionId }, select: { id: true, title: true, downloadAllowed: true, status: true, sourceType: true } });
    if (!production || production.status !== "PUBLISHED") fail("Production not found.", 404);
    if (production.sourceType === "youtube_embed") fail("Downloads are not available for YouTube embeds.", 403);
    if (!production.downloadAllowed) fail("The owner has not enabled downloads for this production.", 403);
    const existing = await prisma.downloadRequest.findFirst({
      where: { productionId, userId: viewer.id, status: { in: ["PENDING", "APPROVED"] } },
      orderBy: { requestedAt: "desc" },
    });
    if (existing) return json({ request: existing, existing: true });
    const created = await prisma.downloadRequest.create({
      data: { productionId, userId: viewer.id, email, note: str(body.note, 500) || null },
      include: { production: { select: { id: true, title: true, slug: true, type: true, thumbnailUrl: true } } },
    });
    await notifyOwner("DOWNLOAD_REQUEST", "New download request", `${email} requested “${production.title}”.`, "/studio/requests");
    return json({ request: created });
  }

  if (method === "GET" && route === "downloads/mine") {
    if (!user) fail("Sign in first.", 401);
    const rows = await prisma.downloadRequest.findMany({
      where: { userId: user.id },
      orderBy: { requestedAt: "desc" },
      include: { production: { select: { id: true, title: true, slug: true, type: true, thumbnailUrl: true } } },
    });
    return json({
      items: rows.map((row) => ({
        ...row,
        downloadUrl:
          row.status === "APPROVED" && row.tokenExpiresAt && row.tokenExpiresAt > new Date()
            ? `/api/download?token=${encodeURIComponent(createDownloadLinkToken(row.id, row.tokenExpiresAt))}`
            : null,
      })),
    });
  }

  if (method === "GET" && route === "downloads") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    const status = url.searchParams.get("status");
    const rows = await prisma.downloadRequest.findMany({
      where: status ? { status: status as never } : {},
      orderBy: { requestedAt: "desc" },
      take: 200,
      include: {
        production: { select: { id: true, title: true, slug: true, type: true, thumbnailUrl: true } },
        user: { select: { id: true, email: true, name: true } },
      },
    });
    return json({ items: rows });
  }

  if (method === "POST" && route === "downloads/decide") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    const body = await readJson<{ id?: string; decision?: string; note?: string }>(request);
    const id = str(body.id, 40);
    const decision = body.decision === "APPROVE" ? "APPROVED" : body.decision === "REJECT" ? "REJECTED" : "";
    if (!id || !decision) fail("Choose approve or reject.");
    const existing = await prisma.downloadRequest.findUnique({ where: { id }, include: { production: true } });
    if (!existing) fail("Request not found.", 404);
    if (decision === "APPROVED" && (existing.production as { sourceType?: string | null }).sourceType === "youtube_embed") fail("Downloads are not available for YouTube embeds.", 403);
    if (decision === "APPROVED") {
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
      const token = createDownloadLinkToken(existing.id, expiresAt);
      await prisma.downloadRequest.update({
        where: { id },
        data: { status: "APPROVED", decidedAt: new Date(), decidedById: owner.id, tokenExpiresAt: expiresAt, tokenHash: sha256(token), note: str(body.note, 500) || null },
      });
    } else {
      await prisma.downloadRequest.update({
        where: { id },
        data: { status: "REJECTED", decidedAt: new Date(), decidedById: owner.id, note: str(body.note, 500) || null },
      });
    }
    await logActivity(`download.${decision.toLowerCase()}`, `${existing.production.title} → ${existing.email}`, owner);
    return json({ ok: true });
  }

  /* -------------------------------- library -------------------------------- */
  if (method === "GET" && route === "library") {
    if (!user) fail("Sign in first.", 401);
    const [likes, downloads, history, comments] = await Promise.all([
      prisma.like.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 60, include: { production: { select: CARD_SELECT } } }),
      prisma.downloadRequest.findMany({ where: { userId: user.id }, orderBy: { requestedAt: "desc" }, take: 60, include: { production: { select: { id: true, title: true, slug: true, type: true, thumbnailUrl: true } } } }),
      prisma.viewEvent.findMany({ where: { userId: user.id, kind: "view", productionId: { not: null } }, orderBy: { createdAt: "desc" }, take: 80, distinct: ["productionId"], include: { production: { select: CARD_SELECT } } }),
      prisma.comment.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 60, include: { production: { select: { id: true, title: true, slug: true, type: true, thumbnailUrl: true } } } }),
    ]);
    return json({
      likes: likes.map((row) => row.production).filter(Boolean),
      downloads,
      history: history.map((row) => row.production).filter(Boolean),
      comments,
    });
  }

  if (method === "GET" && route === "interests") {
    if (!user) fail("Sign in first.", 401);
    const [interests, categories] = await Promise.all([
      prisma.viewerInterest.findMany({ where: { userId: user.id }, orderBy: { weight: "desc" } }),
      prisma.production.groupBy({ by: ["category"], where: { status: "PUBLISHED" }, _count: { _all: true }, orderBy: { _count: { category: "desc" } } }),
    ]);
    return json({ interests, categories: categories.map((row) => ({ category: row.category, count: row._count._all })), optOut: user.personalizationOptOut });
  }

  if (method === "PUT" && route === "interests") {
    const viewer = await requireViewer();
    if (!viewer) fail("Sign in to manage personalization.", 401);
    const body = await readJson<{ categories?: string[]; optOut?: boolean }>(request);
    const categories = Array.isArray(body.categories) ? body.categories.map((c) => str(c, 120)).filter(Boolean).slice(0, 30) : [];
    await prisma.$transaction([
      prisma.viewerInterest.deleteMany({ where: { userId: viewer.id } }),
      ...(categories.length
        ? [prisma.viewerInterest.createMany({ data: categories.map((category) => ({ userId: viewer.id, category, weight: 4 })), skipDuplicates: true })]
        : []),
      prisma.user.update({ where: { id: viewer.id }, data: { personalizationOptOut: Boolean(body.optOut) } }),
    ]);
    return json({ ok: true });
  }

  if (method === "POST" && route === "personalization/clear") {
    if (!user) fail("Sign in first.", 401);
    const body = await readJson<{ what?: string }>(request);
    if (body.what === "history" || body.what === "all") await prisma.viewEvent.deleteMany({ where: { userId: user.id } });
    if (body.what === "interests" || body.what === "all") await prisma.viewerInterest.deleteMany({ where: { userId: user.id } });
    await logActivity("personalization.cleared", `Cleared ${body.what || "all"}`, user);
    return json({ ok: true });
  }

  /* ------------------------------ notifications ---------------------------- */
  if (method === "GET" && route === "notifications") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    const [items, unread] = await Promise.all([
      prisma.notification.findMany({ orderBy: { createdAt: "desc" }, take: 60 }),
      prisma.notification.count({ where: { read: false } }),
    ]);
    return json({ items, unread });
  }
  if (method === "POST" && route === "notifications/read") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    const body = await readJson<{ id?: string; all?: boolean }>(request);
    if (body.all) await prisma.notification.updateMany({ where: { read: false }, data: { read: true } });
    else if (body.id) await prisma.notification.update({ where: { id: str(body.id, 40) }, data: { read: true } });
    return json({ ok: true });
  }

  /* --------------------------------- portfolio ----------------------------- */
  if (method === "POST" && route === "portfolio") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    const body = await readJson<{ kind?: string; title?: string; content?: Record<string, unknown> }>(request);
    const kind = str(body.kind, 40);
    if (!kind) fail("Choose a section type.");
    const count = await prisma.portfolioSection.count();
    const section = await prisma.portfolioSection.create({
      data: {
        kind,
        title: str(body.title, 120) || "New section",
        content: (body.content || { heading: str(body.title, 120) || "New section" }) as object,
        draftContent: (body.content || { heading: str(body.title, 120) || "New section" }) as object,
        order: count,
      },
    });
    await logActivity("portfolio.section.added", section.title, owner);
    return json({ section });
  }
  if (method === "PATCH" && route === "portfolio") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    const body = await readJson<{ id?: string; title?: string; content?: Record<string, unknown>; visible?: boolean; order?: number }>(request);
    const id = str(body.id, 40);
    if (!id) fail("Section id is required.");
    const section = await prisma.portfolioSection.update({
      where: { id },
      data: {
        ...(typeof body.title === "string" ? { title: str(body.title, 120) } : {}),
        ...(body.content && typeof body.content === "object" ? { draftContent: body.content as object } : {}),
        ...(typeof body.visible === "boolean" ? { visible: body.visible } : {}),
        ...(typeof body.order === "number" ? { order: clampInt(body.order, 0, 0, 500) } : {}),
      },
    });
    return json({ section });
  }
  if (method === "DELETE" && route === "portfolio") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    const id = url.searchParams.get("id") || "";
    await prisma.portfolioSection.delete({ where: { id } });
    await logActivity("portfolio.section.removed", id, owner);
    return json({ ok: true });
  }
  if (method === "POST" && route === "portfolio/reorder") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    const body = await readJson<{ ids?: string[] }>(request);
    const ids = Array.isArray(body.ids) ? body.ids.filter((id) => typeof id === "string") : [];
    await prisma.$transaction(ids.map((id, index) => prisma.portfolioSection.update({ where: { id }, data: { order: index } })));
    return json({ ok: true });
  }
  if (method === "POST" && route === "portfolio/publish") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    const body = await readJson<{ sections?: Array<{ id?: string; title?: string; content?: Record<string, unknown>; visible?: boolean }> }>(request);
    const incoming = Array.isArray(body.sections)
      ? body.sections.filter((item) => item && typeof item.id === "string")
      : null;
    const [sections, setting] = await Promise.all([
      prisma.portfolioSection.findMany(),
      prisma.siteSetting.findUnique({ where: { key: "portfolio" } }),
    ]);
    const alreadyPublished = Boolean(setting?.value && typeof setting.value === "object" && (setting.value as Record<string, unknown>).published);
    const patches = new Map<string, { title?: string; content?: Record<string, unknown>; visible?: boolean }>();
    for (const item of incoming || []) {
      const id = String(item.id);
      if (!sections.some((section) => section.id === id)) continue;
      patches.set(id, {
        ...(typeof item.title === "string" ? { title: str(item.title, 120) } : {}),
        ...(item.content && typeof item.content === "object" ? { content: item.content } : {}),
        ...(typeof item.visible === "boolean" ? { visible: item.visible } : {}),
      });
    }
    const effective = sections.map((section) => {
      const patch = patches.get(section.id);
      return {
        ...section,
        nextContent: patch?.content ?? section.draftContent ?? section.content,
        nextVisible: patch?.visible ?? section.visible,
        nextTitle: patch?.title ?? section.title,
        patched: Boolean(patch),
      };
    });
    const visibleIds = new Set<string>();
    let changed = !alreadyPublished;
    for (const section of effective) {
      if (section.published !== section.nextVisible) changed = true;
      if (stableJson(section.nextContent) !== stableJson(section.content)) changed = true;
      if (section.title !== section.nextTitle) changed = true;
      if (!section.nextVisible) continue;
      const content = section.nextContent as Record<string, unknown>;
      if (Array.isArray(content?.productionIds)) {
        for (const id of content.productionIds) if (typeof id === "string") visibleIds.add(id);
      }
    }
    if (!changed && visibleIds.size) {
      const unpublished = await prisma.production.count({
        where: { id: { in: [...visibleIds] }, status: { not: "PUBLISHED" } },
      });
      if (unpublished > 0) changed = true;
    }
    // Publishing an already-published portfolio with no edits must not create
    // another activity entry or touch the database again.
    if (!changed) return json({ ok: true, changed: false });
    await prisma.$transaction([
      ...effective.map((section) =>
        prisma.portfolioSection.update({
          where: { id: section.id },
          data: {
            content: section.nextContent as object,
            // Keep the draft in sync so the editor and the public snapshot
            // never disagree after a publish.
            ...(section.patched && patches.get(section.id)?.content ? { draftContent: section.nextContent as object } : {}),
            published: section.nextVisible,
            ...(section.patched && patches.get(section.id)?.visible !== undefined ? { visible: section.nextVisible } : {}),
            ...(section.patched && patches.get(section.id)?.title !== undefined ? { title: section.nextTitle } : {}),
          },
        })
      ),
      prisma.siteSetting.upsert({ where: { key: "portfolio" }, update: { value: { published: true } }, create: { key: "portfolio", value: { published: true } } }),
      // Anything shown inside a published portfolio is visible to everyone,
      // even if the owner forgot to publish that single production.
      prisma.production.updateMany({
        where: { id: { in: [...visibleIds] }, status: { not: "PUBLISHED" } },
        data: { status: "PUBLISHED", publishedAt: new Date() },
      }),
    ]);
    await logActivity("portfolio.published", "Portfolio published", owner);
    return json({ ok: true, changed: true });
  }
  if (method === "POST" && route === "portfolio/unpublish") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    await prisma.siteSetting.upsert({ where: { key: "portfolio" }, update: { value: { published: false } }, create: { key: "portfolio", value: { published: false } } });
    await logActivity("portfolio.unpublished", "Portfolio hidden from visitors", owner);
    return json({ ok: true });
  }

  /* ------------------------------- productions ----------------------------- */
  if (method === "GET" && (route === "productions" || route === "productions/all")) {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    const url2 = new URL(request.url);
    const where = cardWhere(url2.searchParams, true);
    const items = await prisma.production.findMany({
      where,
      orderBy: [{ updatedAt: "desc" }],
      take: clampInt(url2.searchParams.get("limit"), 60, 1, 200),
      include: { parts: { orderBy: { order: "asc" } }, chapters: { orderBy: { order: "asc" } }, _count: { select: { comments: true, likes: true, downloads: true } } },
    });
    return json({ items });
  }

  if (method === "POST" && route === "productions") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    const body = await readJson<Record<string, unknown>>(request);
    const type = String(body.type || "") as "VIDEO" | "HIGHLIGHT" | "DOCUMENTARY" | "AUDIO" | "IMAGE";
    if (!["VIDEO", "HIGHLIGHT", "DOCUMENTARY", "AUDIO", "IMAGE"].includes(type)) fail("Choose a valid production type.");
    const title = cleanText(body.title, 160);
    if (title.length < 2) fail("A title is required.");
    let mediaUrl = str(body.mediaUrl, 1200) || null;
    const thumbnailUrl = str(body.thumbnailUrl, 1200) || null;
    const sourceTypeRaw = str(body.sourceType, 40).toLowerCase();
    let sourceUrl = str(body.sourceUrl, 1200) || null;
    const externalId = str(body.externalId, 120) || null;
    const allowedSourceTypes = new Set(["upload", "vercel_blob", "cloudflare_r2", "youtube_embed", "direct_url"]);
    const sourceType = allowedSourceTypes.has(sourceTypeRaw) ? sourceTypeRaw : (sourceUrl ? "direct_url" : "upload");
    if (sourceType === "youtube_embed") {
      if (!externalId) fail("A valid YouTube video ID is required.");
      if (!/^[a-zA-Z0-9_-]{6,20}$/.test(externalId)) fail("Invalid YouTube video ID.");
      // Store the canonical, official URLs rather than trusting arbitrary input.
      sourceUrl = `https://www.youtube.com/watch?v=${externalId}`;
      mediaUrl = youtubeEmbedUrl(externalId);
    }
    if (sourceType === "direct_url") {
      const candidate = sourceUrl || mediaUrl || "";
      if (!isRecognizedVideoUrl(candidate)) fail("A valid direct .mp4/.webm video URL is required.");
      sourceUrl = sourceUrl || candidate;
      mediaUrl = mediaUrl || candidate;
    }
    if (["VIDEO", "HIGHLIGHT", "DOCUMENTARY", "AUDIO"].includes(type) && !mediaUrl && sourceType !== "youtube_embed") fail("Upload the media file before saving.");
    if (type === "IMAGE" && !mediaUrl) fail("Upload the image before saving.");
    const status = ["DRAFT", "PUBLISHED", "SCHEDULED", "ARCHIVED"].includes(String(body.status)) ? (String(body.status) as "DRAFT" | "PUBLISHED" | "SCHEDULED" | "ARCHIVED") : "DRAFT";
    const slug = await uniqueSlug(title);
    const created = await prisma.production.create({
      data: {
        slug,
        type,
        title,
        description: cleanText(body.description, 20000),
        category: cleanText(body.category, 120) || "General",
        thumbnailUrl,
        mediaUrl,
        storageKey: str(body.storageKey, 600) || null,
        sourceType,
        sourceUrl,
        externalId,
        artist: str(body.artist, 160) || null,
        captionsUrl: str(body.captionsUrl, 1200) || null,
        duration: body.duration ? clampInt(body.duration, 0, 0, 60 * 60 * 24) : null,
        status,
        processing: mediaUrl || sourceType === "youtube_embed" ? "READY" : "PENDING",
        publishedAt: status === "PUBLISHED" ? new Date() : null,
        scheduledAt: body.scheduledAt ? new Date(String(body.scheduledAt)) : null,
        downloadAllowed: sourceType === "youtube_embed" ? false : Boolean(body.downloadAllowed),
        featured: Boolean(body.featured),
        inMusicLibrary: type === "AUDIO" && Boolean(body.inMusicLibrary),
        isDefaultTrack: type === "AUDIO" && Boolean(body.isDefaultTrack),
        docLength: ["DOCUMENTARY", "VIDEO", "HIGHLIGHT"].includes(type) ? (body.docLength === "LONG" ? "LONG" : "SHORT") : null,
        collection: str(body.collection, 120) || (type === "IMAGE" ? "Fashion" : null),
        sortOrder: clampInt(body.sortOrder, 0, 0, 500),
      },
    });
    if (created.isDefaultTrack) {
      await prisma.production.updateMany({ where: { id: { not: created.id }, isDefaultTrack: true }, data: { isDefaultTrack: false } });
    }
    await notifyOwner("UPLOAD", "New production created", `${title} was saved as ${status.toLowerCase()}.`, `/studio/content`);
    await logActivity("production.created", `${type}: ${title}`, owner);
    return json({ production: created });
  }

  if (method === "PATCH" && route === "productions") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    const body = await readJson<Record<string, unknown>>(request);
    const id = str(body.id, 40);
    if (!id) fail("Production id is required.");
    const existing = await prisma.production.findUnique({ where: { id } });
    if (!existing) fail("Production not found.", 404);
    const status = ["DRAFT", "PUBLISHED", "SCHEDULED", "ARCHIVED"].includes(String(body.status))
      ? (String(body.status) as "DRAFT" | "PUBLISHED" | "SCHEDULED" | "ARCHIVED")
      : existing.status;
    const nextSourceType = typeof body.sourceType === "string" ? str(body.sourceType, 40).toLowerCase() : undefined;
    const allowedSourceTypes = new Set(["upload", "vercel_blob", "cloudflare_r2", "youtube_embed", "direct_url"]);
    if (nextSourceType && !allowedSourceTypes.has(nextSourceType)) fail("Invalid source type.");
    const effectiveSourceType = nextSourceType || (existing as { sourceType?: string | null }).sourceType || "upload";
    let externalIdValue = typeof body.externalId === "string" ? str(body.externalId, 120) || null : (existing as { externalId?: string | null }).externalId || null;
    let mediaUrlValue = typeof body.mediaUrl === "string" ? str(body.mediaUrl, 1200) || null : existing.mediaUrl;
    let sourceUrlValue = typeof body.sourceUrl === "string" ? str(body.sourceUrl, 1200) || null : (existing as { sourceUrl?: string | null }).sourceUrl || null;
    if (effectiveSourceType === "youtube_embed") {
      const idFrom = (value: string | null) => {
        if (!value) return null;
        try { return pickYouTubeId(new URL(value)); } catch { return null; }
      };
      const videoId = externalIdValue || idFrom(sourceUrlValue) || idFrom(mediaUrlValue) || "";
      if (!/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) fail("A valid YouTube video ID is required.");
      externalIdValue = videoId;
      sourceUrlValue = `https://www.youtube.com/watch?v=${videoId}`;
      mediaUrlValue = youtubeEmbedUrl(videoId);
    }
    if (effectiveSourceType === "direct_url") {
      const candidate = sourceUrlValue || mediaUrlValue || "";
      if (!isRecognizedVideoUrl(candidate)) fail("A valid direct .mp4/.webm video URL is required.");
      sourceUrlValue = candidate;
      mediaUrlValue = mediaUrlValue || candidate;
    }
    const data: Prisma.ProductionUpdateInput = {
      ...(typeof body.title === "string" ? { title: cleanText(body.title, 160) } : {}),
      ...(typeof body.description === "string" ? { description: cleanText(body.description, 20000) } : {}),
      ...(typeof body.category === "string" ? { category: cleanText(body.category, 120) || "General" } : {}),
      ...(typeof body.thumbnailUrl === "string" ? { thumbnailUrl: str(body.thumbnailUrl, 1200) || null } : {}),
      ...(typeof body.mediaUrl === "string" || effectiveSourceType === "youtube_embed" ? { mediaUrl: mediaUrlValue } : {}),
      ...(typeof body.storageKey === "string" ? { storageKey: str(body.storageKey, 600) || null } : {}),
      ...(nextSourceType ? { sourceType: nextSourceType } : {}),
      ...(typeof body.sourceUrl === "string" || effectiveSourceType === "youtube_embed" ? { sourceUrl: sourceUrlValue } : {}),
      ...(typeof body.externalId === "string" || effectiveSourceType === "youtube_embed" ? { externalId: externalIdValue } : {}),
      ...(typeof body.artist === "string" ? { artist: str(body.artist, 160) || null } : {}),
      ...(typeof body.captionsUrl === "string" ? { captionsUrl: str(body.captionsUrl, 1200) || null } : {}),
      ...(body.duration !== undefined ? { duration: body.duration ? clampInt(body.duration, 0, 0, 60 * 60 * 24) : null } : {}),
      status,
      ...(status === "PUBLISHED" && !existing.publishedAt ? { publishedAt: new Date() } : {}),
      ...(body.scheduledAt !== undefined ? { scheduledAt: body.scheduledAt ? new Date(String(body.scheduledAt)) : null } : {}),
      ...(typeof body.downloadAllowed === "boolean" ? { downloadAllowed: body.downloadAllowed } : {}),
      ...(typeof body.featured === "boolean" ? { featured: body.featured } : {}),
      ...(typeof body.inMusicLibrary === "boolean" ? { inMusicLibrary: body.inMusicLibrary } : {}),
      ...(typeof body.isDefaultTrack === "boolean" ? { isDefaultTrack: body.isDefaultTrack } : {}),
      ...(typeof body.docLength === "string" ? { docLength: body.docLength === "LONG" ? "LONG" : "SHORT" } : {}),
      ...(typeof body.collection === "string" ? { collection: str(body.collection, 120) || null } : {}),
      ...(typeof body.sortOrder === "number" ? { sortOrder: clampInt(body.sortOrder, 0, 0, 500) } : {}),
      processing: mediaUrlValue || effectiveSourceType === "youtube_embed" ? "READY" : existing.processing,
    };
    if (effectiveSourceType === "youtube_embed") data.downloadAllowed = false;
    const parts = Array.isArray(body.parts) ? body.parts : null;
    const chapters = Array.isArray(body.chapters) ? body.chapters : null;
    const updated = await prisma.$transaction(async (tx) => {
      if (parts) {
        await tx.productionPart.deleteMany({ where: { productionId: id } });
        if (parts.length) {
          await tx.productionPart.createMany({
            data: parts.slice(0, 100).map((part, index) => {
              const row = part as Record<string, unknown>;
              return {
                productionId: id,
                title: str(row.title, 160) || `Part ${index + 1}`,
                description: str(row.description, 5000),
                mediaUrl: str(row.mediaUrl, 1200) || null,
                thumbnailUrl: str(row.thumbnailUrl, 1200) || null,
                duration: row.duration ? clampInt(row.duration, 0, 0, 60 * 60 * 24) : null,
                order: index,
              };
            }),
          });
        }
      }
      if (chapters) {
        await tx.chapter.deleteMany({ where: { productionId: id } });
        if (chapters.length) {
          await tx.chapter.createMany({
            data: chapters.slice(0, 100).map((chapter, index) => {
              const row = chapter as Record<string, unknown>;
              return { productionId: id, title: str(row.title, 160) || `Chapter ${index + 1}`, startSeconds: clampInt(row.startSeconds, 0, 0, 86400), order: index };
            }),
          });
        }
      }
      return tx.production.update({ where: { id }, data, include: { parts: { orderBy: { order: "asc" } }, chapters: { orderBy: { order: "asc" } } } });
    });
    if (updated.isDefaultTrack) {
      await prisma.production.updateMany({ where: { id: { not: updated.id }, isDefaultTrack: true }, data: { isDefaultTrack: false } });
    }
    await logActivity("production.updated", `${updated.type}: ${updated.title}`, owner);
    return json({ production: updated });
  }

  if (method === "DELETE" && route === "productions") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    const id = url.searchParams.get("id") || "";
    const existing = await prisma.production.findUnique({ where: { id }, select: { title: true, type: true } });
    if (!existing) fail("Production not found.", 404);
    await prisma.production.delete({ where: { id } });
    await logActivity("production.deleted", `${existing.type}: ${existing.title}`, owner);
    return json({ ok: true });
  }

  if (method === "POST" && route === "productions/reorder") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    const body = await readJson<{ ids?: string[] }>(request);
    const ids = Array.isArray(body.ids) ? body.ids.filter((id) => typeof id === "string").slice(0, 200) : [];
    await prisma.$transaction(ids.map((id, index) => prisma.production.update({ where: { id }, data: { sortOrder: index } })));
    return json({ ok: true });
  }

  /* ------------------------------- video URL ------------------------------- */
  if (method === "POST" && route === "video-url/resolve") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    const body = await readJson<{ url?: string }>(request);
    try {
      const resolved = await resolveVideoUrl(str(body.url, 1200));
      return json({ resolved });
    } catch (error) {
      fail(error instanceof Error ? error.message : "Could not validate this video URL.", 400);
    }
  }

  /* ------------------------------- R2 uploads ------------------------------ */
  if (method === "POST" && route === "r2/presign") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    requireR2Configured();
    const body = await readJson<Record<string, unknown>>(request);
    const { key, type } = r2UploadRequest(body, R2_SINGLE_PUT_LIMIT);
    try {
      return json({ ...(await r2PresignPut(key, type)), provider: "cloudflare_r2" });
    } catch (error) {
      fail(error instanceof Error ? error.message : "Could not create an R2 upload URL.", 500);
    }
  }

  if (method === "POST" && route === "r2/multipart/create") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    requireR2Configured();
    const body = await readJson<Record<string, unknown>>(request);
    const { key, type } = r2UploadRequest(body, R2_MULTIPART_LIMIT);
    try {
      return json({ ...(await r2CreateMultipart(key, type)), provider: "cloudflare_r2" });
    } catch (error) {
      fail(error instanceof Error ? error.message : "Could not start the R2 multipart upload.", 500);
    }
  }

  if (method === "POST" && route === "r2/multipart/sign") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    requireR2Configured();
    const body = await readJson<{ key?: string; uploadId?: string; partNumber?: number }>(request);
    const key = str(body.key, 800);
    const uploadId = str(body.uploadId, 400);
    const partNumber = Number(body.partNumber);
    if (!key || !uploadId || !Number.isInteger(partNumber) || partNumber < 1 || partNumber > 10000) fail("Invalid multipart upload parameters.");
    try {
      return json({ url: await r2SignPart(key, uploadId, partNumber), partNumber });
    } catch (error) {
      fail(error instanceof Error ? error.message : "Could not sign the R2 upload part.", 500);
    }
  }

  if (method === "POST" && route === "r2/multipart/complete") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    requireR2Configured();
    const body = await readJson<{ key?: string; uploadId?: string; parts?: Array<{ ETag?: string; PartNumber?: number }> }>(request);
    const key = str(body.key, 800);
    const uploadId = str(body.uploadId, 400);
    const parts = Array.isArray(body.parts) ? body.parts : [];
    if (!key || !uploadId || parts.length === 0) fail("Missing multipart completion data.");
    const normalized = parts.map((part) => ({ ETag: String(part.ETag || ""), PartNumber: Number(part.PartNumber) }))
      .filter((part) => part.ETag && Number.isInteger(part.PartNumber) && part.PartNumber > 0);
    if (normalized.length === 0) fail("No valid upload parts were provided.");
    try {
      const result = await r2CompleteMultipart(key, uploadId, normalized);
      await logActivity("upload.saved", "R2: " + key, owner);
      return json({ ...result, provider: "cloudflare_r2" });
    } catch (error) {
      fail(error instanceof Error ? error.message : "Could not complete the R2 upload.", 500);
    }
  }

  if (method === "POST" && route === "r2/multipart/abort") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    requireR2Configured();
    const body = await readJson<{ key?: string; uploadId?: string }>(request);
    const key = str(body.key, 800);
    const uploadId = str(body.uploadId, 400);
    if (!key || !uploadId) fail("Missing multipart upload identifiers.");
    try {
      await r2AbortMultipart(key, uploadId);
      return json({ ok: true });
    } catch (error) {
      fail(error instanceof Error ? error.message : "Could not abort the R2 upload.", 500);
    }
  }

  /* --------------------------------- uploads ------------------------------- */
  if (method === "GET" && route === "upload/status") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    const uploadId = String(url.searchParams.get("uploadId") || "");
    const chunks = Number(url.searchParams.get("chunks"));
    try {
      return json({ completed: await listUploadChunks(uploadId, chunks) });
    } catch (error) {
      fail(error instanceof Error ? error.message : "Could not read the upload state.", 400);
    }
  }

  if (method === "POST" && route === "blob") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    return blobUpload(request, owner);
  }

  if (method === "POST" && route === "upload/chunk") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    const kind = String(url.searchParams.get("kind") || "").toLowerCase();
    if (!["video", "image", "audio", "document"].includes(kind)) fail("Invalid upload type.");
    const uploadId = String(url.searchParams.get("uploadId") || "");
    const index = Number(url.searchParams.get("index"));
    const totalChunks = Number(url.searchParams.get("chunks"));
    let name = "upload";
    try {
      name = decodeURIComponent(request.headers.get("x-file-name") || "upload");
    } catch {
      name = "upload";
    }
    const type = request.headers.get("x-file-type") || "application/octet-stream";
    if (!request.body) fail("No file data received.");
    try {
      await saveUploadChunk(request.body, {
        name,
        type,
        kind: kind as "video" | "image" | "audio" | "document",
        uploadId,
        index,
        totalChunks,
      });
      return json({ ok: true, index });
    } catch (error) {
      fail(error instanceof Error ? error.message : "Part of the upload failed.", 500);
    }
  }

  if (method === "POST" && route === "upload/complete") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    const body = await readJson<{ uploadId?: string; totalChunks?: number; kind?: string; name?: string; type?: string }>(request);
    const kind = String(body.kind || "").toLowerCase();
    if (!["video", "image", "audio", "document"].includes(kind)) fail("Invalid upload type.");
    try {
      const result = await finalizeChunkedUpload({
        uploadId: String(body.uploadId || ""),
        totalChunks: Number(body.totalChunks),
        kind: kind as "video" | "image" | "audio" | "document",
        name: String(body.name || "upload"),
        type: String(body.type || "application/octet-stream"),
      });
      await logActivity("upload.saved", `${body.name || "file"} (${Math.round(result.size / 1024)} KB)`, owner);
      return json(result);
    } catch (error) {
      fail(error instanceof Error ? error.message : "The upload could not be finished.", 500);
    }
  }

  if (method === "POST" && route === "upload") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    const kind = String(url.searchParams.get("kind") || "").toLowerCase();
    if (!["video", "image", "audio", "document"].includes(kind)) fail("Invalid upload type.");
    const typedKind = kind as "video" | "image" | "audio" | "document";
    const contentType = request.headers.get("content-type") || "";

    // Raw streamed upload (large files). The browser sends the file itself as
    // the request body so nothing is buffered in memory server-side.
    if (!contentType.includes("multipart/form-data")) {
      const name = decodeURIComponent(request.headers.get("x-file-name") || "upload");
      const type = request.headers.get("x-file-type") || contentType;
      if (!request.body) fail("No file received.");
      try {
        const result = await saveUploadStream(request.body, { name, type, kind: typedKind });
        await logActivity("upload.saved", `${name} (${Math.round(result.size / 1024)} KB)`, owner);
        return json(result);
      } catch (error) {
        fail(error instanceof Error ? error.message : "Upload failed.", 500);
      }
    }

    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) fail("No file received.");
    const invalid = validateFile(file as File, typedKind);
    if (invalid) fail(invalid);
    try {
      const result = await saveUpload(file as File, typedKind);
      await logActivity("upload.saved", `${file.name} (${Math.round(file.size / 1024)} KB)`, owner);
      return json(result);
    } catch (error) {
      fail(error instanceof Error ? error.message : "Upload failed.", 500);
    }
  }

  /* ---------------------------------- theme -------------------------------- */
  if (method === "PUT" && route === "theme") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    const body = await readJson<{ theme?: Record<string, unknown> }>(request);
    const saved = await saveTheme(body.theme || body);
    await logActivity("theme.saved", "Website appearance updated", owner);
    return json({ theme: saved });
  }

  if (method === "PATCH" && route === "site") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    const body = await readJson<{ site?: Record<string, unknown> }>(request);
    if (body.site && typeof body.site === "object") {
      await prisma.siteSetting.upsert({
        where: { key: "site" },
        update: { value: { ...(body.site as object) } },
        create: { key: "site", value: { ...(body.site as object) } },
      });
    }
    return json({ ok: true });
  }

  /* ----------------------------------- live -------------------------------- */
  if (method === "POST" && route === "live/token") {
    if (!assertSameOrigin(request)) fail("Cross-origin live token requests are blocked.", 403);
    const config = requireLiveKit();
    const body = await readJson<{ streamId?: string }>(request);
    const streamId = str(body.streamId, 40);
    if (!streamId) fail("Choose a broadcast first.");
    const stream = await prisma.liveStream.findUnique({ where: { id: streamId }, select: { id: true, status: true } });
    if (!stream) fail("Broadcast not found.", 404);
    const owner = await requireOwner();
    const viewer = owner ? null : await requireViewer();
    const isHost = Boolean(owner);
    if (!isHost && stream.status !== "LIVE") fail("This broadcast is not live yet.", 409);
    if (!rateLimit(`live-token:${viewer?.id || clientIp(request)}`, 20, 60_000)) {
      fail("Too many connection attempts. Wait a moment and try again.", 429);
    }
    const roomName = liveRoomName(stream.id);
    const identity = isHost
      ? `host-${owner!.id}`
      : viewer
        ? `viewer-${viewer.id}`
        : `guest-${crypto.randomUUID().slice(0, 12)}`;
    const name = isHost
      ? owner!.name || owner!.email.split("@")[0] || "Host"
      : viewer
        ? viewer.name || viewer.email.split("@")[0] || "Viewer"
        : "Guest";
    const token = new AccessToken(config.apiKey, config.apiSecret, { identity, name, ttl: "2h" });
    token.addGrant({
      roomJoin: true,
      room: roomName,
      canPublish: isHost,
      canSubscribe: true,
      canPublishData: isHost,
    });
    return json({
      token: await token.toJwt(),
      serverUrl: config.url,
      roomName,
      identity,
      name,
      role: isHost ? "host" : "viewer",
      expiresIn: 7200,
    });
  }

  if (method === "POST" && route === "live/participants") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    const config = requireLiveKit();
    const body = await readJson<{ streamId?: string; identity?: string; action?: string }>(request);
    const streamId = str(body.streamId, 40);
    const identity = str(body.identity, 120);
    const action = str(body.action, 20);
    const stream = await prisma.liveStream.findUnique({ where: { id: streamId }, select: { id: true } });
    if (!stream) fail("Broadcast not found.", 404);
    if (!identity) fail("Choose a participant first.");
    if (!["mute", "unmute", "remove"].includes(action)) fail("Unknown participant action.");
    const service = roomService(config);
    const room = liveRoomName(stream.id);
    try {
      if (action === "remove") {
        await service.removeParticipant(room, identity);
        return json({ ok: true });
      }
      const participants = await service.listParticipants(room);
      const participant = participants.find((item) => item.identity === identity);
      if (!participant) fail("That participant has already left.", 404);
      const tracks = participant.tracks.filter((track) => track.type === TrackType.AUDIO || track.type === TrackType.VIDEO);
      await Promise.all(tracks.map((track) => service.mutePublishedTrack(room, identity, track.sid, action === "mute")));
      return json({ ok: true });
    } catch (caught) {
      if (caught instanceof HttpError) throw caught;
      fail("The live room could not be updated. Check the LiveKit configuration and try again.", 502);
    }
  }

  if (method === "POST" && route === "live") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    const body = await readJson<Record<string, unknown>>(request);
    const action = String(body.action || "");
    const id = str(body.id, 40);
    if (action === "create") {
      const created = await prisma.liveStream.create({
        data: {
          title: str(body.title, 160) || "Untitled live broadcast",
          description: str(body.description, 5000),
          playbackUrl: str(body.playbackUrl, 1200) || null,
          embedUrl: str(body.embedUrl, 1200) || null,
        },
      });
      await notifyOwner("LIVESTREAM", "Live studio ready", `“${created.title}” was created but is not live yet.`, "/studio/live");
      return json({ stream: { ...created, roomName: liveRoomName(created.id) } });
    }
    const existing = await prisma.liveStream.findUnique({ where: { id } });
    if (!existing) fail("Broadcast not found.", 404);
    if (action === "start") {
      const config = requireLiveKit();
      try {
        await roomService(config).createRoom({
          name: liveRoomName(existing.id),
          emptyTimeout: 300,
          departureTimeout: 20,
          metadata: JSON.stringify({ title: str(body.title, 160) || existing.title }),
        });
      } catch {
        // An existing room is fine; the host may reconnect to a live broadcast.
      }
      const updated = await prisma.liveStream.update({
        where: { id },
        data: {
          status: "LIVE",
          startedAt: new Date(),
          title: str(body.title, 160) || existing.title,
          description: str(body.description, 5000) || existing.description,
          playbackUrl: str(body.playbackUrl, 1200) || existing.playbackUrl,
          embedUrl: str(body.embedUrl, 1200) || existing.embedUrl,
        },
      });
      await notifyOwner("LIVESTREAM", "Broadcast started", updated.title, "/live");
      await logActivity("live.started", updated.title, owner);
      return json({ stream: { ...updated, roomName: liveRoomName(updated.id) } });
    }
    if (action === "end") {
      const updated = await prisma.liveStream.update({
        where: { id },
        data: { status: "ENDED", endedAt: new Date(), recordingUrl: str(body.recordingUrl, 1200) || existing.recordingUrl },
      });
      const config = livekitConfig();
      if (config.missing.length === 0) {
        await roomService(config).deleteRoom(liveRoomName(updated.id)).catch(() => undefined);
      }
      await logActivity("live.ended", updated.title, owner);
      return json({ stream: { ...updated, roomName: liveRoomName(updated.id) } });
    }
    if (action === "update") {
      const updated = await prisma.liveStream.update({
        where: { id },
        data: {
          title: str(body.title, 160) || existing.title,
          description: typeof body.description === "string" ? str(body.description, 5000) : existing.description,
          playbackUrl: typeof body.playbackUrl === "string" ? str(body.playbackUrl, 1200) || null : existing.playbackUrl,
          embedUrl: typeof body.embedUrl === "string" ? str(body.embedUrl, 1200) || null : existing.embedUrl,
        },
      });
      return json({ stream: { ...updated, roomName: liveRoomName(updated.id) } });
    }
    fail("Unknown live action.");
  }

  if (method === "POST" && route === "live/comments") {
    const viewer = await requireViewer();
    if (!viewer) fail("Sign in to join the live chat.", 401);
    if (!rateLimit(`live:${viewer.id}`, 6, 20_000)) fail("Slow down a little.", 429);
    const body = await readJson<{ liveStreamId?: string; body?: string }>(request);
    const liveStreamId = str(body.liveStreamId, 40);
    const text = str(body.body, 500);
    if (text.length < 1) fail("Write a message first.");
    const stream = await prisma.liveStream.findUnique({ where: { id: liveStreamId } });
    if (!stream || stream.status !== "LIVE") fail("This broadcast is not live.", 400);
    const comment = await prisma.liveComment.create({
      data: { liveStreamId, userId: viewer.id, name: viewer.name || viewer.email.split("@")[0], body: text },
    });
    return json({ comment });
  }

  if (method === "POST" && route === "live/comments/hide") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    const body = await readJson<{ id?: string; hidden?: boolean }>(request);
    await prisma.liveComment.update({ where: { id: str(body.id, 40) }, data: { hidden: Boolean(body.hidden) } });
    return json({ ok: true });
  }

  /* ---------------------------------- admin -------------------------------- */
  if (method === "GET" && route === "admin/overview") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    const [
      byType,
      byStatus,
      pendingDownloads,
      unreadNotifications,
      commentCount,
      contactUnread,
      users,
      latestRequests,
      recentComments,
      totals,
      categories,
    ] = await Promise.all([
      prisma.production.groupBy({ by: ["type"], _count: { _all: true } }),
      prisma.production.groupBy({ by: ["status"], _count: { _all: true } }),
      prisma.downloadRequest.count({ where: { status: "PENDING" } }),
      prisma.notification.count({ where: { read: false } }),
      prisma.comment.count(),
      prisma.contactMessage.count({ where: { read: false } }),
      prisma.user.groupBy({ by: ["role"], _count: { _all: true } }),
      prisma.downloadRequest.findMany({ where: { status: "PENDING" }, orderBy: { requestedAt: "desc" }, take: 5, include: { production: { select: { title: true, slug: true, type: true, thumbnailUrl: true } } } }),
      prisma.comment.findMany({ orderBy: { createdAt: "desc" }, take: 6, include: { user: { select: { name: true } }, production: { select: { title: true, slug: true, type: true, thumbnailUrl: true } } } }),
      prisma.production.aggregate({ _sum: { viewCount: true, likeCount: true, commentCount: true } }),
      prisma.production.groupBy({ by: ["category"], where: { status: "PUBLISHED" }, _count: { _all: true }, _sum: { viewCount: true }, orderBy: { _sum: { viewCount: "desc" } }, take: 10 }),
    ]);
    const counts: Record<string, number> = {};
    for (const row of byType) counts[row.type] = row._count._all;
    const statuses: Record<string, number> = {};
    for (const row of byStatus) statuses[row.status] = row._count._all;
    const roles: Record<string, number> = {};
    for (const row of users) roles[row.role] = row._count._all;
    return json({
      counts,
      statuses,
      roles,
      pendingDownloads,
      unreadNotifications,
      commentCount,
      contactUnread,
      totals: { views: totals._sum.viewCount || 0, likes: totals._sum.likeCount || 0, comments: totals._sum.commentCount || 0 },
      latestRequests,
      recentComments,
      categories: categories.map((row) => ({ category: row.category, productions: row._count._all, views: row._sum.viewCount || 0 })),
      system: {
        database: Boolean(process.env.DATABASE_URL),
        unpooled: Boolean(process.env.DATABASE_URL_UNPOOLED),
        storage: storageMode(),
        streaming: false,
        auth: Boolean(process.env.AUTH_SECRET),
      },
    });
  }

  if (method === "GET" && route === "admin/contacts") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    return json({ items: await prisma.contactMessage.findMany({ orderBy: { createdAt: "desc" }, take: 200 }) });
  }

  if (method === "PATCH" && route === "admin/contacts") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    const body = await readJson<{ id?: string; read?: boolean }>(request);
    await prisma.contactMessage.update({ where: { id: str(body.id, 40) }, data: { read: Boolean(body.read) } });
    return json({ ok: true });
  }

  if (method === "GET" && route === "admin/users") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    const rows = await prisma.user.findMany({
      select: { id: true, name: true, role: true, createdAt: true, _count: { select: { likes: true, comments: true, viewEvents: true } } },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    return json({ items: rows });
  }

  if (method === "GET" && route === "admin/comments") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    const status = url.searchParams.get("status");
    const q = url.searchParams.get("q");
    const where: Prisma.CommentWhereInput = {};
    if (status === "VISIBLE" || status === "HIDDEN") where.status = status as CommentStatus;
    if (q) {
      where.OR = [
        { body: { contains: q, mode: "insensitive" } },
        { user: { is: { name: { contains: q, mode: "insensitive" } } } },
        { production: { is: { title: { contains: q, mode: "insensitive" } } } },
      ];
    }
    const rows = await prisma.comment.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 200,
      include: {
        user: { select: { id: true, name: true, email: true } },
        production: { select: { id: true, title: true, slug: true, type: true, thumbnailUrl: true } },
      },
    });
    return json({ items: rows });
  }

  if (method === "PATCH" && route === "comments") {
    const owner = await requireOwner();
    if (!owner) fail("Owner access required.", 403);
    const body = await readJson<{ id?: string; status?: string }>(request);
    const id = str(body.id, 40);
    const status: CommentStatus = body.status === "HIDDEN" ? "HIDDEN" : "VISIBLE";
    const existing = await prisma.comment.findUnique({ where: { id } });
    if (!existing) fail("Comment not found.", 404);
    const updated = await prisma.comment.update({ where: { id }, data: { status } });
    if (existing.status !== status) {
      await prisma.production
        .update({
          where: { id: existing.productionId },
          data: { commentCount: status === "VISIBLE" ? { increment: 1 } : { decrement: 1 } },
        })
        .catch(() => undefined);
    }
    await logActivity("comment.moderated", `Set ${status.toLowerCase()} ${id}`, owner);
    return json({ comment: updated });
  }

  fail(`Unknown endpoint: ${method} /api/${route}`, 404);
}

async function route(request: NextRequest, context: { params: Promise<{ path?: string[] }> }) {
  try {
    return await handle(request, context);
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.message }, error.status);
    const message = error instanceof Error ? error.message : "Unexpected server error.";
    console.error("[api]", request.method, request.nextUrl.pathname, message);
    if (/fetch failed|econnrefused|econnreset|enotfound|etimedout|socket hang up|network/i.test(message)) {
      return json({ error: "The server lost its connection. Please try again." }, 503);
    }
    const clientMessage = /database|prisma|connect|relation|syntax/i.test(message)
      ? "The database is not reachable right now. Please try again."
      : process.env.NODE_ENV === "production"
        ? "Something went wrong. Please try again."
        : message;
    return json({ error: clientMessage }, 500);
  }
}

export const GET = route;
export const POST = route;
export const PATCH = route;
export const PUT = route;
export const DELETE = route;
export const OPTIONS = async () => json({ ok: true });
