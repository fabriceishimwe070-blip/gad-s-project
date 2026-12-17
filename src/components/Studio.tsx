"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  api,
  cx,
  fmtCount,
  fmtDate,
  fmtDateTime,
  normalizeFontChoice,
  PORTFOLIO_FONT_OPTIONS,
  type DownloadItem,
  type MediaType,
  type OwnerProduction,
  type PublishStatus,
  type RequestStatus,
  type ThemeConfig,
  type UserPublic,
  uploadFile,
  isAbortError,
  type StorageTarget,
  type UploadKind,
  type UploadProgressInfo,
} from "@/lib/client";
import { FALLBACK_THEME, Icon, useApp } from "@/components/Shell";
import {
  EmptyState,
  ErrorState,
  Loading,
} from "@/components/Public";

/* -------------------------------------------------------------------------- */
/* Shared helpers                                                             */
/* -------------------------------------------------------------------------- */

type AdminProduction = OwnerProduction & {
  artist?: string | null;
  captionsUrl?: string | null;
  _count?: { comments: number; likes: number; downloads: number };
};

function OwnerGate({ children }: { children: React.ReactNode }) {
  const { user, ready } = useApp();
  if (!ready) return <div className="page"><Loading label="Checking your session…" /></div>;
  if (!user) {
    return (
      <div className="page">
        <EmptyState
          title="Owner sign-in required"
          body="This area is private. Sign in with the owner account to continue."
          action={<Link href="/login" className="btn btn-neon">Sign in</Link>}
        />
      </div>
    );
  }
  if (user.role !== "OWNER") {
    return (
      <div className="page">
        <EmptyState
          title="Owner access only"
          body="You are signed in as a viewer. Creator tools are restricted to the site owner."
          action={<Link href="/" className="btn">Back to home</Link>}
        />
      </div>
    );
  }
  return <>{children}</>;
}

function PageHead({
  eyebrow,
  title,
  subtitle,
  children,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  children?: React.ReactNode;
}) {
  return (
    <header className="page-head">
      <div>
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        <h1>{title}</h1>
      </div>
      {children && <div className="head-tools">{children}</div>}
    </header>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
  placeholder,
  hint,
  disabled,
}: {
  label: string;
  value: string | number;
  onChange: (value: string) => void;
  type?: string;
  placeholder?: string;
  hint?: string;
  disabled?: boolean;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type={type}
        value={String(value ?? "")}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        disabled={disabled}
      />
      {hint && <small className="field-hint">{hint}</small>}
    </label>
  );
}

function FontChoice({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type="text"
        list="portfolio-font-list"
        value={value}
        onChange={(event) => onChange(normalizeFontChoice(event.target.value))}
        placeholder="Inter"
        spellCheck={false}
        autoComplete="off"
      />
      <small className="field-hint">Choose from Google Docs-style fonts or type any Google Fonts name.</small>
    </label>
  );
}

function Area({
  label,
  value,
  onChange,
  rows = 4,
  placeholder,
  hint,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  placeholder?: string;
  hint?: string;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <textarea rows={rows} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} />
      {hint && <small className="field-hint">{hint}</small>}
    </label>
  );
}

function Toggle({
  label,
  checked,
  onChange,
  hint,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  hint?: string;
}) {
  return (
    <label className="toggle-row">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span>
        <strong>{label}</strong>
        {hint && <small>{hint}</small>}
      </span>
    </label>
  );
}

function fmtBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const power = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / 1024 ** power;
  return `${value >= 10 || power === 0 ? Math.round(value) : value.toFixed(1)} ${units[power]}`;
}

function fmtEta(seconds: number | null): string {
  if (!seconds || !Number.isFinite(seconds)) return "—";
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${Math.round(seconds % 60)}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function percentile(stats: UploadProgressInfo | null): number {
  return stats ? Math.min(100, Math.max(0, Math.round(stats.percent))) : 0;
}

function UploadButton({
  label,
  accept,
  kind,
  onUploaded,
  onBusy,
  small,
  storage,
}: {
  label: string;
  accept: string;
  kind: UploadKind;
  onUploaded: (result: { url: string; key: string; provider?: string }) => void;
  onBusy?: (busy: boolean) => void;
  small?: boolean;
  storage?: StorageTarget;
}) {
  const { config, toast } = useApp();
  const [busy, setBusy] = useState(false);
  const [stats, setStats] = useState<UploadProgressInfo | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const controllerRef = useRef<AbortController | null>(null);

  const onChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || busy) return;
    const controller = new AbortController();
    controllerRef.current = controller;
    setBusy(true);
    setStats(null);
    onBusy?.(true);
    try {
      const result = await uploadFile(file, kind, storage || config.storage, setStats, { signal: controller.signal });
      onUploaded(result);
      toast("File uploaded.", "success");
    } catch (caught) {
      if (isAbortError(caught)) toast("Upload cancelled.", "info");
      else toast(caught instanceof Error ? caught.message : "Upload failed.", "error");
    } finally {
      controllerRef.current = null;
      setBusy(false);
      setStats(null);
      onBusy?.(false);
    }
  };

  return (
    <>
      <button type="button" className={cx("btn", small && "small")} onClick={() => inputRef.current?.click()} disabled={busy}>
        <Icon name="upload" size={15} /> {busy ? (stats ? `${percentile(stats)}%` : "Uploading…") : label}
      </button>
      {busy && (
        <button type="button" className={cx("btn", small && "small", "danger")} onClick={() => controllerRef.current?.abort()}>
          Cancel
        </button>
      )}
      {busy && stats && (
        <span className="upload-inline">
          {fmtBytes(stats.loaded)} / {fmtBytes(stats.total)} · {fmtBytes(stats.bytesPerSecond)}/s
        </span>
      )}
      <input ref={inputRef} type="file" accept={accept} onChange={onChange} disabled={busy} hidden />
    </>
  );
}

/** Stable name for a generated poster, so the same source never uploads twice. */
function posterName(file: File, suffix: string): string {
  const base = file.name.replace(/\.[^.]+$/, "") || "media";
  return `${base}-${file.size}-${file.lastModified}-${suffix}`;
}

/** Pull one real frame from a video locally; no server-side decode is needed. */
function videoPosterFile(file: File): Promise<File | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    let settled = false;
    const finish = (result: File | null) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(url);
      resolve(result);
    };
    const timer = setTimeout(() => finish(null), 12000);
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.onerror = () => {
      clearTimeout(timer);
      finish(null);
    };
    video.onloadedmetadata = () => {
      const duration = Number.isFinite(video.duration) ? video.duration : 0;
      video.currentTime = Math.max(0.1, Math.min(1.5, duration > 0 ? duration * 0.1 : 0.1));
    };
    video.onseeked = () => {
      try {
        const width = Math.min(1280, video.videoWidth || 0);
        const height = Math.round(width * ((video.videoHeight || 0) / (video.videoWidth || 1)));
        if (!width || !height) return finish(null);
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        if (!context) return finish(null);
        context.drawImage(video, 0, 0, width, height);
        canvas.toBlob((blob) => {
          clearTimeout(timer);
          if (!blob) return finish(null);
          finish(new File([blob], posterName(file, "poster.jpg"), { type: "image/jpeg", lastModified: 0 }));
        }, "image/jpeg", 0.84);
      } catch {
        clearTimeout(timer);
        finish(null);
      }
    };
    video.src = url;
  });
}

/** Downscale a photograph locally so the grid never downloads full originals. */
async function imagePosterFile(file: File): Promise<File | null> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const max = 1080;
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) {
      bitmap.close();
      return null;
    }
    context.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.86));
    if (!blob) return null;
    return new File([blob], posterName(file, "display.webp"), { type: "image/webp", lastModified: 0 });
  } catch {
    return null;
  }
}

function probeDuration(file: File): Promise<number> {
  return new Promise((resolve) => {
    if (!/^(video|audio)\//.test(file.type)) return resolve(0);
    const url = URL.createObjectURL(file);
    const element = document.createElement(file.type.startsWith("audio") ? "audio" : "video") as HTMLMediaElement;
    const done = (value: number) => {
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(value) ? Math.round(value) : 0);
    };
    element.preload = "metadata";
    element.onloadedmetadata = () => done(element.duration);
    element.onerror = () => done(0);
    element.src = url;
  });
}

function clockToSeconds(value: string): number {
  const parts = String(value).trim().split(":").map((piece) => Number(piece) || 0);
  if (!parts.length) return 0;
  return Math.max(0, parts.reduce((total, piece) => total * 60 + piece, 0));
}

function secondsToClock(value: number): string {
  const total = Math.max(0, Math.round(Number(value) || 0));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function toLocalInput(value?: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (number: number) => String(number).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function fromLocalInput(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

const TYPE_LABEL: Record<string, string> = {
  VIDEO: "Video",
  HIGHLIGHT: "Highlight",
  DOCUMENTARY: "Documentary",
  IMAGE: "Image",
};

const STATUS_LABEL: Record<string, string> = {
  DRAFT: "Draft",
  PUBLISHED: "Published",
  SCHEDULED: "Scheduled",
  ARCHIVED: "Archived",
};

const REQUEST_LABEL: Record<string, string> = {
  PENDING: "Pending",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  EXPIRED: "Expired",
};

function StatusBadge({ status }: { status: string }) {
  return <span className={cx("status-badge", status.toLowerCase())}>{STATUS_LABEL[status] || REQUEST_LABEL[status] || status}</span>;
}

/* -------------------------------------------------------------------------- */
/* Authentication                                                             */
/* -------------------------------------------------------------------------- */

export function AuthPage() {
  const { user, refresh, toast } = useApp();
  const router = useRouter();
  const [mode, setMode] = useState<"owner" | "viewer">("owner");
  const [viewerMode, setViewerMode] = useState<"signin" | "register">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (user) router.replace("/home");
  }, [user, router]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  const signIn = (event: React.FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const result = await api<{ user: UserPublic }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      await refresh();
      toast(`Welcome back${result.user.name ? `, ${result.user.name}` : ""}.`, "success");
      router.replace("/home");
    });
  };

  const register = (event: React.FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await api<{ user: UserPublic }>("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({ email, password, name }),
      });
      await refresh();
      toast("Account created. Welcome to Gad Shingiro Portfolio.", "success");
      router.replace("/");
    });
  };

  return (
    <div className="page auth-page">
      <div className="auth-card">
        <div className="auth-brand">
          <span className="brand-mark large">G</span>
          <div>
            <span className="eyebrow">Gad Shingiro Portfolio</span>
            <h1>{mode === "owner" ? "Owner sign in" : viewerMode === "signin" ? "Viewer sign in" : "Create viewer account"}</h1>
          </div>
        </div>

        <div className="auth-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={mode === "owner"} className={cx(mode === "owner" && "active")} onClick={() => { setMode("owner"); setError(""); }}>
            Owner
          </button>
          <button type="button" role="tab" aria-selected={mode === "viewer"} className={cx(mode === "viewer" && "active")} onClick={() => { setMode("viewer"); setError(""); }}>
            Viewer
          </button>
        </div>

        {error && <div className="form-error" role="alert">{error}</div>}

        {mode === "owner" && (
          <form className="auth-form" onSubmit={signIn}>
            <Field label="Email" type="email" value={email} onChange={setEmail} placeholder="you@example.com" />
            <Field label="Password" type="password" value={password} onChange={setPassword} placeholder="Your password" />
            <button type="submit" className="btn btn-neon wide" disabled={busy}>
              {busy ? "Signing in…" : "Sign in as owner"}
            </button>
          </form>
        )}

        {mode === "viewer" && (
          <form className="auth-form" onSubmit={viewerMode === "signin" ? signIn : register}>
            {viewerMode === "register" && (
              <Field label="Display name (optional)" value={name} onChange={setName} placeholder="How your name appears" />
            )}
            <Field label="Email" type="email" value={email} onChange={setEmail} placeholder="you@example.com" />
            <Field
              label="Password"
              type="password"
              value={password}
              onChange={setPassword}
              placeholder={viewerMode === "register" ? "At least 10 characters" : "Your password"}
              hint={viewerMode === "register" ? "Minimum 10 characters." : undefined}
            />
            <button type="submit" className="btn btn-neon wide" disabled={busy || !email || password.length < (viewerMode === "register" ? 10 : 1)}>
              {busy ? "Please wait…" : viewerMode === "signin" ? "Sign in" : "Create account"}
            </button>
            <button
              type="button"
              className="link-btn center"
              onClick={() => { setViewerMode(viewerMode === "signin" ? "register" : "signin"); setError(""); }}
            >
              {viewerMode === "signin" ? "New here? Create an account" : "Already have an account? Sign in"}
            </button>
          </form>
        )}
      </div>

      <div className="auth-side">
        <span className="hero-letter">G</span>
        <h2>Creator studio</h2>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Studio home                                                                */
/* -------------------------------------------------------------------------- */

type AdminOverview = {
  counts: Record<string, number>;
  statuses: Record<string, number>;
  roles: Record<string, number>;
  pendingDownloads: number;
  unreadNotifications: number;
  commentCount: number;
  contactUnread: number;
  totals: { views: number; likes: number; comments: number };
  latestRequests: Array<{
    id: string;
    email: string;
    status: RequestStatus;
    requestedAt: string;
    production: { title: string; slug: string; type: MediaType; thumbnailUrl: string | null };
  }>;
  recentComments: Array<{
    id: string;
    body: string;
    createdAt: string;
    user: { name: string | null };
    production: { title: string; slug: string; type: MediaType; thumbnailUrl: string | null };
  }>;
  categories: Array<{ category: string; productions: number; views: number }>;
  system: { database: boolean; unpooled: boolean; storage: string; streaming: boolean; auth: boolean };
};

export function StudioHome() {
  return <OwnerGate><StudioDashboard /></OwnerGate>;
}

function StudioDashboard() {
  const { user } = useApp();
  const [data, setData] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await api<AdminOverview>("/api/admin/overview"));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load the studio overview.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const totalProductions = Object.values(data?.counts || {}).reduce((sum, value) => sum + value, 0);
  const published = data?.statuses.PUBLISHED || 0;

  return (
    <div className="page studio-page">
      <PageHead
        eyebrow="Creator studio"
        title={`Welcome${user?.name ? `, ${user.name}` : ""}`}
        subtitle="Everything published, requested and discussed on Gad Shingiro Portfolio."
      >
        <Link href="/studio/upload" className="btn btn-neon"><Icon name="plus" size={16} /> New production</Link>
        <Link href="/studio/portfolio" className="btn"><Icon name="portfolio" size={16} /> Portfolio editor</Link>
      </PageHead>

      {loading && <Loading label="Loading studio…" />}
      {error && <ErrorState message={error} retry={load} />}

      {data && !loading && (
        <>
          <div className="stat-grid">
            <Link href="/studio/content" className="stat-card">
              <span className="stat-icon"><Icon name="video" /></span>
              <div><strong>{fmtCount(totalProductions)}</strong><span>Productions</span></div>
              <small>{published} published</small>
            </Link>
            <Link href="/studio/requests" className="stat-card">
              <span className="stat-icon"><Icon name="download" /></span>
              <div><strong>{fmtCount(data.pendingDownloads)}</strong><span>Pending downloads</span></div>
              <small>Needs your decision</small>
            </Link>
            <Link href="/studio/comments" className="stat-card">
              <span className="stat-icon"><Icon name="comment" /></span>
              <div><strong>{fmtCount(data.commentCount)}</strong><span>Comments</span></div>
              <small>Moderate anytime</small>
            </Link>
            <Link href="/studio/messages" className="stat-card">
              <span className="stat-icon"><Icon name="comment" /></span>
              <div><strong>{fmtCount(data.contactUnread)}</strong><span>New messages</span></div>
              <small>Read the contact inbox</small>
            </Link>
            <Link href="/admin" className="stat-card">
              <span className="stat-icon"><Icon name="star" /></span>
              <div><strong>{fmtCount(data.totals.views)}</strong><span>Total views</span></div>
              <small>{fmtCount(data.totals.likes)} likes</small>
            </Link>
          </div>

          <div className="studio-columns">
            <section className="panel">
              <div className="panel-head">
                <h2>Latest download requests</h2>
                <Link href="/studio/requests" className="link-btn">View all</Link>
              </div>
              {data.latestRequests.length === 0 ? (
                <p className="empty">No pending requests.</p>
              ) : (
                <ul className="mini-list">
                  {data.latestRequests.map((request) => (
                    <li key={request.id}>
                      <span className="mini-thumb">{request.production.thumbnailUrl ? <img src={request.production.thumbnailUrl} alt="" /> : <Icon name="download" size={16} />}</span>
                      <div>
                        <strong>{request.production.title}</strong>
                        <small>{request.email} · {fmtDate(request.requestedAt)}</small>
                      </div>
                      <StatusBadge status={request.status} />
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="panel">
              <div className="panel-head">
                <h2>Publishing shortcuts</h2>
              </div>
              <div className="quick-links">
                <Link href="/studio/portfolio" className="quick-link"><Icon name="portfolio" size={18} /><span><strong>Portfolio editor</strong><small>Update the public portfolio and publish changes.</small></span></Link>
                <Link href="/studio/content" className="quick-link"><Icon name="video" size={18} /><span><strong>Media library</strong><small>Upload, edit and publish productions.</small></span></Link>
              </div>
            </section>
          </div>

          <section className="panel">
            <div className="panel-head"><h2>Categories getting attention</h2><Link href="/studio/content" className="link-btn">Manage content</Link></div>
            {data.categories.length === 0 ? (
              <p className="empty">Category insights appear once published work receives views.</p>
            ) : (
              <div className="bar-list">
                {data.categories.map((row) => {
                  const max = Math.max(...data.categories.map((item) => item.views), 1);
                  return (
                    <div className="bar-row" key={row.category}>
                      <span>{row.category}</span>
                      <div className="bar-track"><span style={{ width: `${Math.max(4, (row.views / max) * 100)}%` }} /></div>
                      <small>{row.productions} projects · {fmtCount(row.views)} views</small>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Upload                                                                     */
/* -------------------------------------------------------------------------- */

type DraftPart = { title: string; description: string; mediaUrl: string; thumbnailUrl: string; duration: string };
type DraftChapter = { title: string; start: string };

type UploadForm = {
  type: MediaType;
  title: string;
  description: string;
  category: string;
  collection: string;
  status: PublishStatus;
  scheduledAt: string;
  duration: string;
  artist: string;
  captionsUrl: string;
  docLength: "SHORT" | "LONG";
  mediaUrl: string;
  mediaKey: string;
  thumbnailUrl: string;
  // New source fields (backward compatible defaults)
  sourceType: "upload" | "vercel_blob" | "cloudflare_r2" | "youtube_embed" | "direct_url";
  sourceUrl: string;
  externalId: string;
  downloadAllowed: boolean;
  featured: boolean;
  inMusicLibrary: boolean;
  isDefaultTrack: boolean;
  parts: DraftPart[];
  chapters: DraftChapter[];
};

const EMPTY_FORM: UploadForm = {
  type: "VIDEO",
  title: "",
  description: "",
  category: "",
  collection: "",
  status: "DRAFT",
  scheduledAt: "",
  duration: "",
  artist: "",
  captionsUrl: "",
  docLength: "LONG",
  mediaUrl: "",
  mediaKey: "",
  thumbnailUrl: "",
  sourceType: "upload",
  sourceUrl: "",
  externalId: "",
  downloadAllowed: false,
  featured: false,
  inMusicLibrary: false,
  isDefaultTrack: false,
  parts: [],
  chapters: [],
};

const MEDIA_HINT: Partial<Record<MediaType, { label: string; accept: string; kind: UploadKind }>> = {
  VIDEO: { label: "Video file (MP4 recommended)", accept: "video/*", kind: "video" },
  HIGHLIGHT: { label: "Vertical highlight clip", accept: "video/*", kind: "video" },
  DOCUMENTARY: { label: "Documentary film file", accept: "video/*", kind: "video" },
  IMAGE: { label: "Photograph file", accept: "image/*", kind: "image" },
};

export function UploadPage() {
  return <OwnerGate><UploadFormPage /></OwnerGate>;
}

function UploadFormPage() {
  const { config, toast } = useApp();
  const router = useRouter();
  const [form, setForm] = useState<UploadForm>({ ...EMPTY_FORM });
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [fileName, setFileName] = useState("");
  const [stats, setStats] = useState<UploadProgressInfo | null>(null);
  const [uploadMessage, setUploadMessage] = useState("");
  const [thumbBusy, setThumbBusy] = useState(false);
  const [previewUrl, setPreviewUrl] = useState("");
  const [sourceMode, setSourceMode] = useState<"upload" | "url">("url");
  const [imageUrlInput, setImageUrlInput] = useState("");
  const [storageProvider, setStorageProvider] = useState<"auto" | "vercel_blob" | "cloudflare_r2">("auto");
  const [videoUrlInput, setVideoUrlInput] = useState("");
  const [urlResolving, setUrlResolving] = useState(false);
  const [resolvedUrlKind, setResolvedUrlKind] = useState<"youtube" | "direct" | "">("");
  const previewRef = useRef("");
  const controllerRef = useRef<AbortController | null>(null);
  const uploadSeq = useRef(0);

  const update = (patch: Partial<UploadForm>) => setForm((current) => ({ ...current, ...patch }));
  const isAudio = form.type === "AUDIO";
  const isYouTube = form.sourceType === "youtube_embed";
  const isUrlImport = sourceMode === "url";
  const media = MEDIA_HINT[form.type] || { label: "Media file", accept: "video/*,image/*", kind: "video" as const };
  const r2Available = Boolean(config.r2Enabled);
  const blobAvailable = Boolean(config.storageProviders?.vercelBlob);
  const effectiveStorage: StorageTarget = storageProvider === "cloudflare_r2" ? "r2" : storageProvider === "vercel_blob" ? "blob" : config.storage;

  useEffect(() => () => {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
  }, []);

  const prepareThumbnail = (file: File, seq: number, signal: AbortSignal) => {
    if (isAudio) return;
    setThumbBusy(true);
    void (async () => {
      try {
        const poster = form.type === "IMAGE" ? await imagePosterFile(file) : await videoPosterFile(file);
        if (!poster || seq !== uploadSeq.current || signal.aborted) return;
        const result = await uploadFile(poster, "image", effectiveStorage, undefined, { signal });
        if (seq !== uploadSeq.current || signal.aborted) return;
        setForm((current) => current.thumbnailUrl ? current : { ...current, thumbnailUrl: result.url });
      } catch {
        // A poster is an optimisation; the original file is already uploading.
      } finally {
        if (seq === uploadSeq.current) setThumbBusy(false);
      }
    })();
  };

  const chooseMedia = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || uploading) return;
    setError("");
    setUploadMessage("");
    setUploading(true);
    setStats(null);
    setFileName(file.name);
    update({ mediaUrl: "", mediaKey: "", thumbnailUrl: "", duration: "", sourceType: "upload", sourceUrl: "", externalId: "" });

    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    const preview = URL.createObjectURL(file);
    previewRef.current = preview;
    setPreviewUrl(preview);

    const controller = new AbortController();
    controllerRef.current = controller;
    const seq = uploadSeq.current + 1;
    uploadSeq.current = seq;

    prepareThumbnail(file, seq, controller.signal);

    try {
      const pending = uploadFile(file, media.kind, effectiveStorage, setStats, {
        signal: controller.signal,
        onResume: (done, total) => {
          if (done > 0) setUploadMessage(`Resumed ${done} of ${total} parts.`);
        },
      });
      const duration = await probeDuration(file);
      const result = await pending;
      if (seq !== uploadSeq.current) return;
      const inferredSourceType = effectiveStorage === "r2" ? "cloudflare_r2" : effectiveStorage === "blob" ? "vercel_blob" : "upload";
      update({ mediaUrl: result.url, mediaKey: result.key, duration: duration ? String(duration) : form.duration, sourceType: inferredSourceType, sourceUrl: "", externalId: "" });
      setUploadMessage(`Uploaded ${fmtBytes(file.size)} to ${inferredSourceType === "cloudflare_r2" ? "Cloudflare R2" : inferredSourceType === "vercel_blob" ? "Vercel Blob" : "local storage"}.`);
      toast("Media uploaded.", "success");
    } catch (caught) {
      if (isAbortError(caught)) {
        setUploadMessage("Upload cancelled.");
      } else {
        const msg = caught instanceof Error ? caught.message : "Upload failed.";
        setError(msg);
        setFileName("");
        toast(msg, "error");
      }
    } finally {
      if (seq === uploadSeq.current) {
        setUploading(false);
        controllerRef.current = null;
      }
    }
  };

  const resolveVideoUrl = async () => {
    const url = videoUrlInput.trim();
    if (!url) { setError("Paste a video URL first."); return; }
    setUrlResolving(true);
    setError("");
    try {
      const data = await api<{ resolved: { kind: "youtube" | "direct"; videoId?: string; embedUrl?: string; thumbnailUrl?: string; sourceUrl: string; mediaUrl?: string } }>("/api/video-url/resolve", {
        method: "POST",
        body: JSON.stringify({ url }),
      });
      const r = data.resolved;
      if (r.kind === "youtube") {
        setResolvedUrlKind("youtube");
        update({
          sourceType: "youtube_embed",
          sourceUrl: r.sourceUrl,
          externalId: r.videoId || "",
          mediaUrl: r.embedUrl || "",
          thumbnailUrl: r.thumbnailUrl || form.thumbnailUrl,
          downloadAllowed: false,
        });
        setUploadMessage("YouTube video validated. It will be embedded on your site (not downloaded).");
        toast("YouTube URL validated.", "success");
      } else {
        setResolvedUrlKind("direct");
        update({
          sourceType: "direct_url",
          sourceUrl: r.sourceUrl,
          externalId: "",
          mediaUrl: r.mediaUrl || url,
        });
        setUploadMessage("Direct video URL validated.");
        toast("Video URL validated.", "success");
      }
    } catch (caught) {
      const msg = caught instanceof Error ? caught.message : "Could not validate this video URL.";
      setError(msg);
      toast(msg, "error");
    } finally {
      setUrlResolving(false);
    }
  };

  const cancelUpload = () => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    setUploadMessage("Upload cancelled.");
  };

  const save = async (status: PublishStatus) => {
    setError("");
    if (form.title.trim().length < 2) return setError("Give the production a title of at least 2 characters.");
    if (form.sourceType === "youtube_embed" && !form.externalId) return setError("Validate a YouTube URL first.");
    if (!form.mediaUrl && form.sourceType !== "youtube_embed") return setError(isAudio ? "Add an audio URL or upload the audio file first." : form.type === "IMAGE" ? "Add a photograph URL or upload the photograph first." : sourceMode === "url" ? "Validate a video URL first." : "Upload the media file first.");
    if (status === "SCHEDULED" && !form.scheduledAt) return setError("Choose the date and time for the scheduled release.");
    setBusy(true);
    try {
      const payload = {
        ...form,
        docLength: form.type === "HIGHLIGHT" ? "SHORT" : form.docLength,
        status,
        duration: form.duration ? Number(form.duration) : null,
        scheduledAt: form.scheduledAt ? fromLocalInput(form.scheduledAt) : null,
        storageKey: form.mediaKey,
        downloadAllowed: form.downloadAllowed,
        parts: form.parts.map((part) => ({ ...part, duration: part.duration ? Number(part.duration) : null })),
        chapters: form.chapters.map((chapter) => ({ title: chapter.title, startSeconds: clockToSeconds(chapter.start) })),
      };
      const result = await api<{ production: OwnerProduction }>("/api/productions", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      toast(status === "PUBLISHED" ? "Production published." : status === "SCHEDULED" ? "Production scheduled." : "Draft saved.", "success");
      router.push(status === "DRAFT" ? "/studio/content" : `/watch/${result.production.id}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save the production.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page studio-page">
      <PageHead
        eyebrow="Create +"
        title="New production"
        subtitle="Upload the media first, then write the details and choose when it goes live."
      >
        <Link href="/studio/content" className="btn">All content</Link>
      </PageHead>

      {error && <div className="form-error" role="alert">{error}</div>}

      <div className="upload-layout">
        <div className="upload-main">
          <section className="panel">
            <div className="panel-head"><h2>1. Media</h2></div>
            <div className="type-switch">
              {(["VIDEO", "HIGHLIGHT", "DOCUMENTARY", "IMAGE"] as MediaType[]).map((type) => (
                <button
                  key={type}
                  type="button"
                  className={cx("type-chip", form.type === type && "active")}
                  disabled={uploading}
                  onClick={() => {
                    if (type === "IMAGE") setSourceMode("url");
                    update({
                    type,
                    mediaUrl: "",
                    mediaKey: "",
                    docLength: type === "HIGHLIGHT" ? "SHORT" : "LONG",
                    collection: type === "IMAGE" ? (form.collection || "Fashion") : form.collection,
                    });
                  }}
                >
                  <Icon name={type === "VIDEO" ? "video" : type === "HIGHLIGHT" ? "highlights" : type === "DOCUMENTARY" ? "documentary" : "image"} size={16} />
                  {TYPE_LABEL[type]}
                </button>
              ))}
            </div>

            <div className="source-mode-switch">
                <button type="button" className={cx("type-chip", sourceMode === "upload" && "active")} onClick={() => setSourceMode("upload")} disabled={uploading}>
                  <Icon name="upload" size={15} /> Upload from computer
                </button>
                <button type="button" className={cx("type-chip", sourceMode === "url" && "active")} onClick={() => setSourceMode("url")} disabled={uploading}>
                  <Icon name={form.type === "IMAGE" ? "image" : isAudio ? "audio" : "play"} size={15} /> {form.type === "IMAGE" ? "Use photo image URL" : isAudio ? "Use audio URL" : "Import from YouTube / Video URL"}
                </button>
            </div>

            {sourceMode === "upload" ? (
              <>
                <div className="field" style={{ marginBottom: 10 }}>
                  <span>Storage provider</span>
                  <select value={storageProvider} onChange={(e) => setStorageProvider(e.target.value as "auto" | "vercel_blob" | "cloudflare_r2")} disabled={uploading}>
                    <option value="auto">Auto (recommended)</option>
                    <option value="cloudflare_r2" disabled={!r2Available}>Cloudflare R2 {r2Available ? "" : "(not configured)"}</option>
                    <option value="vercel_blob" disabled={!blobAvailable}>Vercel Blob {blobAvailable ? "" : "(not configured)"}</option>
                  </select>
                  <small className="muted">Auto uses the server default. Cloudflare R2 is recommended for large videos. Existing Vercel Blob media is preserved.</small>
                </div>

                <label className={cx("dropzone", form.mediaUrl && !isUrlImport && "has-file", uploading && "uploading")}>
                  <input type="file" accept={media.accept} onChange={chooseMedia} disabled={uploading} hidden />
                  <Icon name={uploading ? "upload" : (form.mediaUrl && !isUrlImport) ? "check" : "upload"} size={28} />
                  <strong>
                    {uploading
                      ? `${percentile(stats)}% • ${stats ? fmtBytes(stats.bytesPerSecond) + "/s" : "starting"}`
                      : (form.mediaUrl && !isUrlImport) ? "Media ready" : `Choose ${media.label}`}
                  </strong>
                  <span>{(form.mediaUrl && !isUrlImport) ? (fileName || form.mediaUrl) : (fileName || (storageProvider === "cloudflare_r2" ? "Uploads to Cloudflare R2" : storageProvider === "vercel_blob" ? "Uploads to Vercel Blob" : "Uploads to configured storage"))}</span>
                </label>

                {uploading && (
                  <div className="upload-progress">
                    <div className="upload-meter"><span style={{ width: `${percentile(stats)}%` }} /></div>
                    <div className="upload-progress-meta">
                      <strong>{percentile(stats)}%</strong>
                      <span>{stats ? `${fmtBytes(stats.loaded)} / ${fmtBytes(stats.total)}` : "0 B"}</span>
                      <span>{stats && stats.bytesPerSecond > 0 ? `${fmtBytes(stats.bytesPerSecond)}/s` : "—"}</span>
                      <span>{stats?.etaSeconds ? `${fmtEta(stats.etaSeconds)} left` : "—"}</span>
                      <button type="button" className="btn small danger" onClick={cancelUpload}>Cancel</button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="url-import-box">
                {(form.type === "IMAGE" || isAudio) && (
                  <>
                    <Field
                      label={form.type === "IMAGE" ? "Photo image URL" : "Audio file URL"}
                      value={imageUrlInput}
                      onChange={setImageUrlInput}
                      placeholder={form.type === "IMAGE" ? "https://example.com/photograph.jpg" : "https://example.com/audio.mp3"}
                      hint={form.type === "IMAGE" ? "Paste a direct public photo URL. This is the preferred method." : "Paste a direct public audio URL (for example MP3, M4A, or WAV)."}
                    />
                    <div className="button-row" style={{ marginTop: 8 }}>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => {
                          const url = imageUrlInput.trim();
                          if (!/^https?:\/\//i.test(url) && !url.startsWith("/")) {
                            setError(form.type === "IMAGE" ? "Enter a direct photo image URL." : "Enter a direct audio file URL.");
                            return;
                          }
                          update({
                            mediaUrl: url,
                            sourceUrl: url,
                            sourceType: "direct_url",
                            externalId: "",
                            ...(form.type === "IMAGE" ? { thumbnailUrl: url } : {}),
                          });
                          setError("");
                          toast(form.type === "IMAGE" ? "Photo URL ready." : "Audio URL ready.", "success");
                        }}
                        disabled={!imageUrlInput.trim()}
                      >
                        {form.type === "IMAGE" ? "Use photo URL" : "Use audio URL"}
                      </button>
                      {form.sourceType === "direct_url" && form.mediaUrl && <span className="pill ok">{form.type === "IMAGE" ? "Photo URL ready" : "Audio URL ready"}</span>}
                    </div>
                    {form.mediaUrl && form.type === "IMAGE" && <img className="editor-preview-image" src={form.mediaUrl} alt="Photo URL preview" />}
                    {form.mediaUrl && isAudio && <audio controls src={form.mediaUrl} />}
                  </>
                )}
                {form.type !== "IMAGE" && !isAudio && (
                <>
                <Field
                  label="YouTube or direct video URL"
                  value={videoUrlInput}
                  onChange={setVideoUrlInput}
                  placeholder="https://www.youtube.com/watch?v=... or https://example.com/video"
                  hint="Supports YouTube links and direct public video URLs, including extensionless CDN and signed URLs."
                />
                <div className="button-row" style={{ marginTop: 8 }}>
                  <button type="button" className="btn btn-primary" onClick={() => void resolveVideoUrl()} disabled={urlResolving || !videoUrlInput.trim()}>
                    {urlResolving ? "Validating..." : "Validate & use URL"}
                  </button>
                  {form.sourceType === "youtube_embed" && <span className="pill ok">YouTube embed ready</span>}
                  {form.sourceType === "direct_url" && <span className="pill ok">Direct URL ready</span>}
                </div>
                {isYouTube && form.externalId && (
                  <div className="youtube-preview" style={{ marginTop: 12 }}>
                    <div className="embed-frame" style={{ position: "relative", paddingTop: "56.25%", borderRadius: 12, overflow: "hidden", background: "#000" }}>
                      <iframe
                        src={`https://www.youtube.com/embed/${encodeURIComponent(form.externalId)}`}
                        title="YouTube preview"
                        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: 0 }}
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                        allowFullScreen
                      />
                    </div>
                    <p className="muted small" style={{ marginTop: 8 }}>This YouTube video will be displayed using the official YouTube player. No video file is downloaded to your storage.</p>
                  </div>
                )}
                {form.sourceType === "direct_url" && form.mediaUrl && (
                  <p className="muted small" style={{ marginTop: 8 }}>Direct video URL accepted: <code style={{ wordBreak: "break-all" }}>{form.mediaUrl}</code></p>
                )}
                </>
                )}
              </div>
            )}

            {!uploading && uploadMessage && <p className="muted small upload-note">{uploadMessage}</p>}
            {thumbBusy && <p className="muted small upload-note">Preparing display thumbnail...</p>}

{form.type !== "IMAGE" && (
              <div className="form-grid two">
                <div className="field">
                  <span>Thumbnail</span>
                  <div className="button-row">
                    <UploadButton label={form.thumbnailUrl ? "Replace thumbnail" : "Upload thumbnail"} accept="image/*" kind="image" small storage={effectiveStorage} onUploaded={(result) => update({ thumbnailUrl: result.url })} />
                    {form.thumbnailUrl && <button type="button" className="btn small danger" onClick={() => update({ thumbnailUrl: "" })}>Remove</button>}
                  </div>
                  {form.thumbnailUrl && <img className="editor-preview-image" src={form.thumbnailUrl} alt="" />}
                  <Field
                    label="Thumbnail image URL"
                    value={form.thumbnailUrl}
                    onChange={(value) => update({ thumbnailUrl: value.trim() })}
                    placeholder="https://example.com/thumbnail.jpg"
                    hint="Use a direct image URL from elsewhere, or upload a thumbnail."
                  />
                </div>
                <Field label="Duration (seconds)" type="number" value={form.duration} onChange={(value) => update({ duration: value.replace(/[^\d]/g, "") })} />
              </div>
            )}

            {(previewUrl || form.mediaUrl) && (
              <div className="media-preview">
                {form.type === "IMAGE" ? (
                  <img src={form.mediaUrl || previewUrl} alt="" />
                ) : isAudio ? (
                  <audio controls src={form.mediaUrl || previewUrl} />
                ) : (
                  <video controls src={form.mediaUrl || previewUrl} poster={form.thumbnailUrl || undefined} />
                )}
              </div>
            )}
          </section>

          <section className="panel">
            <div className="panel-head"><h2>2. Details</h2></div>
            <Field label="Title" value={form.title} onChange={(value) => update({ title: value })} placeholder="The name viewers will see" />
            <Area label="Description" rows={6} value={form.description} onChange={(value) => update({ description: value })} placeholder="What is this production about?" />
            <div className="form-grid two">
              <Field label="Category" value={form.category} onChange={(value) => update({ category: value })} placeholder="Documentary, Music, Wedding…" />
              {form.type === "IMAGE" ? (
                <label className="field">
                  <span>Photo collection</span>
                  <select value={form.collection || "Fashion"} onChange={(event) => update({ collection: event.target.value })}>
                    <option value="Fashion">Fashion</option>
                    <option value="Commercial">Commercial</option>
                    <option value="Sports">Sports</option>
                  </select>
                </label>
              ) : (
                <Field label="Collection / series" value={form.collection} onChange={(value) => update({ collection: value })} placeholder="Optional" />
              )}
              {isAudio && <Field label="Artist" value={form.artist} onChange={(value) => update({ artist: value })} placeholder="Performer or composer" />}
              {(form.type === "DOCUMENTARY" || form.type === "VIDEO") && (
                <label className="field">
                  <span>Format</span>
                  <select value={form.docLength} onChange={(event) => update({ docLength: event.target.value === "LONG" ? "LONG" : "SHORT" })}>
                    <option value="LONG">Long video</option>
                    <option value="SHORT">Short video</option>
                  </select>
                </label>
              )}
              <Field label="Captions file URL" value={form.captionsUrl} onChange={(value) => update({ captionsUrl: value })} placeholder="https://…/captions.vtt" />
            </div>
          </section>

          <section className="panel">
            <div className="panel-head"><h2>3. Parts</h2></div>
            {form.parts.map((part, index) => (
              <div className="editor-row-card" key={index}>
                <div className="editor-row-head">
                  <strong>Part {index + 1}</strong>
                  <button type="button" className="icon-btn tiny danger" onClick={() => update({ parts: form.parts.filter((_, partIndex) => partIndex !== index) })} aria-label="Remove part"><Icon name="trash" size={14} /></button>
                </div>
                <Field label="Part title" value={part.title} onChange={(value) => update({ parts: form.parts.map((item, itemIndex) => itemIndex === index ? { ...item, title: value } : item) })} />
                <Area label="Part description" rows={2} value={part.description} onChange={(value) => update({ parts: form.parts.map((item, itemIndex) => itemIndex === index ? { ...item, description: value } : item) })} />
                <Field
                  label="Part video URL (optional)"
                  value={part.mediaUrl}
                  onChange={(value) => update({ parts: form.parts.map((item, itemIndex) => itemIndex === index ? { ...item, mediaUrl: value.trim() } : item) })}
                  placeholder="https://example.com/part-video"
                />
                <div className="button-row">
                  <UploadButton
                    label={part.mediaUrl ? "Replace part video by upload" : "Or upload part video"}
                    accept="video/*"
                    kind="video"
                    small
                    storage={effectiveStorage}
                    onUploaded={async (result) => {
                      update({ parts: form.parts.map((item, itemIndex) => itemIndex === index ? { ...item, mediaUrl: result.url } : item) });
                    }}
                  />
                  {part.mediaUrl && <span className="pill ok">Video ready</span>}
                </div>
                <Field label="Part duration (seconds)" type="number" value={part.duration} onChange={(value) => update({ parts: form.parts.map((item, itemIndex) => itemIndex === index ? { ...item, duration: value.replace(/[^\d]/g, "") } : item) })} />
              </div>
            ))}
            <button type="button" className="btn" onClick={() => update({ parts: [...form.parts, { title: `Part ${form.parts.length + 1}`, description: "", mediaUrl: "", thumbnailUrl: "", duration: "" }] })}>
              <Icon name="plus" size={15} /> Add part
            </button>
          </section>

          <section className="panel">
            <div className="panel-head"><h2>4. Chapters</h2></div>
            {form.chapters.map((chapter, index) => (
              <div className="chapter-row" key={index}>
                <Field label={`Chapter ${index + 1}`} value={chapter.title} onChange={(value) => update({ chapters: form.chapters.map((item, itemIndex) => itemIndex === index ? { ...item, title: value } : item) })} />
                <Field label="Starts at" value={chapter.start} onChange={(value) => update({ chapters: form.chapters.map((item, itemIndex) => itemIndex === index ? { ...item, start: value } : item) })} placeholder="1:30" />
                <button type="button" className="icon-btn danger" onClick={() => update({ chapters: form.chapters.filter((_, chapterIndex) => chapterIndex !== index) })} aria-label="Remove chapter"><Icon name="trash" size={16} /></button>
              </div>
            ))}
            <button type="button" className="btn" onClick={() => update({ chapters: [...form.chapters, { title: "", start: "0:00" }] })}>
              <Icon name="plus" size={15} /> Add chapter
            </button>
          </section>
        </div>

        <aside className="upload-side">
          <section className="panel sticky">
            <h2>Publish</h2>
            <label className="field">
              <span>Release</span>
              <select value={form.status} onChange={(event) => update({ status: event.target.value as PublishStatus })}>
                <option value="DRAFT">Save as draft</option>
                <option value="PUBLISHED">Publish now</option>
                <option value="SCHEDULED">Schedule</option>
              </select>
            </label>
            {form.status === "SCHEDULED" && (
              <Field label="Release at" type="datetime-local" value={form.scheduledAt} onChange={(value) => update({ scheduledAt: value })} />
            )}

            <div className="toggle-stack">
              <Toggle label="Feature on home" checked={form.featured} onChange={(checked) => update({ featured: checked })} />
              <Toggle label="Allow download requests" checked={form.downloadAllowed} onChange={(checked) => update({ downloadAllowed: checked })} />
              {isAudio && (
                <>
                  <Toggle label="Add to music library" checked={form.inMusicLibrary} onChange={(checked) => update({ inMusicLibrary: checked })} />
                  <Toggle label="Make the default track" checked={form.isDefaultTrack} onChange={(checked) => update({ isDefaultTrack: checked })} />
                </>
              )}
            </div>

            <div className="button-stack">
              <button type="button" className="btn btn-neon wide" disabled={busy || uploading} onClick={() => save(form.status)}>
                {busy ? "Saving…" : form.status === "PUBLISHED" ? "Publish production" : form.status === "SCHEDULED" ? "Schedule production" : "Save draft"}
              </button>
              {form.status !== "PUBLISHED" && (
                <button type="button" className="btn wide" disabled={busy || uploading} onClick={() => save("PUBLISHED")}>Publish now</button>
              )}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Content manager                                                            */
/* -------------------------------------------------------------------------- */

type EditDraft = {
  id: string;
  type: MediaType;
  title: string;
  description: string;
  category: string;
  collection: string;
  status: PublishStatus;
  scheduledAt: string;
  duration: string;
  artist: string;
  captionsUrl: string;
  docLength: "SHORT" | "LONG";
  mediaUrl: string;
  thumbnailUrl: string;
  sourceType: string;
  sourceUrl: string;
  externalId: string;
  downloadAllowed: boolean;
  featured: boolean;
  inMusicLibrary: boolean;
  isDefaultTrack: boolean;
  parts: DraftPart[];
  chapters: DraftChapter[];
};

function draftFrom(production: AdminProduction): EditDraft {
  return {
    id: production.id,
    type: production.type,
    title: production.title,
    description: production.description || "",
    category: production.category || "",
    collection: production.collection || "",
    status: production.status,
    scheduledAt: toLocalInput(production.scheduledAt),
    duration: production.duration ? String(production.duration) : "",
    artist: production.artist || "",
    captionsUrl: production.captionsUrl || "",
    docLength: production.docLength === "SHORT" ? "SHORT" : "LONG",
    mediaUrl: production.mediaUrl || "",
    thumbnailUrl: production.thumbnailUrl || "",
    sourceType: (production as any).sourceType || "upload",
    sourceUrl: (production as any).sourceUrl || "",
    externalId: (production as any).externalId || "",
    downloadAllowed: production.downloadAllowed,
    featured: production.featured,
    inMusicLibrary: production.inMusicLibrary,
    isDefaultTrack: production.isDefaultTrack,
    parts: (production.parts || []).map((part) => ({
      title: part.title,
      description: part.description || "",
      mediaUrl: part.mediaUrl || "",
      thumbnailUrl: part.thumbnailUrl || "",
      duration: part.duration ? String(part.duration) : "",
    })),
    chapters: (production.chapters || []).map((chapter) => ({ title: chapter.title, start: secondsToClock(chapter.startSeconds) })),
  };
}

export function ContentManager() {
  return <OwnerGate><ContentManagerInner /></OwnerGate>;
}

function ContentManagerInner() {
  const { config, toast } = useApp();
  const [items, setItems] = useState<AdminProduction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<EditDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [storageProvider, setStorageProvider] = useState<"auto" | "vercel_blob" | "cloudflare_r2">("auto");
  const r2Available = Boolean(config.r2Enabled);
  const blobAvailable = Boolean(config.storageProviders?.vercelBlob);
  const effectiveStorage: StorageTarget = storageProvider === "cloudflare_r2" ? "r2" : storageProvider === "vercel_blob" ? "blob" : config.storage;

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await api<{ items: AdminProduction[] }>("/api/productions?all=1&limit=200");
      setItems(data.items);
      setSelectedId((previous) => (previous && data.items.some((item) => item.id === previous) ? previous : data.items[0]?.id || null));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load productions.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const selected = useMemo(() => items.find((item) => item.id === selectedId) || null, [items, selectedId]);

  useEffect(() => {
    setDraft(selected ? draftFrom(selected) : null);
  }, [selectedId, selected]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return items.filter((item) => {
      if (typeFilter && item.type !== typeFilter) return false;
      if (statusFilter && item.status !== statusFilter) return false;
      if (!needle) return true;
      return `${item.title} ${item.category} ${item.description}`.toLowerCase().includes(needle);
    });
  }, [items, query, typeFilter, statusFilter]);

  const patch = (value: Partial<EditDraft>) => setDraft((current) => (current ? { ...current, ...value } : current));

  const save = async (override?: Partial<EditDraft>) => {
    if (!draft) return;
    const next = { ...draft, ...override };
    if (next.title.trim().length < 2) return toast("A title is required.", "error");
    if (next.status === "SCHEDULED" && !next.scheduledAt) return toast("Choose the scheduled release time.", "error");
    if (next.sourceType === "youtube_embed" && !next.externalId.trim()) return toast("YouTube source needs a video ID.", "error");
    setBusy(true);
    try {
      const result = await api<{ production: AdminProduction }>("/api/productions", {
        method: "PATCH",
        body: JSON.stringify({
          ...next,
          duration: next.duration ? Number(next.duration) : null,
          scheduledAt: next.scheduledAt ? fromLocalInput(next.scheduledAt) : null,
          sourceUrl: next.sourceUrl || null,
          externalId: next.externalId || null,
          downloadAllowed: next.sourceType === "youtube_embed" ? false : next.downloadAllowed,
          parts: next.parts.map((part) => ({ ...part, duration: part.duration ? Number(part.duration) : null })),
          chapters: next.chapters.map((chapter) => ({ title: chapter.title, startSeconds: clockToSeconds(chapter.start) })),
        }),
      });
      setItems((current) => current.map((item) => item.id === result.production.id ? { ...result.production, _count: item._count } : item));
      setDraft(draftFrom(result.production));
      toast("Changes saved.", "success");
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not save changes.", "error");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (production: AdminProduction) => {
    if (!window.confirm(`Delete “${production.title}”? Its parts, chapters, comments, likes and download requests are removed too. This cannot be undone.`)) return;
    try {
      await api(`/api/productions?id=${encodeURIComponent(production.id)}`, { method: "DELETE" });
      setItems((current) => current.filter((item) => item.id !== production.id));
      setSelectedId((previous) => (previous === production.id ? null : previous));
      toast("Production deleted.", "success");
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not delete the production.", "error");
    }
  };

  const setPart = (index: number, value: Partial<DraftPart>) => {
    if (!draft) return;
    patch({ parts: draft.parts.map((part, partIndex) => (partIndex === index ? { ...part, ...value } : part)) });
  };
  const setChapter = (index: number, value: Partial<DraftChapter>) => {
    if (!draft) return;
    patch({ chapters: draft.chapters.map((chapter, chapterIndex) => (chapterIndex === index ? { ...chapter, ...value } : chapter)) });
  };
  const movePart = (index: number, direction: -1 | 1) => {
    if (!draft) return;
    const target = index + direction;
    if (target < 0 || target >= draft.parts.length) return;
    const parts = [...draft.parts];
    [parts[index], parts[target]] = [parts[target], parts[index]];
    patch({ parts });
  };

  return (
    <div className="page studio-page">
      <PageHead eyebrow="Creator studio" title="Content manager" subtitle="Edit, schedule, archive or delete every production.">
        <Link href="/studio/upload" className="btn btn-neon"><Icon name="plus" size={16} /> New production</Link>
      </PageHead>

      {loading && <Loading label="Loading productions…" />}
      {error && <ErrorState message={error} retry={load} />}

      {!loading && !error && (
        <div className="editor-layout content-layout">
          <aside className="editor-side">
            <div className="editor-filters">
              <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search title, category…" aria-label="Search productions" />
              <div className="form-grid two tight">
                <select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)} aria-label="Filter by type">
                  <option value="">All types</option>
                  {Object.keys(TYPE_LABEL).map((type) => <option key={type} value={type}>{TYPE_LABEL[type]}</option>)}
                </select>
                <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="Filter by status">
                  <option value="">All statuses</option>
                  {Object.keys(STATUS_LABEL).map((status) => <option key={status} value={status}>{STATUS_LABEL[status]}</option>)}
                </select>
              </div>
              <small className="muted">{filtered.length} of {items.length}</small>
            </div>
            <div className="editor-section-list tall">
              {filtered.length === 0 && <p className="empty">No productions match the filters.</p>}
              {filtered.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  className={cx("content-item", item.id === selectedId && "active")}
                  onClick={() => setSelectedId(item.id)}
                >
                  <span className="mini-thumb">{item.thumbnailUrl ? <img src={item.thumbnailUrl} alt="" /> : <Icon name={item.type === "AUDIO" ? "audio" : item.type === "IMAGE" ? "image" : "video"} size={16} />}</span>
                  <span className="content-item-text">
                    <strong>{item.title}</strong>
                    <small>{TYPE_LABEL[item.type]} · {fmtCount(item.viewCount)} views</small>
                  </span>
                  <StatusBadge status={item.status} />
                </button>
              ))}
            </div>
          </aside>

          <div className="editor-main">
            {!draft || !selected ? (
              <EmptyState title="Select a production" body="Choose an item on the left to edit its details, parts and chapters." />
            ) : (
              <>
                <div className="editor-toolbar">
                  <div>
                    <h2>{selected.title}</h2>
                    <p className="muted small">
                      {TYPE_LABEL[selected.type]} · {selected.slug} · {fmtCount(selected.viewCount)} views · {selected._count?.comments ?? 0} comments
                    </p>
                  </div>
                  <div className="button-row wrap">
                    <Link href={`/watch/${selected.id}`} className="btn small"><Icon name="eye" size={15} /> View</Link>
                    <button type="button" className="btn btn-neon small" onClick={() => save()} disabled={busy}>{busy ? "Saving…" : "Save changes"}</button>
                    <button type="button" className="btn small danger" onClick={() => remove(selected)}><Icon name="trash" size={15} /> Delete</button>
                  </div>
                </div>

                <div className="status-strip">
                  {(["DRAFT", "PUBLISHED", "SCHEDULED", "ARCHIVED"] as PublishStatus[]).map((status) => (
                    <button
                      type="button"
                      key={status}
                      className={cx("status-chip", draft.status === status && "active", status.toLowerCase())}
                      onClick={() => save({ status })}
                      disabled={busy}
                    >
                      {STATUS_LABEL[status]}
                    </button>
                  ))}
                  {draft.status === "SCHEDULED" && <span className="muted small">Releases {draft.scheduledAt ? fmtDateTime(fromLocalInput(draft.scheduledAt)) : "when you set a time"}</span>}
                </div>

                <section className="panel">
                  <div className="panel-head"><h2>Details</h2><span className="muted small">Updated {fmtDate(selected.updatedAt)}</span></div>
                  <Field label="Title" value={draft.title} onChange={(value) => patch({ title: value })} />
                  <Area label="Description" rows={6} value={draft.description} onChange={(value) => patch({ description: value })} />
                  <div className="form-grid two">
                    <Field label="Category" value={draft.category} onChange={(value) => patch({ category: value })} />
                    {draft.type === "IMAGE" ? (
                      <label className="field">
                        <span>Photo collection</span>
                        <select value={draft.collection || "Fashion"} onChange={(event) => patch({ collection: event.target.value })}>
                          <option value="Fashion">Fashion</option>
                          <option value="Commercial">Commercial</option>
                          <option value="Sports">Sports</option>
                        </select>
                      </label>
                    ) : (
                      <Field label="Collection / series" value={draft.collection} onChange={(value) => patch({ collection: value })} />
                    )}
                    {(draft.type === "DOCUMENTARY" || draft.type === "VIDEO" || draft.type === "HIGHLIGHT") && (
                      <label className="field">
                        <span>{draft.type === "DOCUMENTARY" ? "Documentary length" : "Video format"}</span>
                        <select value={draft.docLength === "SHORT" ? "SHORT" : "LONG"} onChange={(event) => patch({ docLength: event.target.value === "LONG" ? "LONG" : "SHORT" })}>
                          <option value="LONG">Long video</option>
                          <option value="SHORT">Short video</option>
                        </select>
                      </label>
                    )}
                    <Field label="Duration (seconds)" type="number" value={draft.duration} onChange={(value) => patch({ duration: value.replace(/[^\d]/g, "") })} />
                    {draft.type === "AUDIO" && <Field label="Artist" value={draft.artist} onChange={(value) => patch({ artist: value })} />}
                    <Field label="Captions URL" value={draft.captionsUrl} onChange={(value) => patch({ captionsUrl: value })} />
                    {draft.status === "SCHEDULED" && <Field label="Release at" type="datetime-local" value={draft.scheduledAt} onChange={(value) => patch({ scheduledAt: value })} />}
                  </div>
                  <div className="toggle-stack">
                    <Toggle label="Featured on home" checked={draft.featured} onChange={(checked) => patch({ featured: checked })} />
                    <Toggle label="Allow download requests" checked={draft.downloadAllowed} onChange={(checked) => patch({ downloadAllowed: checked })} />
                    {draft.type === "AUDIO" && (
                      <>
                        <Toggle label="In music library" checked={draft.inMusicLibrary} onChange={(checked) => patch({ inMusicLibrary: checked })} />
                        <Toggle label="Default soundtrack" checked={draft.isDefaultTrack} onChange={(checked) => patch({ isDefaultTrack: checked })} />
                      </>
                    )}
                  </div>
                </section>

                <section className="panel">
                  <div className="panel-head"><h2>Media</h2><span className="pill">{draft.sourceType === "cloudflare_r2" ? "Cloudflare R2" : draft.sourceType === "youtube_embed" ? "YouTube embed" : draft.sourceType === "direct_url" ? "External URL" : draft.sourceType === "vercel_blob" ? "Vercel Blob" : "Upload"}</span></div>
                  <div className="form-grid two">
                    <label className="field">
                      <span>Source type</span>
                      <select value={draft.sourceType} onChange={(e) => patch({ sourceType: e.target.value, downloadAllowed: e.target.value === "youtube_embed" ? false : draft.downloadAllowed })}>
                        <option value="upload">Upload (local/server)</option>
                        <option value="vercel_blob">Vercel Blob</option>
                        <option value="cloudflare_r2">Cloudflare R2</option>
                        <option value="youtube_embed">YouTube embed</option>
                        <option value="direct_url">Direct video URL</option>
                      </select>
                    </label>
                    <Field label="External/source URL" value={draft.sourceUrl} onChange={(v) => patch({ sourceUrl: v })} placeholder="https://youtube.com/watch?v=... or direct public video URL" />
                  </div>
                  <Field
                    label="Main media URL (video, audio, or image)"
                    value={draft.sourceType === "direct_url" ? draft.mediaUrl : ""}
                    onChange={(value) => {
                      const url = value.trim();
                      patch({
                        mediaUrl: url,
                        sourceUrl: url,
                        sourceType: url ? "direct_url" : "upload",
                        externalId: "",
                      });
                    }}
                    placeholder="https://example.com/media"
                  />
                  {draft.sourceType === "youtube_embed" && (
                    <div className="form-grid two" style={{ marginTop: 10 }}>
                      <Field label="YouTube video ID" value={draft.externalId} onChange={(v) => patch({ externalId: v.trim() })} placeholder="e.g. dQw4w9WgXcQ" />
                      <div className="field">
                        <span>Preview</span>
                        {draft.externalId ? (
                          <div style={{ position: "relative", paddingTop: "56.25%", borderRadius: 10, overflow: "hidden", background: "#000" }}>
                            <iframe src={`https://www.youtube.com/embed/${encodeURIComponent(draft.externalId)}`} title="YouTube preview" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: 0 }} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen />
                          </div>
                        ) : <small className="muted">Enter a YouTube video ID to preview.</small>}
                      </div>
                    </div>
                  )}
                  {draft.sourceType === "youtube_embed" && <p className="muted small" style={{ marginTop: 8 }}>YouTube videos are embedded using the official player and are never downloaded to your storage. Downloads are disabled for YouTube embeds.</p>}
                  <label className="field" style={{ marginTop: 10 }}>
                    <span>Upload provider for replacements</span>
                    <select value={storageProvider} onChange={(event) => setStorageProvider(event.target.value as "auto" | "vercel_blob" | "cloudflare_r2")}>
                      <option value="auto">Auto (recommended)</option>
                      <option value="cloudflare_r2" disabled={!r2Available}>Cloudflare R2 {r2Available ? "" : "(not configured)"}</option>
                      <option value="vercel_blob" disabled={!blobAvailable}>Vercel Blob {blobAvailable ? "" : "(not configured)"}</option>
                    </select>
                    <small className="muted">Only new replacements use this provider. Existing media and URLs are never migrated.</small>
                  </label>
                  <div className="form-grid two" style={{ marginTop: 10 }}>
                    <div className="field">
                      <span>Main file</span>
                      <div className="button-row">
                        <UploadButton
                          label="Replace main file"
                          accept={draft.type === "IMAGE" ? "image/*" : draft.type === "AUDIO" ? "audio/*" : "video/*"}
                          kind={draft.type === "IMAGE" ? "image" : draft.type === "AUDIO" ? "audio" : "video"}
                          small
                          storage={effectiveStorage}
                          onUploaded={async (result) => {
                            const nextSourceType = result.provider === "cloudflare_r2" ? "cloudflare_r2" : result.provider === "vercel_blob" ? "vercel_blob" : "upload";
                            patch({ mediaUrl: result.url, sourceType: nextSourceType, sourceUrl: "", externalId: "" });
                            toast("New file uploaded. Save changes to apply it.", "success");
                          }}
                        />
                        {draft.mediaUrl && <a className="link-btn" href={draft.mediaUrl} target="_blank" rel="noreferrer">Open current file</a>}
                      </div>
                    </div>
                    <div className="field">
                      <span>Thumbnail</span>
                      <div className="button-row">
                        <UploadButton label="Upload thumbnail" accept="image/*" kind="image" small storage={effectiveStorage} onUploaded={(result) => patch({ thumbnailUrl: result.url })} />
                        {draft.thumbnailUrl && <button type="button" className="btn small danger" onClick={() => patch({ thumbnailUrl: "" })}>Remove</button>}
                      </div>
                      {draft.thumbnailUrl && <img className="editor-preview-image" src={draft.thumbnailUrl} alt="" />}
                      <Field
                        label="Thumbnail image URL"
                        value={draft.thumbnailUrl}
                        onChange={(value) => patch({ thumbnailUrl: value.trim() })}
                        placeholder="https://example.com/thumbnail.jpg"
                        hint="Paste a direct public image URL."
                      />
                    </div>
                  </div>
                </section>

                <section className="panel">
                  <div className="panel-head"><h2>Parts ({draft.parts.length})</h2></div>
                  {draft.parts.map((part, index) => (
                    <div className="editor-row-card" key={index}>
                      <div className="editor-row-head">
                        <strong>{part.title || `Part ${index + 1}`}</strong>
                        <div className="button-row">
                          <button type="button" className="icon-btn tiny" onClick={() => movePart(index, -1)} aria-label="Move part up"><Icon name="chevron" size={13} className="rotate-up" /></button>
                          <button type="button" className="icon-btn tiny" onClick={() => movePart(index, 1)} aria-label="Move part down"><Icon name="chevron" size={13} className="rotate-down" /></button>
                          <button type="button" className="icon-btn tiny danger" onClick={() => patch({ parts: draft.parts.filter((_, partIndex) => partIndex !== index) })} aria-label="Remove part"><Icon name="trash" size={13} /></button>
                        </div>
                      </div>
                      <div className="form-grid two">
                        <Field label="Part title" value={part.title} onChange={(value) => setPart(index, { title: value })} />
                        <Field label="Duration (seconds)" type="number" value={part.duration} onChange={(value) => setPart(index, { duration: value.replace(/[^\d]/g, "") })} />
                      </div>
                      <Area label="Description" rows={2} value={part.description} onChange={(value) => setPart(index, { description: value })} />
                      <Field
                        label="Part video URL"
                        value={part.mediaUrl}
                        onChange={(value) => setPart(index, { mediaUrl: value.trim() })}
                        placeholder="https://example.com/part-video"
                      />
                      <div className="button-row">
                        <UploadButton label="Or replace part video by upload" accept="video/*" kind="video" small storage={effectiveStorage} onUploaded={(result) => setPart(index, { mediaUrl: result.url })} />
                        {part.mediaUrl && <a className="link-btn" href={part.mediaUrl} target="_blank" rel="noreferrer">Open file</a>}
                      </div>
                    </div>
                  ))}
                  <button type="button" className="btn small" onClick={() => patch({ parts: [...draft.parts, { title: `Part ${draft.parts.length + 1}`, description: "", mediaUrl: "", thumbnailUrl: "", duration: "" }] })}>
                    <Icon name="plus" size={14} /> Add part
                  </button>
                </section>

                <section className="panel">
                  <div className="panel-head"><h2>Chapters ({draft.chapters.length})</h2></div>
                  {draft.chapters.map((chapter, index) => (
                    <div className="chapter-row" key={index}>
                      <Field label={`Chapter ${index + 1}`} value={chapter.title} onChange={(value) => setChapter(index, { title: value })} />
                      <Field label="Starts at" value={chapter.start} onChange={(value) => setChapter(index, { start: value })} placeholder="1:30" />
                      <button type="button" className="icon-btn danger" onClick={() => patch({ chapters: draft.chapters.filter((_, chapterIndex) => chapterIndex !== index) })} aria-label="Remove chapter"><Icon name="trash" size={16} /></button>
                    </div>
                  ))}
                  <button type="button" className="btn small" onClick={() => patch({ chapters: [...draft.chapters, { title: "", start: "0:00" }] })}>
                    <Icon name="plus" size={14} /> Add chapter
                  </button>
                </section>

                <div className="editor-bottom">
                  <button type="button" className="btn btn-neon" onClick={() => save()} disabled={busy}>{busy ? "Saving…" : "Save changes"}</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Download requests                                                          */
/* -------------------------------------------------------------------------- */

export function RequestsPage() {
  return <OwnerGate><RequestsInner /></OwnerGate>;
}

function RequestsInner() {
  const { toast } = useApp();
  const [items, setItems] = useState<DownloadItem[]>([]);
  const [filter, setFilter] = useState("PENDING");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await api<{ items: DownloadItem[] }>(`/api/downloads${filter ? `?status=${filter}` : ""}`);
      setItems(data.items);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load download requests.");
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    void load();
  }, [load]);

  const decide = async (item: DownloadItem, decision: "APPROVE" | "REJECT") => {
    setBusyId(item.id);
    try {
      await api("/api/downloads/decide", { method: "POST", body: JSON.stringify({ id: item.id, decision, note: notes[item.id] || "" }) });
      toast(decision === "APPROVE" ? "Download approved." : "Request rejected.", "success");
      setNotes((current) => ({ ...current, [item.id]: "" }));
      await load();
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not update the request.", "error");
    } finally {
      setBusyId("");
    }
  };

  return (
    <div className="page studio-page">
      <PageHead
        eyebrow="Download approvals"
        title="Download requests"
        subtitle="Approved links expire after 24 hours and can only be used by the requester. They appear in the viewer's Library."
      >
        <button type="button" className="btn" onClick={load} disabled={loading}><Icon name="eye" size={16} /> Refresh</button>
      </PageHead>

      <div className="filter-row">
        {["PENDING", "APPROVED", "REJECTED", "EXPIRED", ""].map((status) => (
          <button key={status || "ALL"} type="button" className={cx("filter-chip", filter === status && "active")} onClick={() => setFilter(status)}>
            {status ? REQUEST_LABEL[status] || status : "All"}
          </button>
        ))}
      </div>

      {loading && <Loading label="Loading requests…" />}
      {error && <ErrorState message={error} retry={load} />}

      {!loading && !error && items.length === 0 && (
        <EmptyState title="No requests in this view" body="Viewers can request a download from any production where downloads are enabled." />
      )}

      {!loading && !error && items.length > 0 && (
        <div className="request-list">
          {items.map((item) => (
            <article className="request-card" key={item.id}>
              <div className="request-main">
                <span className="mini-thumb large">{item.production.thumbnailUrl ? <img src={item.production.thumbnailUrl} alt="" /> : <Icon name="download" size={18} />}</span>
                <div className="request-info">
                  <div className="request-title">
                    <strong>{item.production.title}</strong>
                    <StatusBadge status={item.status} />
                  </div>
                  <p className="muted small">
                    {item.email} · requested {fmtDateTime(item.requestedAt)}
                    {item.decidedAt ? ` · decided ${fmtDate(item.decidedAt)}` : ""}
                  </p>
                  {item.tokenExpiresAt && (
                    <p className="small">
                      <span className={cx("pill", new Date(item.tokenExpiresAt) > new Date() ? "ok" : "warn")}>
                        {new Date(item.tokenExpiresAt) > new Date() ? "Link valid until " : "Link expired "}
                        {fmtDateTime(item.tokenExpiresAt)}
                      </span>
                      {item.downloadCount > 0 && <span className="muted"> · {item.downloadCount} download{item.downloadCount === 1 ? "" : "s"}</span>}
                    </p>
                  )}
                  <p className="muted small">Type: {TYPE_LABEL[item.production.type]} · Request id: <span className="mono">{item.id}</span></p>
                </div>
              </div>
              {item.status === "PENDING" ? (
                <div className="request-actions">
                  <input value={notes[item.id] || ""} onChange={(event) => setNotes((current) => ({ ...current, [item.id]: event.target.value }))} placeholder="Optional note to the requester" maxLength={500} aria-label="Decision note" />
                  <div className="button-row">
                    <button type="button" className="btn btn-neon" onClick={() => decide(item, "APPROVE")} disabled={busyId === item.id}><Icon name="check" size={16} /> Approve</button>
                    <button type="button" className="btn danger" onClick={() => decide(item, "REJECT")} disabled={busyId === item.id}><Icon name="close" size={16} /> Reject</button>
                  </div>
                </div>
              ) : (
                <Link href={`/watch/${item.production.id}`} className="btn small">Open production</Link>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Comment moderation                                                         */
/* -------------------------------------------------------------------------- */

type AdminComment = {
  id: string;
  body: string;
  status: "VISIBLE" | "HIDDEN";
  createdAt: string;
  user: { id: string; name: string | null; email: string | null };
  production: { id: string; title: string; slug: string; type: MediaType; thumbnailUrl: string | null };
};

export function CommentsAdmin() {
  return <OwnerGate><CommentsInner /></OwnerGate>;
}

function CommentsInner() {
  const { toast } = useApp();
  const [items, setItems] = useState<AdminComment[]>([]);
  const [status, setStatus] = useState("");
  const [query, setQuery] = useState("");
  const [applied, setApplied] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (status) params.set("status", status);
      if (applied) params.set("q", applied);
      const data = await api<{ items: AdminComment[] }>(`/api/admin/comments?${params.toString()}`);
      setItems(data.items);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load comments.");
    } finally {
      setLoading(false);
    }
  }, [status, applied]);

  useEffect(() => {
    void load();
  }, [load]);

  const moderate = async (comment: AdminComment, next: "VISIBLE" | "HIDDEN") => {
    try {
      await api("/api/comments", { method: "PATCH", body: JSON.stringify({ id: comment.id, status: next }) });
      setItems((current) => current.map((item) => item.id === comment.id ? { ...item, status: next } : item));
      toast(next === "HIDDEN" ? "Comment hidden from the public site." : "Comment restored.", "success");
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not moderate the comment.", "error");
    }
  };

  const remove = async (comment: AdminComment) => {
    if (!window.confirm("Delete this comment permanently? This cannot be undone.")) return;
    try {
      await api(`/api/comments?id=${encodeURIComponent(comment.id)}&action=delete`, { method: "DELETE" });
      setItems((current) => current.filter((item) => item.id !== comment.id));
      toast("Comment deleted.", "success");
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not delete the comment.", "error");
    }
  };

  return (
    <div className="page studio-page">
      <PageHead eyebrow="Community" title="Comments" subtitle="Hide or delete comments. Hidden comments stay in the database for your records.">
        <button type="button" className="btn" onClick={load}><Icon name="eye" size={16} /> Refresh</button>
      </PageHead>

      <div className="filter-row">
        <form className="inline-search" onSubmit={(event) => { event.preventDefault(); setApplied(query.trim()); }}>
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search comment, viewer or production…" aria-label="Search comments" />
          <button type="submit" className="btn small"><Icon name="search" size={15} /> Search</button>
        </form>
        {["", "VISIBLE", "HIDDEN"].map((value) => (
          <button key={value || "ALL"} type="button" className={cx("filter-chip", status === value && "active")} onClick={() => setStatus(value)}>
            {value ? (value === "VISIBLE" ? "Visible" : "Hidden") : "All"}
          </button>
        ))}
      </div>

      {loading && <Loading label="Loading comments…" />}
      {error && <ErrorState message={error} retry={load} />}

      {!loading && !error && items.length === 0 && (
        <EmptyState title="No comments found" />
      )}

      {!loading && !error && items.length > 0 && (
        <div className="comment-admin-list">
          {items.map((comment) => (
            <article className={cx("comment-admin-card", comment.status === "HIDDEN" && "hidden")} key={comment.id}>
              <Link href={`/watch/${comment.production.id}`} className="mini-thumb">
                {comment.production.thumbnailUrl ? <img src={comment.production.thumbnailUrl} alt="" /> : <Icon name="video" size={16} />}
              </Link>
              <div className="comment-admin-body">
                <div className="comment-admin-head">
                  <strong>{comment.user.name || comment.user.email || "Viewer"}</strong>
                  <span className="muted small">{fmtDateTime(comment.createdAt)}</span>
                  <span className={cx("pill", comment.status === "VISIBLE" ? "ok" : "warn")}>{comment.status === "VISIBLE" ? "Visible" : "Hidden"}</span>
                </div>
                <p>{comment.body}</p>
                <Link href={`/watch/${comment.production.id}`} className="muted small">on {comment.production.title}</Link>
              </div>
              <div className="comment-admin-actions">
                <button type="button" className="btn small" onClick={() => moderate(comment, comment.status === "VISIBLE" ? "HIDDEN" : "VISIBLE")}>
                  <Icon name={comment.status === "VISIBLE" ? "lock" : "eye"} size={15} />
                  {comment.status === "VISIBLE" ? "Hide" : "Restore"}
                </button>
                <button type="button" className="btn small danger" onClick={() => remove(comment)}><Icon name="trash" size={15} /> Delete</button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Contact message inbox                                                      */
/* -------------------------------------------------------------------------- */

type ContactInboxItem = {
  id: string;
  name: string;
  email: string;
  body: string;
  read: boolean;
  createdAt: string;
};

export function MessagesAdmin() {
  return <OwnerGate><MessagesInner /></OwnerGate>;
}

function MessagesInner() {
  const { toast } = useApp();
  const [items, setItems] = useState<ContactInboxItem[]>([]);
  const [filter, setFilter] = useState<"ALL" | "UNREAD" | "READ">("ALL");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError("");
    try {
      const data = await api<{ items: ContactInboxItem[] }>("/api/admin/contacts");
      setItems(data.items || []);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load messages.");
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Keep the owner's inbox current while the tab stays open.
  useEffect(() => {
    const timer = window.setInterval(() => void load(true), 20_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const mark = async (item: ContactInboxItem, read: boolean) => {
    try {
      await api("/api/admin/contacts", { method: "PATCH", body: JSON.stringify({ id: item.id, read }) });
      setItems((current) => current.map((entry) => entry.id === item.id ? { ...entry, read } : entry));
      toast(read ? "Message marked as read." : "Message marked as unread.", "success");
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not update the message.", "error");
    }
  };

  const unread = items.filter((item) => !item.read).length;
  const visible = items.filter((item) => filter === "ALL" || (filter === "UNREAD" ? !item.read : item.read));

  return (
    <div className="page studio-page">
      <PageHead eyebrow="Community" title="Messages" subtitle="Messages sent from the public contact form. New arrivals appear in your notifications and here.">
        <button type="button" className="btn" onClick={() => void load()}><Icon name="eye" size={16} /> Refresh</button>
      </PageHead>

      <div className="filter-row">
        {(["ALL", "UNREAD", "READ"] as const).map((value) => (
          <button key={value} type="button" className={cx("filter-chip", filter === value && "active")} onClick={() => setFilter(value)}>
            {value === "ALL" ? "All" : value === "UNREAD" ? `Unread (${unread})` : "Read"}
          </button>
        ))}
      </div>

      {loading && <Loading label="Loading messages…" />}
      {error && <ErrorState message={error} retry={() => void load()} />}

      {!loading && !error && visible.length === 0 && (
        <EmptyState title={unread === 0 ? "No messages yet" : "No messages in this view"} />
      )}

      {!loading && !error && visible.length > 0 && (
        <div className="comment-admin-list">
          {visible.map((item) => (
            <article className={cx("comment-admin-card", !item.read && "hidden")} key={item.id}>
              <div className="comment-admin-body">
                <div className="comment-admin-head">
                  <strong>{item.name}</strong>
                  <a className="muted small" href={`mailto:${item.email}`}>{item.email}</a>
                  <span className="muted small">{fmtDateTime(item.createdAt)}</span>
                  <span className={cx("pill", item.read ? "ok" : "warn")}>{item.read ? "Read" : "New"}</span>
                </div>
                <p style={{ whiteSpace: "pre-wrap" }}>{item.body}</p>
              </div>
              <div className="comment-admin-actions">
                <button type="button" className="btn small" onClick={() => void mark(item, !item.read)}>
                  <Icon name={item.read ? "eye" : "check"} size={15} />
                  {item.read ? "Mark unread" : "Mark read"}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Settings                                                                   */
/* -------------------------------------------------------------------------- */

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="color-field">
      <span>{label}</span>
      <div>
        <input type="color" value={/^#[0-9a-f]{6}$/i.test(value) ? value : "#000000"} onChange={(event) => onChange(event.target.value)} aria-label={`${label} colour picker`} />
        <input type="text" value={value} onChange={(event) => onChange(event.target.value)} aria-label={`${label} hex value`} />
      </div>
    </label>
  );
}

const PORTFOLIO_ANIM_SECTIONS = [
  ["hero", "Hero"],
  ["skills", "Skills"],
  ["education", "Education"],
  ["experience", "Experience"],
  ["achievements", "Achievements"],
  ["certificates", "Certificates"],
  ["projects", "Projects"],
  ["gallery", "The Visual Experience"],
  ["services", "Services"],
  ["about", "About"],
  ["contact", "Contact"],
] as const;

export function SettingsPage() {
  return <OwnerGate><SettingsInner /></OwnerGate>;
}

function SettingsInner() {
  const { user, theme, setTheme, applyPreview, refresh, config, toast } = useApp();
  const themeStorage: StorageTarget = config.storage === "blob" ? "blob" : config.r2Enabled ? "r2" : "local";
  const router = useRouter();
  const [draft, setDraft] = useState<ThemeConfig>(theme);
  const [site, setSite] = useState(config.site);
  const [profileName, setProfileName] = useState(user?.name || "");
  const [profileEmail, setProfileEmail] = useState(user?.email || "");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploadingMarquee, setUploadingMarquee] = useState(false);
  const [uploadingBranding, setUploadingBranding] = useState(false);
  const [tab, setTab] = useState<"appearance" | "branding" | "marquee" | "site" | "account">("appearance");
  const marqueeInputRef = useRef<HTMLInputElement>(null);
  const navLogoInputRef = useRef<HTMLInputElement>(null);
  const homepageLogoInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDraft(theme);
  }, [theme]);

  useEffect(() => {
    setSite(config.site);
  }, [config.site]);

  useEffect(() => {
    setProfileName(user?.name || "");
    setProfileEmail(user?.email || "");
  }, [user?.name, user?.email]);

  const update = (patch: Partial<ThemeConfig>) => {
    setDraft((current) => {
      const next = { ...current, ...patch };
      applyPreview(next);
      return next;
    });
  };

  const portfolioPreviewStyle = {
    "--pf-button-bg": draft.buttonBg,
    "--pf-button-text": draft.buttonText,
    "--pf-button-border": draft.portfolioButtonBorder,
    "--pf-button-radius": `${draft.buttonRadius}px`,
    "--pf-button-font": draft.portfolioButtonFont,
    "--pf-heading-font": draft.portfolioHeadingFont,
    "--pf-body-font": draft.portfolioBodyFont,
  } as React.CSSProperties;

  const reloadSaved = async () => {
    try {
      const data = await api<{ theme: ThemeConfig }>("/api/theme");
      setDraft(data.theme);
      setTheme(data.theme);
      toast("Restored the saved appearance.", "success");
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not reload the theme.", "error");
    }
  };

  const saveTheme = async (message = "Appearance saved for every visitor.") => {
    setBusy(true);
    try {
      const data = await api<{ theme: ThemeConfig }>("/api/theme", { method: "PUT", body: JSON.stringify({ theme: draft }) });
      setDraft(data.theme);
      setTheme(data.theme);
      toast(message, "success");
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not save the settings.", "error");
    } finally {
      setBusy(false);
    }
  };

  const uploadMarqueeImage = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setUploadingMarquee(true);
    try {
      const result = await uploadFile(file, "image", themeStorage);
      update({ marqueeImage: result.url });
      toast("Image uploaded. Save the marquee to publish it.", "success");
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not upload the marquee image.", "error");
    } finally {
      setUploadingMarquee(false);
    }
  };

  const uploadBrandingImage = async (
    event: React.ChangeEvent<HTMLInputElement>,
    target: "nav" | "homepage" | "hero"
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setUploadingBranding(true);
    try {
      const result = await uploadFile(file, "image", themeStorage);
      if (target === "nav") update({ navLogo: result.url });
      if (target === "homepage") update({ homepageLogo: result.url });
      if (target === "hero") update({ homepageHeroBackground: result.url });
      toast("Image uploaded. Save branding to publish it.", "success");
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not upload the branding image.", "error");
    } finally {
      setUploadingBranding(false);
    }
  };

  const previewMarquee = () => {
    applyPreview(draft);
    router.push("/images");
  };

  const previewPortfolio = () => {
    applyPreview(draft);
    router.push("/portfolio");
  };

  const toggleAnimatedSection = (kind: string, checked: boolean) => {
    const current = draft.portfolioAnimatedSections;
    const next = checked ? [...new Set([...current, kind])] : current.filter((item) => item !== kind);
    update({ portfolioAnimatedSections: next });
  };

  const saveSite = async () => {
    setBusy(true);
    try {
      await api("/api/site", { method: "PATCH", body: JSON.stringify({ site }) });
      const data = await api<{ theme: ThemeConfig }>("/api/theme", {
        method: "PUT",
        body: JSON.stringify({ theme: draft }),
      });
      setDraft(data.theme);
      setTheme(data.theme);
      await refresh();
      toast("Site details, buttons, fonts and animations saved.", "success");
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not save site and portfolio settings.", "error");
    } finally {
      setBusy(false);
    }
  };

  const saveProfile = async () => {
    const nextEmail = profileEmail.trim().toLowerCase();
    const changingEmail = user?.role === "OWNER" && nextEmail !== user.email;
    const changingPassword = user?.role === "OWNER" && newPassword.length > 0;
    if (changingEmail && !currentPassword) {
      toast("Enter your current password to change the email.", "error");
      return;
    }
    if (changingPassword && newPassword !== confirmPassword) {
      toast("New passwords do not match.", "error");
      return;
    }
    if (changingPassword && newPassword.length < 10) {
      toast("Choose a new password with at least 10 characters.", "error");
      return;
    }
    setBusy(true);
    try {
      const body: Record<string, string> = { name: profileName };
      if (changingEmail) body.email = nextEmail;
      if (changingPassword) body.password = newPassword;
      if (changingEmail || changingPassword) body.currentPassword = currentPassword;
      await api("/api/auth/profile", { method: "PATCH", body: JSON.stringify(body) });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      await refresh();
      toast(changingEmail || changingPassword ? "Account details updated." : "Profile updated.", "success");
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not update your profile.", "error");
    } finally {
      setBusy(false);
    }
  };

  const marqueeText = draft.marqueeText.replace(/\s+/g, " ").trim();
  const marqueeImage = draft.marqueeImage.trim();
  const marqueeHasContent = Boolean(marqueeText || marqueeImage);
  const marqueeDuration = `${Math.min(90, Math.max(4, 360 / Math.max(6, draft.marqueeSpeed)))}s`;
  const saveLabel = busy ? "Saving…" : tab === "marquee" ? "Save marquee" : tab === "branding" ? "Save portfolio branding" : tab === "site" ? "Save site & portfolio" : tab === "account" ? "Save account" : "Save appearance";
  const saveCurrent = () => {
    if (tab === "marquee") return saveTheme("Marquee saved for every visitor.");
    if (tab === "branding") return saveTheme("Portfolio branding and homepage appearance saved.");
    if (tab === "site") return saveSite();
    if (tab === "account") return saveProfile();
    return saveTheme();
  };

  return (
    <div className="page studio-page">
      <PageHead eyebrow="Owner settings" title="Settings" subtitle="Shape the appearance, marquee, site identity and your account.">
        {(tab === "appearance" || tab === "branding" || tab === "marquee" || tab === "site") && (
          <button type="button" className="btn" onClick={reloadSaved}><Icon name="eye" size={16} /> Revert preview</button>
        )}
        <button type="button" className="btn btn-neon" onClick={() => void saveCurrent()} disabled={busy}>{saveLabel}</button>
      </PageHead>

      <div className="settings-tabs">
        {([["appearance", "Appearance"], ["branding", "Portfolio Branding & Appearance"], ["marquee", "Marquee"], ["site", "Site & portfolio"], ["account", "Account & system"]] as const).map(([value, label]) => (
          <button key={value} type="button" className={cx(tab === value && "active")} onClick={() => setTab(value)}>{label}</button>
        ))}
      </div>

      {tab === "appearance" && (
        <div className="settings-grid">
          <section className="panel">
            <div className="panel-head"><h2>Colours</h2></div>
            <div className="color-grid">
              <ColorField label="Text colour" value={draft.textColor || "#ffffff"} onChange={(value) => update({ textColor: value })} />
              <ColorField label="Secondary text colour" value={draft.mutedTextColor || "#a1a1aa"} onChange={(value) => update({ mutedTextColor: value })} />
              <ColorField label="Scroll bar colour" value={draft.scrollbarColor || "#1FDCC4"} onChange={(value) => update({ scrollbarColor: value })} />
              <ColorField label="Mouse trail colour" value={draft.trailColor} onChange={(value) => update({ trailColor: value })} />
            </div>
            <p className="muted small">Text colours apply across the site, including the whole portfolio.</p>
          </section>

          <section className="panel preview-panel">
            <div className="panel-head"><h2>Live preview</h2></div>
            <div className="preview-card">
              <span className="eyebrow"><span className="live-dot on" /> Gad Shingiro Portfolio</span>
              <h3>Stories worth keeping.</h3>
              <div className="button-row">
                <button type="button" className="btn btn-neon">Primary action</button>
                <button type="button" className="btn">Secondary</button>
              </div>
              <div className="preview-chips"><span>Documentary videos</span><span>The Visual Experience</span><span>Event Highlight</span></div>
            </div>
          </section>
        </div>
      )}

      {tab === "branding" && (
        <div className="settings-grid">
          <section className="panel">
            <div className="panel-head"><h2>Navigation logo</h2><span className="pill ok">Independent</span></div>
            <p className="muted small">Use a logo URL first, or upload a replacement as a secondary option.</p>
            {draft.navLogo && <img className="branding-preview-image nav" src={draft.navLogo} alt="Navigation logo preview" />}
            <div className="button-row">
              <button type="button" className="btn small" onClick={() => navLogoInputRef.current?.click()} disabled={uploadingBranding}>
                <Icon name="upload" size={14} /> {uploadingBranding ? "Uploading…" : "Upload navigation logo"}
              </button>
              <button type="button" className="btn small" onClick={() => update({ navLogo: "" })}>Remove</button>
              <input ref={navLogoInputRef} type="file" accept="image/*" onChange={(event) => void uploadBrandingImage(event, "nav")} hidden />
            </div>
            <Field
              label="Navigation logo image URL"
              value={draft.navLogo}
              onChange={(value) => update({ navLogo: value.trim() })}
              placeholder="https://example.com/gad-shingiro-logo.png"
              hint="Enter a direct public image URL, or use the upload button."
            />
            <label className="field"><span>Navigation logo width: {draft.navLogoWidth}px</span><input type="range" min="40" max="500" value={draft.navLogoWidth} onChange={(event) => update({ navLogoWidth: Number(event.target.value) })} /></label>
            <label className="field"><span>Navigation logo height: {draft.navLogoHeight}px</span><input type="range" min="20" max="180" value={draft.navLogoHeight} onChange={(event) => update({ navLogoHeight: Number(event.target.value) })} /></label>
          </section>

          <section className="panel">
            <div className="panel-head"><h2>Homepage logo</h2><span className="pill ok">Live preview</span></div>
            <p className="muted small">This logo is separate from the navigation logo.</p>
            {draft.homepageLogo && <img className="branding-preview-image" src={draft.homepageLogo} alt="Homepage logo preview" style={{ width: draft.homepageLogoWidth, height: draft.homepageLogoHeight, opacity: draft.homepageLogoOpacity }} />}
            <div className="button-row">
              <button type="button" className="btn small" onClick={() => homepageLogoInputRef.current?.click()} disabled={uploadingBranding}>
                <Icon name="upload" size={14} /> {uploadingBranding ? "Uploading…" : "Upload homepage logo"}
              </button>
              <button type="button" className="btn small" onClick={() => update({ homepageLogo: "" })}>Remove</button>
              <input ref={homepageLogoInputRef} type="file" accept="image/*" onChange={(event) => void uploadBrandingImage(event, "homepage")} hidden />
            </div>
            <Field
              label="Homepage logo image URL"
              value={draft.homepageLogo}
              onChange={(value) => update({ homepageLogo: value.trim() })}
              placeholder="https://example.com/homepage-logo.png"
              hint="Use a direct image URL if the logo is hosted elsewhere."
            />
            <label className="field"><span>Logo width: {draft.homepageLogoWidth}px</span><input type="range" min="80" max="1000" value={draft.homepageLogoWidth} onChange={(event) => update({ homepageLogoWidth: Number(event.target.value) })} /></label>
            <label className="field"><span>Logo height: {draft.homepageLogoHeight}px</span><input type="range" min="40" max="300" value={draft.homepageLogoHeight} onChange={(event) => update({ homepageLogoHeight: Number(event.target.value) })} /></label>
            <label className="field"><span>Logo opacity: {Math.round(draft.homepageLogoOpacity * 100)}%</span><input type="range" min="0.05" max="1" step="0.05" value={draft.homepageLogoOpacity} onChange={(event) => update({ homepageLogoOpacity: Number(event.target.value) })} /></label>
            <label className="field">
              <span>Homepage logo placement</span>
              <select value={draft.homepageLogoMode} onChange={(event) => update({ homepageLogoMode: event.target.value as "front" | "behind" | "nav" })}>
                <option value="front">In front of homepage content</option>
                <option value="behind">Behind homepage content</option>
                <option value="nav">Normal navigation logo only</option>
              </select>
            </label>
            <label className="field">
              <span>Logo alignment</span>
              <select value={draft.homepageLogoPosition} onChange={(event) => update({ homepageLogoPosition: event.target.value as "left" | "center" | "right" })}>
                <option value="left">Left</option>
                <option value="center">Center</option>
                <option value="right">Right</option>
              </select>
            </label>
            <label className="field"><span>Horizontal position: {draft.homepageLogoPositionX}%</span><input type="range" min="0" max="100" value={draft.homepageLogoPositionX} onChange={(event) => update({ homepageLogoPositionX: Number(event.target.value) })} /></label>
            <label className="field"><span>Vertical position: {draft.homepageLogoPositionY}%</span><input type="range" min="0" max="100" value={draft.homepageLogoPositionY} onChange={(event) => update({ homepageLogoPositionY: Number(event.target.value) })} /></label>
          </section>

          <section className="panel">
            <div className="panel-head"><h2>Homepage hero appearance</h2></div>
            <Field label="Hero text" value={draft.homepageHeroText} onChange={(value) => update({ homepageHeroText: value })} placeholder="A custom introduction for the first page" />
            <label className="field">
              <span>Text position</span>
              <select value={draft.homepageHeroTextAlign} onChange={(event) => update({ homepageHeroTextAlign: event.target.value as "left" | "center" | "right" })}>
                <option value="left">Left</option>
                <option value="center">Center</option>
                <option value="right">Right</option>
              </select>
            </label>
            <label className="field">
              <span>Background image position</span>
              <select value={draft.homepageHeroImagePosition} onChange={(event) => update({ homepageHeroImagePosition: event.target.value as "left" | "center" | "right" })}>
                <option value="left">Left</option>
                <option value="center">Center</option>
                <option value="right">Right</option>
              </select>
            </label>
            <label className="field">
              <span>Image display mode</span>
              <select value={draft.homepageHeroImageDisplay} onChange={(event) => update({ homepageHeroImageDisplay: event.target.value as "cover" | "contain" })}>
                <option value="cover">Cover</option>
                <option value="contain">Contain</option>
              </select>
            </label>
            <label className="field"><span>Background opacity: {Math.round(draft.homepageHeroBackgroundOpacity * 100)}%</span><input type="range" min="0.1" max="1" step="0.05" value={draft.homepageHeroBackgroundOpacity} onChange={(event) => update({ homepageHeroBackgroundOpacity: Number(event.target.value) })} /></label>
            <label className="field"><span>Homepage spacing: {draft.homepageSpacing}px</span><input type="range" min="0" max="80" value={draft.homepageSpacing} onChange={(event) => update({ homepageSpacing: Number(event.target.value) })} /></label>
            <Field
              label="Hero background image URL"
              value={draft.homepageHeroBackground}
              onChange={(value) => update({ homepageHeroBackground: value.trim() })}
              placeholder="https://example.com/portfolio-hero.jpg"
              hint="Direct public image URL. It appears in the preview and public homepage."
            />
            <div className="button-row">
              <button type="button" className="btn small" onClick={() => {
                const input = document.createElement("input");
                input.type = "file";
                input.accept = "image/*";
                input.onchange = (event) => void uploadBrandingImage(event as unknown as React.ChangeEvent<HTMLInputElement>, "hero");
                input.click();
              }}>Upload hero background</button>
              {draft.homepageHeroBackground && <button type="button" className="btn small" onClick={() => update({ homepageHeroBackground: "" })}>Remove background</button>}
            </div>
            {draft.homepageHeroBackground && <img className="branding-preview-image" src={draft.homepageHeroBackground} alt="Hero background preview" />}
          </section>

          <section className="panel preview-panel">
            <div className="panel-head"><h2>Branding preview</h2><span className="pill ok">Before saving</span></div>
            <div className="branding-live-preview" style={{ backgroundImage: draft.homepageHeroBackground ? `linear-gradient(rgba(0,0,0,.55),rgba(0,0,0,.55)), url(${draft.homepageHeroBackground})` : undefined, backgroundPosition: draft.homepageHeroImagePosition, backgroundSize: draft.homepageHeroImageDisplay }}>
              {draft.homepageLogoMode === "behind" && draft.homepageLogo && <img className="branding-preview-backdrop" src={draft.homepageLogo} alt="" style={{ width: draft.homepageLogoWidth, height: draft.homepageLogoHeight, opacity: draft.homepageLogoOpacity }} />}
              {draft.homepageLogoMode !== "behind" && draft.homepageLogoMode !== "nav" && draft.homepageLogo && <img className="branding-preview-logo" src={draft.homepageLogo} alt="Gad Shingiro Portfolio" style={{ width: draft.homepageLogoWidth, height: draft.homepageLogoHeight, opacity: draft.homepageLogoOpacity }} />}
              <div style={{ textAlign: draft.homepageHeroTextAlign }}>
                <h3>{draft.homepageHeroText || "Gad Shingiro Portfolio"}</h3>
                <p>Homepage branding preview</p>
              </div>
            </div>
            <div className="button-row">
              <button type="button" className="btn" onClick={previewPortfolio}><Icon name="eye" size={16} /> Preview on public homepage</button>
              <button type="button" className="btn btn-neon" onClick={() => void saveTheme("Portfolio branding and homepage appearance saved.")} disabled={busy}>Save changes</button>
            </div>
          </section>
        </div>
      )}

      {tab === "marquee" && (
        <div className="settings-grid">
          <section className="panel">
            <div className="panel-head">
              <h2>Marquee bar</h2>
              <span className={cx("pill", draft.marqueeEnabled && marqueeHasContent ? "ok" : "warn")}>
                {draft.marqueeEnabled ? (marqueeHasContent ? "Active" : "Needs content") : "Hidden"}
              </span>
            </div>
            <p className="muted small">Only the message and image you enter here are shown on the site. Leave both empty to hide the bar.</p>
            <Toggle
              label="Show the marquee on public pages"
              checked={draft.marqueeEnabled}
              onChange={(checked) => update({ marqueeEnabled: checked })}
              hint="Turn this off to remove the bar from the whole site."
            />
            <label className="field">
              <span>Marquee message</span>
              <textarea
                rows={4}
                maxLength={240}
                value={draft.marqueeText}
                onChange={(event) => update({ marqueeText: event.target.value })}
                placeholder="Type the message visitors will see."
              />
              <small className="field-hint">{draft.marqueeText.length}/240 characters. Leave the message empty to show only the image.</small>
            </label>
            <div className="settings-inline">
              <label className="field">
                <span>Direction</span>
                <select
                  value={draft.marqueeDirection}
                  onChange={(event) => update({ marqueeDirection: event.target.value === "right" ? "right" : "left" })}
                >
                  <option value="left">Right to left</option>
                  <option value="right">Left to right</option>
                </select>
              </label>
              <label className="field">
                <span>Speed · {draft.marqueeSpeed}</span>
                <input
                  type="range"
                  min={6}
                  max={120}
                  step={1}
                  value={draft.marqueeSpeed}
                  onChange={(event) => update({ marqueeSpeed: Number(event.target.value) || 28 })}
                />
                <small className="field-hint">Low is slower, high is faster.</small>
              </label>
            </div>
            <div className="color-grid">
              <ColorField label="Bar background" value={draft.marqueeBg} onChange={(value) => update({ marqueeBg: value })} />
              <ColorField label="Text colour" value={draft.marqueeTextColor} onChange={(value) => update({ marqueeTextColor: value })} />
            </div>
            <label className="field">
              <span>Font family</span>
              <input
                type="text"
                list="marquee-font-options"
                maxLength={120}
                value={draft.marqueeFont}
                onChange={(event) => update({ marqueeFont: event.target.value })}
                placeholder="'Helvetica Neue', Arial, sans-serif"
              />
              <datalist id="marquee-font-options">
                <option value="'Helvetica Neue', Arial, sans-serif" />
                <option value="Arial, Helvetica, sans-serif" />
                <option value="'Segoe UI', Tahoma, sans-serif" />
                <option value="Verdana, Geneva, sans-serif" />
                <option value="Georgia, 'Times New Roman', serif" />
                <option value="'Times New Roman', Times, serif" />
                <option value="'Courier New', Courier, monospace" />
                <option value="Impact, Haettenschweiler, sans-serif" />
                <option value="'Trebuchet MS', 'Lucida Sans', sans-serif" />
                <option value="system-ui, sans-serif" />
                <option value="serif" />
                <option value="sans-serif" />
                <option value="cursive" />
                <option value="fantasy" />
                <option value="monospace" />
              </datalist>
              <small className="field-hint">Type any CSS font-family. Leave empty to use the site font.</small>
            </label>
            <Field
              label="Image URL (optional)"
              value={draft.marqueeImage}
              onChange={(value) => update({ marqueeImage: value })}
              placeholder="https://…"
              hint="A small logo or mark appears before the message."
            />
            <div className="button-row">
              <button type="button" className="btn small" onClick={() => marqueeInputRef.current?.click()} disabled={uploadingMarquee}>
                <Icon name="upload" size={14} /> {uploadingMarquee ? "Uploading…" : "Upload image"}
              </button>
              {marqueeImage && (
                <button type="button" className="btn small" onClick={() => update({ marqueeImage: "" })}>
                  Remove image
                </button>
              )}
              <input ref={marqueeInputRef} type="file" accept="image/*" onChange={uploadMarqueeImage} hidden />
            </div>
            <div className="button-row">
              <button type="button" className="btn btn-neon" onClick={() => void saveTheme("Marquee saved for every visitor.")} disabled={busy}>
                {busy ? "Saving…" : "Save marquee"}
              </button>
              <button type="button" className="btn" onClick={previewMarquee} disabled={!draft.marqueeEnabled || !marqueeHasContent}>
                <Icon name="eye" size={16} /> Preview on site
              </button>
            </div>
          </section>

          <section className="panel preview-panel">
            <div className="panel-head"><h2>Preview</h2><span className="muted small">Before saving</span></div>
            <p className="muted small">This preview uses the settings above. The public site changes only after you save.</p>
            {draft.marqueeEnabled && marqueeHasContent ? (
              <div
                className={cx("marquee", draft.marqueeDirection === "right" && "reverse", "marquee-settings-preview")}
                style={{
                  background: draft.marqueeBg,
                  color: draft.marqueeTextColor,
                  fontFamily: draft.marqueeFont || undefined,
                  ["--mq-speed" as string]: marqueeDuration,
                }}
              >
                <div className="marquee-track">
                  <span className="marquee-item">
                    {marqueeImage && <img src={marqueeImage} alt="" />}
                    {marqueeText && <span>{marqueeText}</span>}
                  </span>
                </div>
              </div>
            ) : (
              <div className="state-box">
                <p className="muted">{draft.marqueeEnabled ? "Add a message or image to see the marquee." : "The marquee is turned off."}</p>
              </div>
            )}
            <div className="marquee-preview">
              <span>{draft.marqueeDirection === "right" ? "Left to right" : "Right to left"}</span>
              <span className="muted">·</span>
              <span>Speed {draft.marqueeSpeed}</span>
              <span className="muted">·</span>
              <strong>{marqueeText || "No message"}</strong>
            </div>
          </section>
        </div>
      )}

      {tab === "site" && (
        <div className="settings-grid">
          <section className="panel">
            <div className="panel-head"><h2>Site identity</h2></div>
            <Field label="Site name" value={site.name || ""} onChange={(value) => setSite({ ...site, name: value })} />
            <Field label="Owner name" value={site.ownerName || ""} onChange={(value) => setSite({ ...site, ownerName: value })} />
            <Field label="Tagline" value={site.tagline || ""} onChange={(value) => setSite({ ...site, tagline: value })} />
            <button type="button" className="btn btn-neon" onClick={() => void saveSite()} disabled={busy}>{busy ? "Saving…" : "Save site & portfolio"}</button>
          </section>

          <section className="panel" style={portfolioPreviewStyle}>
            <div className="panel-head">
              <h2>Portfolio buttons</h2>
              <span className="pill ok">Live preview</span>
            </div>
            <p className="muted small">These colours, corners and style apply to public portfolio buttons, including the email, phone, WhatsApp and Instagram contact buttons.</p>
            <div className="color-grid">
              <ColorField label="Button background" value={draft.buttonBg} onChange={(value) => update({ buttonBg: value })} />
              <ColorField label="Button text" value={draft.buttonText} onChange={(value) => update({ buttonText: value })} />
              <ColorField label="Button border / glow" value={draft.portfolioButtonBorder} onChange={(value) => update({ portfolioButtonBorder: value })} />
            </div>
            <div className="settings-inline">
              <label className="field">
                <span>Button style</span>
                <select
                  value={draft.buttonStyle}
                  onChange={(event) => {
                    const value = event.target.value;
                    update({ buttonStyle: value === "outline" || value === "soft" ? value : "solid" });
                  }}
                >
                  <option value="solid">Solid</option>
                  <option value="outline">Outline</option>
                  <option value="soft">Soft tint</option>
                </select>
              </label>
              <label className="field">
                <span>Corner radius · {draft.buttonRadius}px</span>
                <input
                  type="range"
                  min={0}
                  max={40}
                  step={1}
                  value={draft.buttonRadius}
                  onChange={(event) => update({ buttonRadius: Number(event.target.value) || 0 })}
                />
                <small className="field-hint">0 is square, 40 is fully rounded.</small>
              </label>
            </div>
            <div className="portfolio-button-preview" data-pf-button-style={draft.buttonStyle}>
              <button type="button" className="btn btn-neon">Get in touch</button>
              <button type="button" className="btn">View section</button>
            </div>
          </section>

          <section className="panel" style={portfolioPreviewStyle} data-pf-button-style={draft.buttonStyle}>
            <div className="panel-head">
              <h2>Portfolio fonts</h2>
              <span className="pill ok">Google Docs style</span>
            </div>
            <p className="muted small">Pick a font for buttons, headings and all other portfolio text. Google Fonts load only when selected.</p>
            <datalist id="portfolio-font-list">
              {PORTFOLIO_FONT_OPTIONS.map((option) => (
                <option key={option.label} value={option.stack}>{option.label}</option>
              ))}
            </datalist>
            <FontChoice
              label="Button font"
              value={draft.portfolioButtonFont}
              onChange={(value) => update({ portfolioButtonFont: value })}
            />
            <FontChoice
              label="Heading font"
              value={draft.portfolioHeadingFont}
              onChange={(value) => update({ portfolioHeadingFont: value })}
            />
            <FontChoice
              label="Content font"
              value={draft.portfolioBodyFont}
              onChange={(value) => update({ portfolioBodyFont: value })}
            />
            <div className="portfolio-font-preview">
              <h3>Shingiro Gad — filmmaker</h3>
              <p>Stories, documentary videos and The Visual Experience with light, motion and feeling.</p>
              <button type="button" className="btn btn-neon">Get in touch</button>
            </div>
          </section>

          <section className="panel">
            <div className="panel-head">
              <h2>Portfolio animations</h2>
              <span className={cx("pill", draft.portfolioAnimations ? "ok" : "warn")}>
                {draft.portfolioAnimations ? "Active" : "Off"}
              </span>
            </div>
            <p className="muted small">Sections fade, slide or zoom into view as visitors scroll. Choose which sections should move and how.</p>
            <Toggle
              label="Animate portfolio sections"
              checked={draft.portfolioAnimations}
              onChange={(checked) => update({ portfolioAnimations: checked })}
              hint="Turn off for a completely still portfolio."
            />
            <div className="settings-inline">
              <label className="field">
                <span>Reveal style</span>
                <select
                  value={draft.portfolioAnimationStyle}
                  onChange={(event) => {
                    const value = event.target.value;
                    update({ portfolioAnimationStyle: value === "slide" || value === "zoom" ? value : "fade" });
                  }}
                >
                  <option value="fade">Fade</option>
                  <option value="slide">Slide</option>
                  <option value="zoom">Zoom</option>
                </select>
              </label>
              <label className="field">
                <span>Speed</span>
                <select
                  value={draft.portfolioAnimationSpeed}
                  onChange={(event) => {
                    const value = event.target.value;
                    update({ portfolioAnimationSpeed: value === "slow" || value === "fast" ? value : "normal" });
                  }}
                >
                  <option value="slow">Slow</option>
                  <option value="normal">Normal</option>
                  <option value="fast">Fast</option>
                </select>
              </label>
            </div>
            <div className="settings-inline">
              <label className="field">
                <span>Direction</span>
                <select
                  value={draft.portfolioAnimationDirection}
                  onChange={(event) => {
                    const value = event.target.value;
                    update({
                      portfolioAnimationDirection:
                        value === "down" || value === "left" || value === "right" ? value : "up",
                    });
                  }}
                >
                  <option value="up">Up</option>
                  <option value="down">Down</option>
                  <option value="left">From left</option>
                  <option value="right">From right</option>
                </select>
              </label>
              <label className="field">
                <span>Trigger</span>
                <select
                  value={draft.portfolioAnimationTrigger}
                  onChange={(event) => update({ portfolioAnimationTrigger: event.target.value === "load" ? "load" : "scroll" })}
                >
                  <option value="scroll">On scroll</option>
                  <option value="load">On page load</option>
                </select>
              </label>
            </div>
            <Toggle
              label="Animate The Visual Experience photos"
              checked={draft.portfolioAnimImages}
              onChange={(checked) => update({ portfolioAnimImages: checked })}
              hint="Adds a soft reveal to gallery and project images."
            />
            <Toggle
              label="Animate videos"
              checked={draft.portfolioAnimVideos}
              onChange={(checked) => update({ portfolioAnimVideos: checked })}
              hint="Adds a soft reveal to portfolio video thumbnails."
            />
            <div className="section-choice-grid">
              {PORTFOLIO_ANIM_SECTIONS.map(([kind, label]) => (
                <Toggle
                  key={kind}
                  label={label}
                  checked={draft.portfolioAnimatedSections.includes(kind)}
                  onChange={(checked) => toggleAnimatedSection(kind, checked)}
                />
              ))}
            </div>
            <p className="muted small">No section selected means all sections animate.</p>
            <div className="button-row">
              <button type="button" className="btn" onClick={previewPortfolio}><Icon name="eye" size={16} /> Preview animations</button>
            </div>
          </section>

          <section className="panel">
            <div className="panel-head"><h2>Professional portfolio</h2></div>
            <Link href="/studio/portfolio" className="btn btn-neon"><Icon name="portfolio" size={16} /> Open portfolio editor</Link>
            <Link href="/portfolio" className="btn"><Icon name="eye" size={16} /> Preview portfolio</Link>
          </section>

          <section className="panel">
            <div className="panel-head"><h2>Media storage</h2></div>
            <p><span className={cx("pill", config.storage === "blob" ? "ok" : "warn")}>{config.storage === "blob" ? "Vercel Blob" : "Local disk storage"}</span></p>
          </section>
        </div>
      )}

      {tab === "account" && (
        <div className="settings-grid">
          <section className="panel">
            <div className="panel-head"><h2>Your account</h2></div>
            <Field label="Display name" value={profileName} onChange={setProfileName} placeholder="Ishimwe Fabrice" />
            {user?.role === "OWNER" ? (
              <>
                <Field label="Email address" type="email" value={profileEmail} onChange={setProfileEmail} placeholder="you@example.com" />
                <p className="muted small">Changing your email or password requires your current password.</p>
                <Field label="Current password" type="password" value={currentPassword} onChange={setCurrentPassword} placeholder="Required for email/password changes" />
                <Field label="New password" type="password" value={newPassword} onChange={setNewPassword} placeholder="At least 10 characters" hint="Leave blank to keep your current password." />
                <Field label="Confirm new password" type="password" value={confirmPassword} onChange={setConfirmPassword} placeholder="Repeat new password" />
                <button type="button" className="btn btn-neon" onClick={() => void saveProfile()} disabled={busy}>{busy ? "Saving…" : "Save account"}</button>
              </>
            ) : (
              <>
                <p className="muted small">Email: {user?.email}</p>
                <button type="button" className="btn btn-neon" onClick={() => void saveProfile()} disabled={busy}>{busy ? "Saving…" : "Save profile"}</button>
              </>
            )}
          </section>

          <section className="panel">
            <div className="panel-head"><h2>System status</h2></div>
            <ul className="status-list">
              <li><span>PostgreSQL (pooled)</span><span className={cx("pill", "ok")}>Configured</span></li>
              <li><span>PostgreSQL (direct)</span><span className={cx("pill", "ok")}>Used for migrations</span></li>
              <li><span>Session secret</span><span className={cx("pill", "ok")}>Server-side only</span></li>
              <li><span>Object storage</span><span className={cx("pill", config.storage === "blob" ? "ok" : "warn")}>{config.storage === "blob" ? "Vercel Blob" : "Local (dev)"}</span></li>
            </ul>
          </section>

          <section className="panel">
            <div className="panel-head"><h2>Reset appearance</h2></div>
            <div className="button-row">
              <button type="button" className="btn" onClick={() => { setDraft(FALLBACK_THEME); applyPreview(FALLBACK_THEME); }}>Load defaults</button>
            </div>
          </section>
        </div>
      )}

      <div className="settings-footer">
        {(tab === "appearance" || tab === "marquee" || tab === "site") && (
          <button type="button" className="btn" onClick={reloadSaved}>Revert preview</button>
        )}
        <button type="button" className="btn btn-neon" onClick={() => void saveCurrent()} disabled={busy}>{saveLabel}</button>
      </div>
    </div>
  );
}


export function AdminPage() {
  return (
    <OwnerGate>
      <div className="page studio-page">
        <PageHead eyebrow="Admin" title="Administration" subtitle="Use Creator Studio for site management." />
        <div className="panel"><p className="muted">Administrative controls are available in Creator Studio.</p><div className="button-row" style={{marginTop:"1rem"}}><Link href="/studio" className="btn btn-neon">Open Creator Studio</Link></div></div>
      </div>
    </OwnerGate>
  );
}
