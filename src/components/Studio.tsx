"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type * as LiveKit from "livekit-client";
import {
  api,
  cx,
  fmtCount,
  fmtDate,
  fmtDateTime,
  type DownloadItem,
  type MediaType,
  type OwnerProduction,
  type PublishStatus,
  type RequestStatus,
  type ThemeConfig,
  type UserPublic,
  uploadFile,
  isAbortError,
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
}: {
  label: string;
  accept: string;
  kind: UploadKind;
  onUploaded: (result: { url: string; key: string }) => void;
  onBusy?: (busy: boolean) => void;
  small?: boolean;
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
      const result = await uploadFile(file, kind, config.storage, setStats, { signal: controller.signal });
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
  AUDIO: "Audio",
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
    if (user) router.replace(user.role === "OWNER" ? "/studio" : "/");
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
      router.replace(result.user.role === "OWNER" ? "/studio" : "/");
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
      toast("Account created. Welcome to GAD'S PORTFOLIO.", "success");
      router.replace("/");
    });
  };

  return (
    <div className="page auth-page">
      <div className="auth-card">
        <div className="auth-brand">
          <span className="brand-mark large">G</span>
          <div>
            <span className="eyebrow">GAD'S PORTFOLIO</span>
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
        subtitle="Everything published, requested and discussed on GAD'S PORTFOLIO."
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
  downloadAllowed: false,
  featured: false,
  inMusicLibrary: false,
  isDefaultTrack: false,
  parts: [],
  chapters: [],
};

const MEDIA_HINT: Record<MediaType, { label: string; accept: string; kind: UploadKind }> = {
  VIDEO: { label: "Video file (MP4 recommended)", accept: "video/*", kind: "video" },
  HIGHLIGHT: { label: "Vertical highlight clip", accept: "video/*", kind: "video" },
  DOCUMENTARY: { label: "Documentary film file", accept: "video/*", kind: "video" },
  AUDIO: { label: "Audio file (MP3 recommended)", accept: "audio/*", kind: "audio" },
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
  const previewRef = useRef("");
  const controllerRef = useRef<AbortController | null>(null);
  const uploadSeq = useRef(0);

  const update = (patch: Partial<UploadForm>) => setForm((current) => ({ ...current, ...patch }));
  const isAudio = form.type === "AUDIO";
  const media = MEDIA_HINT[form.type];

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
        const result = await uploadFile(poster, "image", config.storage, undefined, { signal });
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
    update({ mediaUrl: "", mediaKey: "", thumbnailUrl: "", duration: "" });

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
      const pending = uploadFile(file, media.kind, config.storage, setStats, {
        signal: controller.signal,
        onResume: (done, total) => {
          if (done > 0) setUploadMessage(`Resumed ${done} of ${total} parts.`);
        },
      });
      const duration = await probeDuration(file);
      const result = await pending;
      if (seq !== uploadSeq.current) return;
      update({ mediaUrl: result.url, mediaKey: result.key, duration: duration ? String(duration) : form.duration });
      setUploadMessage(`Uploaded ${fmtBytes(file.size)}.`);
      toast("Media uploaded.", "success");
    } catch (caught) {
      if (isAbortError(caught)) {
        setUploadMessage("Upload cancelled.");
      } else {
        setError(caught instanceof Error ? caught.message : "Upload failed.");
        setFileName("");
      }
    } finally {
      if (seq === uploadSeq.current) {
        setUploading(false);
        controllerRef.current = null;
      }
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
    if (!form.mediaUrl) return setError(isAudio ? "Upload the audio file first." : form.type === "IMAGE" ? "Upload the photograph first." : "Upload the media file first.");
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
              {(["VIDEO", "HIGHLIGHT", "DOCUMENTARY", "AUDIO", "IMAGE"] as MediaType[]).map((type) => (
                <button
                  key={type}
                  type="button"
                  className={cx("type-chip", form.type === type && "active")}
                  disabled={uploading}
                  onClick={() => update({
                    type,
                    mediaUrl: "",
                    mediaKey: "",
                    docLength: type === "HIGHLIGHT" ? "SHORT" : "LONG",
                    collection: type === "IMAGE" ? (form.collection || "Fashion") : form.collection,
                  })}
                >
                  <Icon name={type === "VIDEO" ? "video" : type === "HIGHLIGHT" ? "highlights" : type === "DOCUMENTARY" ? "documentary" : type === "AUDIO" ? "audio" : "image"} size={16} />
                  {TYPE_LABEL[type]}
                </button>
              ))}
            </div>

            <label className={cx("dropzone", form.mediaUrl && "has-file", uploading && "uploading")}>
              <input type="file" accept={media.accept} onChange={chooseMedia} disabled={uploading} hidden />
              <Icon name={uploading ? "upload" : form.mediaUrl ? "check" : "upload"} size={28} />
              <strong>
                {uploading
                  ? `${percentile(stats)}% · ${stats ? fmtBytes(stats.bytesPerSecond) + "/s" : "starting"}`
                  : form.mediaUrl ? "Media ready" : `Choose ${media.label}`}
              </strong>
              <span>{form.mediaUrl ? fileName || form.mediaUrl : fileName}</span>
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
            {!uploading && uploadMessage && <p className="muted small upload-note">{uploadMessage}</p>}
            {thumbBusy && <p className="muted small upload-note">Preparing display thumbnail…</p>}

            {form.type !== "IMAGE" && (
              <div className="form-grid two">
                <div className="field">
                  <span>Thumbnail</span>
                  <div className="button-row">
                    <UploadButton label={form.thumbnailUrl ? "Replace thumbnail" : "Upload thumbnail"} accept="image/*" kind="image" small onUploaded={(result) => update({ thumbnailUrl: result.url })} />
                    {form.thumbnailUrl && <button type="button" className="btn small danger" onClick={() => update({ thumbnailUrl: "" })}>Remove</button>}
                  </div>
                  {form.thumbnailUrl && <img className="editor-preview-image" src={form.thumbnailUrl} alt="" />}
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
                <div className="button-row">
                  <UploadButton
                    label={part.mediaUrl ? "Replace part video" : "Upload part video"}
                    accept="video/*"
                    kind="video"
                    small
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
    setBusy(true);
    try {
      const result = await api<{ production: AdminProduction }>("/api/productions", {
        method: "PATCH",
        body: JSON.stringify({
          ...next,
          duration: next.duration ? Number(next.duration) : null,
          scheduledAt: next.scheduledAt ? fromLocalInput(next.scheduledAt) : null,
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
                  <div className="panel-head"><h2>Media</h2></div>
                  <div className="form-grid two">
                    <div className="field">
                      <span>Main file</span>
                      <div className="button-row">
                        <UploadButton
                          label="Replace main file"
                          accept={draft.type === "IMAGE" ? "image/*" : draft.type === "AUDIO" ? "audio/*" : "video/*"}
                          kind={draft.type === "IMAGE" ? "image" : draft.type === "AUDIO" ? "audio" : "video"}
                          small
                          onUploaded={async (result) => {
                            patch({ mediaUrl: result.url });
                            toast("New file uploaded. Save changes to apply it.", "success");
                          }}
                        />
                        {draft.mediaUrl && <a className="link-btn" href={draft.mediaUrl} target="_blank" rel="noreferrer">Open current file</a>}
                      </div>
                    </div>
                    <div className="field">
                      <span>Thumbnail</span>
                      <div className="button-row">
                        <UploadButton label="Upload thumbnail" accept="image/*" kind="image" small onUploaded={(result) => patch({ thumbnailUrl: result.url })} />
                        {draft.thumbnailUrl && <button type="button" className="btn small danger" onClick={() => patch({ thumbnailUrl: "" })}>Remove</button>}
                      </div>
                      {draft.thumbnailUrl && <img className="editor-preview-image" src={draft.thumbnailUrl} alt="" />}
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
                      <div className="button-row">
                        <UploadButton label="Replace part video" accept="video/*" kind="video" small onUploaded={(result) => setPart(index, { mediaUrl: result.url })} />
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

export function SettingsPage() {
  return <OwnerGate><SettingsInner /></OwnerGate>;
}

function SettingsInner() {
  const { user, theme, setTheme, applyPreview, refresh, config, toast } = useApp();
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
  const [tab, setTab] = useState<"appearance" | "marquee" | "site" | "account">("appearance");
  const marqueeInputRef = useRef<HTMLInputElement>(null);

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
      const result = await uploadFile(file, "image", config.storage);
      update({ marqueeImage: result.url });
      toast("Image uploaded. Save the marquee to publish it.", "success");
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not upload the marquee image.", "error");
    } finally {
      setUploadingMarquee(false);
    }
  };

  const previewMarquee = () => {
    applyPreview(draft);
    router.push("/images");
  };

  const saveSite = async () => {
    setBusy(true);
    try {
      await api("/api/site", { method: "PATCH", body: JSON.stringify({ site }) });
      await refresh();
      toast("Site details saved.", "success");
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not save site details.", "error");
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
  const saveLabel = busy ? "Saving…" : tab === "marquee" ? "Save marquee" : tab === "site" ? "Save site details" : tab === "account" ? "Save account" : "Save appearance";
  const saveCurrent = () => {
    if (tab === "marquee") return saveTheme("Marquee saved for every visitor.");
    if (tab === "site") return saveSite();
    if (tab === "account") return saveProfile();
    return saveTheme();
  };

  return (
    <div className="page studio-page">
      <PageHead eyebrow="Owner settings" title="Settings" subtitle="Shape the appearance, marquee, site identity and your account.">
        {(tab === "appearance" || tab === "marquee") && (
          <button type="button" className="btn" onClick={reloadSaved}><Icon name="eye" size={16} /> Revert preview</button>
        )}
        <button type="button" className="btn btn-neon" onClick={() => void saveCurrent()} disabled={busy}>{saveLabel}</button>
      </PageHead>

      <div className="settings-tabs">
        {([["appearance", "Appearance"], ["marquee", "Marquee"], ["site", "Site & portfolio"], ["account", "Account & system"]] as const).map(([value, label]) => (
          <button key={value} type="button" className={cx(tab === value && "active")} onClick={() => setTab(value)}>{label}</button>
        ))}
      </div>

      {tab === "appearance" && (
        <div className="settings-grid">
          <section className="panel">
            <div className="panel-head"><h2>Colours</h2></div>
            <div className="color-grid">
              <ColorField label="Text colour" value={draft.textColor || "#ffffff"} onChange={(value) => update({ textColor: value })} />
              <ColorField label="Scroll bar colour" value={draft.scrollbarColor || "#1FDCC4"} onChange={(value) => update({ scrollbarColor: value })} />
              <ColorField label="Mouse trail colour" value={draft.trailColor} onChange={(value) => update({ trailColor: value })} />
            </div>
          </section>

          <section className="panel preview-panel">
            <div className="panel-head"><h2>Live preview</h2></div>
            <div className="preview-card">
              <span className="eyebrow"><span className="live-dot on" /> GAD'S PORTFOLIO</span>
              <h3>Stories worth keeping.</h3>
              <div className="button-row">
                <button type="button" className="btn btn-neon">Primary action</button>
                <button type="button" className="btn">Secondary</button>
              </div>
              <div className="preview-chips"><span>Documentaries</span><span>Photography</span><span>Audio</span></div>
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
            <button type="button" className="btn btn-neon" onClick={saveSite} disabled={busy}>{busy ? "Saving…" : "Save site details"}</button>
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
        {(tab === "appearance" || tab === "marquee") && (
          <button type="button" className="btn" onClick={reloadSaved}>Revert preview</button>
        )}
        <button type="button" className="btn btn-neon" onClick={() => void saveCurrent()} disabled={busy}>{saveLabel}</button>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Live studio                                                                */
/* -------------------------------------------------------------------------- */

type LiveStreamRow = {
  id: string;
  title: string;
  description: string;
  status: "OFFLINE" | "LIVE" | "ENDED";
  playbackUrl: string | null;
  embedUrl: string | null;
  roomName?: string;
  startedAt: string | null;
  endedAt: string | null;
  createdAt: string;
};

type LiveCommentRow = { id: string; name: string; body: string; hidden: boolean; createdAt: string };
type LiveParticipant = { identity: string; name: string; state?: string; joinedAt: number; isPublisher: boolean; tracks: number };
type LiveTokenResponse = { token: string; serverUrl: string; roomName: string; identity: string; name: string; role: "host" | "viewer"; expiresIn: number };

function liveErrorText(caught: unknown): string {
  const message = caught instanceof Error ? caught.message : String(caught || "");
  if (/permission|notallowed|not allowed|denied/i.test(message)) {
    return "Camera or microphone permission was blocked. Allow access in your browser and try again.";
  }
  if (/websocket|network|failed to fetch|connection|timeout|unreachable/i.test(message)) {
    return "Could not reach the live video service. Check your internet connection and try again.";
  }
  return message || "The live broadcast could not start.";
}

export function LiveStudioPage() {
  return <OwnerGate><LiveStudioInner /></OwnerGate>;
}

function LiveStudioInner() {
  const { toast, config } = useApp();
  const [streams, setStreams] = useState<LiveStreamRow[]>([]);
  const [comments, setComments] = useState<LiveCommentRow[]>([]);
  const [participantRows, setParticipantRows] = useState<LiveParticipant[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ title: "", description: "" });
  const [connecting, setConnecting] = useState(false);
  const [connected, setConnected] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const [connectError, setConnectError] = useState("");
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [cameraId, setCameraId] = useState("");
  const [hostIdentity, setHostIdentity] = useState("");
  const roomRef = useRef<LiveKit.Room | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await api<{ streams: LiveStreamRow[]; active: LiveStreamRow | null }>("/api/live");
      setStreams(data.streams);
      setSelectedId((previous) => previous && data.streams.some((stream) => stream.id === previous) ? previous : data.active?.id || data.streams[0]?.id || null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load live broadcasts.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const selected = useMemo(() => streams.find((stream) => stream.id === selectedId) || null, [streams, selectedId]);

  useEffect(() => {
    if (selected) setForm({ title: selected.title, description: selected.description || "" });
  }, [selected?.id]);

  const attachLocalVideo = useCallback((room: LiveKit.Room) => {
    const publications = Array.from(room.localParticipant.videoTrackPublications.values());
    const publication = publications.find((item) => item.source === "camera") || publications[0];
    if (publication?.track && videoRef.current) {
      publication.track.attach(videoRef.current);
      videoRef.current.play().catch(() => undefined);
    }
  }, []);

  const disconnect = useCallback(() => {
    const room = roomRef.current;
    roomRef.current = null;
    if (room) {
      room.localParticipant.setCameraEnabled(false).catch(() => undefined);
      room.localParticipant.setMicrophoneEnabled(false).catch(() => undefined);
      room.disconnect();
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    setConnected(false);
    setCameraOn(false);
    setMicOn(false);
    setHostIdentity("");
    setParticipantRows([]);
  }, []);

  useEffect(() => () => disconnect(), [disconnect]);

  const loadComments = useCallback(async (streamId: string | null) => {
    if (!streamId) return setComments([]);
    try {
      const data = await api<{ items: LiveCommentRow[] }>(`/api/live/comments?streamId=${encodeURIComponent(streamId)}`);
      setComments(data.items);
    } catch {
      setComments([]);
    }
  }, []);

  useEffect(() => {
    void loadComments(selectedId);
  }, [selectedId, loadComments]);

  const loadParticipants = useCallback(async (streamId: string) => {
    if (!config.streamingConfigured) {
      setParticipantRows([]);
      return;
    }
    try {
      const data = await api<{ items: LiveParticipant[] }>(`/api/live/participants?streamId=${encodeURIComponent(streamId)}`);
      setParticipantRows(data.items);
    } catch {
      // An empty room or a temporary LiveKit hiccup must not break the studio.
    }
  }, [config.streamingConfigured]);

  useEffect(() => {
    if (!selectedId || !config.streamingConfigured) {
      setParticipantRows([]);
      return;
    }
    void loadParticipants(selectedId);
    const timer = window.setInterval(() => void loadParticipants(selectedId), 8000);
    return () => window.clearInterval(timer);
  }, [selectedId, loadParticipants, config.streamingConfigured]);

  const createStream = async (): Promise<LiveStreamRow | null> => {
    if (form.title.trim().length < 2) {
      toast("Give the broadcast a title.", "error");
      return null;
    }
    setBusy(true);
    try {
      const data = await api<{ stream: LiveStreamRow }>("/api/live", {
        method: "POST",
        body: JSON.stringify({ action: "create", ...form }),
      });
      setStreams((current) => [data.stream, ...current]);
      setSelectedId(data.stream.id);
      toast("Broadcast created offline. Go live when your camera is ready.", "success");
      return data.stream;
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not create the broadcast.", "error");
      return null;
    } finally {
      setBusy(false);
    }
  };

  const goLive = async () => {
    if (connecting || connected) return;
    setConnecting(true);
    setConnectError("");
    try {
      let stream = selected;
      if (!stream) stream = await createStream();
      if (!stream) return;
      const activeStream = stream;
      const token = await api<LiveTokenResponse>("/api/live/token", {
        method: "POST",
        body: JSON.stringify({ streamId: stream.id }),
      });
      const { Room, RoomEvent } = await import("livekit-client");
      const room = new Room({ adaptiveStream: true, dynacast: true });
      roomRef.current = room;
      room.on(RoomEvent.Disconnected, () => {
        if (roomRef.current === room) {
          roomRef.current = null;
          setConnected(false);
          setCameraOn(false);
          setMicOn(false);
        }
      });
      room.on(RoomEvent.ParticipantConnected, () => void loadParticipants(activeStream.id));
      room.on(RoomEvent.ParticipantDisconnected, () => void loadParticipants(activeStream.id));
      room.on(RoomEvent.LocalTrackPublished, () => attachLocalVideo(room));
      await room.connect(token.serverUrl, token.token, { autoSubscribe: true });
      setHostIdentity(token.identity);
      const warnings: string[] = [];
      let camera = true;
      let mic = true;
      try {
        await room.localParticipant.setCameraEnabled(true);
        attachLocalVideo(room);
      } catch {
        camera = false;
        warnings.push("camera");
      }
      try {
        await room.localParticipant.setMicrophoneEnabled(true);
      } catch {
        mic = false;
        warnings.push("microphone");
      }
      if (!camera && !mic) {
        throw new Error("Camera and microphone access was blocked. Allow both in your browser and try again.");
      }
      setConnected(true);
      setCameraOn(camera);
      setMicOn(mic);
      if (warnings.length) setConnectError(`Publishing without ${warnings.join(" and ")}. Check browser permissions.`);
      const media = await navigator.mediaDevices.enumerateDevices().catch(() => []);
      setDevices(media.filter((device) => device.kind === "videoinput"));
      const updated = await api<{ stream: LiveStreamRow }>("/api/live", {
        method: "POST",
        body: JSON.stringify({ action: "start", id: stream.id, ...form }),
      });
      setStreams((current) => current.map((item) => item.id === updated.stream.id ? updated.stream : item));
      toast("You are live. Viewers can join from the Live page.", "success");
      void loadParticipants(stream.id);
    } catch (caught) {
      disconnect();
      const message = liveErrorText(caught);
      setConnectError(message);
      toast(message, "error");
    } finally {
      setConnecting(false);
    }
  };

  const endBroadcast = async () => {
    const stream = selected;
    if (stream) {
      setBusy(true);
      try {
        const data = await api<{ stream: LiveStreamRow }>("/api/live", {
          method: "POST",
          body: JSON.stringify({ action: "end", id: stream.id }),
        });
        setStreams((current) => current.map((item) => item.id === data.stream.id ? data.stream : item));
        toast("Broadcast ended. Viewers were disconnected.", "success");
      } catch (caught) {
        toast(caught instanceof Error ? caught.message : "Could not end the broadcast.", "error");
      } finally {
        setBusy(false);
      }
    }
    disconnect();
  };

  const saveDetails = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      const data = await api<{ stream: LiveStreamRow }>("/api/live", {
        method: "POST",
        body: JSON.stringify({ action: "update", id: selected.id, ...form }),
      });
      setStreams((current) => current.map((stream) => stream.id === data.stream.id ? data.stream : stream));
      toast("Broadcast details saved.", "success");
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not update the broadcast.", "error");
    } finally {
      setBusy(false);
    }
  };

  const toggleCamera = async () => {
    const room = roomRef.current;
    if (!room) return;
    const next = !cameraOn;
    try {
      await room.localParticipant.setCameraEnabled(next);
      setCameraOn(next);
      if (next) attachLocalVideo(room);
      else if (videoRef.current) videoRef.current.srcObject = null;
    } catch (caught) {
      toast(liveErrorText(caught), "error");
    }
  };

  const toggleMic = async () => {
    const room = roomRef.current;
    if (!room) return;
    const next = !micOn;
    try {
      await room.localParticipant.setMicrophoneEnabled(next);
      setMicOn(next);
    } catch (caught) {
      toast(liveErrorText(caught), "error");
    }
  };

  const switchCamera = async (deviceId: string) => {
    setCameraId(deviceId);
    const room = roomRef.current;
    if (!room) return;
    try {
      await room.switchActiveDevice("videoinput", deviceId);
      attachLocalVideo(room);
    } catch (caught) {
      toast(liveErrorText(caught), "error");
    }
  };

  const moderateParticipant = async (participant: LiveParticipant, action: "mute" | "unmute" | "remove") => {
    if (!selected || !window.confirm(action === "remove" ? `Remove ${participant.name} from the broadcast?` : `${action === "mute" ? "Mute" : "Unmute"} ${participant.name}?`)) return;
    try {
      await api("/api/live/participants", { method: "POST", body: JSON.stringify({ streamId: selected.id, identity: participant.identity, action }) });
      await loadParticipants(selected.id);
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not update the participant.", "error");
    }
  };

  const hideComment = async (comment: LiveCommentRow) => {
    try {
      await api("/api/live/comments/hide", { method: "POST", body: JSON.stringify({ id: comment.id, hidden: !comment.hidden }) });
      setComments((current) => current.map((item) => item.id === comment.id ? { ...item, hidden: !item.hidden } : item));
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not moderate the message.", "error");
    }
  };

  const remoteParticipants = participantRows.filter((participant) => participant.identity !== hostIdentity);

  return (
    <div className="page studio-page">
      <PageHead
        eyebrow="Live"
        title="Live studio"
        subtitle="Connect your camera and microphone, go live, and manage viewers in real time."
      >
        <Link href="/live" className="btn"><Icon name="live" size={16} /> Public live page</Link>
        <button type="button" className="btn" onClick={load} disabled={loading}><Icon name="eye" size={16} /> Refresh</button>
      </PageHead>

      {!config.streamingConfigured && (
        <div className="notice warn">
          <Icon name="live" size={20} />
          <div>
            <strong>Live video is not configured yet</strong>
            <p>
              Add {config.livekitMissing.length ? config.livekitMissing.join(", ") : "LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET"} in
              {" "}Vercel → Settings → Environment Variables, then redeploy. The camera preview works, but viewers cannot connect until those values exist.
            </p>
          </div>
        </div>
      )}

      <div className="live-layout">
        <div className="live-main">
          <section className="panel">
            <div className="panel-head"><h2>Broadcast</h2>{selected && <StatusBadge status={selected.status} />}</div>
            <Field label="Title" value={form.title} onChange={(value) => setForm({ ...form, title: value })} placeholder="Live from Kigali" />
            <Area label="Description" rows={3} value={form.description} onChange={(value) => setForm({ ...form, description: value })} />
            <div className="button-row wrap">
              <button type="button" className="btn" onClick={createStream} disabled={busy || connected}><Icon name="plus" size={15} /> Create new broadcast</button>
              {selected && (
                <>
                  <button type="button" className="btn" onClick={saveDetails} disabled={busy}>Save details</button>
                  {connected ? (
                    <button type="button" className="btn danger" onClick={endBroadcast} disabled={busy}>End broadcast</button>
                  ) : (
                    <button type="button" className="btn btn-neon" onClick={goLive} disabled={busy || connecting}>
                      <Icon name="live" size={16} /> {connecting ? "Connecting…" : selected.status === "LIVE" ? "Reconnect" : "Go live"}
                    </button>
                  )}
                </>
              )}
            </div>
            {selected?.status === "LIVE" && !connected && (
              <p className="form-hint">This broadcast is marked live. Press Reconnect to publish your camera and microphone again.</p>
            )}
            {streams.length > 0 && (
              <label className="field">
                <span>Select broadcast</span>
                <select value={selectedId || ""} onChange={(event) => setSelectedId(event.target.value)} disabled={connected}>
                  {streams.map((stream) => <option key={stream.id} value={stream.id}>{stream.title} — {stream.status}</option>)}
                </select>
              </label>
            )}
          </section>

          <section className="panel">
            <div className="panel-head"><h2>Event history</h2></div>
            {streams.length === 0 ? <p className="empty">No broadcasts created yet.</p> : (
              <ul className="mini-list">
                {streams.map((stream) => (
                  <li key={stream.id} className={cx(stream.id === selectedId && "active")}>
                    <span className={cx("live-dot", stream.status === "LIVE" && "on")} />
                    <div><strong>{stream.title}</strong><small>{fmtDateTime(stream.startedAt || stream.createdAt)}</small></div>
                    <StatusBadge status={stream.status} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <aside className="live-side">
          <section className="panel camera-panel">
            <div className="panel-head"><h2>Camera & microphone</h2><span className={cx("pill", connected ? "ok" : "warn")}>{connected ? "Publishing" : "Off"}</span></div>
            <div className="camera-frame">
              <video ref={videoRef} muted playsInline autoPlay />
              {!connected && <span className="camera-placeholder"><Icon name="live" size={26} /> Camera preview</span>}
            </div>
            {connectError && <p className="form-error">{connectError}</p>}
            {devices.length > 1 && (
              <label className="field">
                <span>Camera</span>
                <select value={cameraId} onChange={(event) => void switchCamera(event.target.value)} disabled={!connected}>
                  <option value="">Default camera</option>
                  {devices.map((device) => <option key={device.deviceId} value={device.deviceId}>{device.label || "Camera"}</option>)}
                </select>
              </label>
            )}
            <div className="button-row wrap">
              {connected ? (
                <>
                  <button type="button" className={cx("btn", !cameraOn && "danger")} onClick={toggleCamera}><Icon name="video" size={15} /> {cameraOn ? "Stop camera" : "Start camera"}</button>
                  <button type="button" className={cx("btn", !micOn && "danger")} onClick={toggleMic}><Icon name="audio" size={15} /> {micOn ? "Mute mic" : "Unmute mic"}</button>
                  <button type="button" className="btn danger" onClick={endBroadcast} disabled={busy}>End broadcast</button>
                </>
              ) : (
                <button type="button" className="btn btn-neon" onClick={goLive} disabled={connecting || busy}>
                  <Icon name="live" size={16} /> {connecting ? "Connecting…" : selected?.status === "LIVE" ? "Reconnect" : "Go live"}
                </button>
              )}
            </div>
          </section>

          <section className="panel">
            <div className="panel-head"><h2>Participants</h2><span className="muted small">{remoteParticipants.length}</span></div>
            {remoteParticipants.length === 0 ? <p className="empty">No one is connected right now.</p> : (
              <ul className="participant-list">
                {remoteParticipants.map((participant) => (
                  <li key={participant.identity}>
                    <span className="participant-avatar"><Icon name="user" size={15} /></span>
                    <div><strong>{participant.name}</strong><small>{participant.tracks > 0 ? `${participant.tracks} track${participant.tracks === 1 ? "" : "s"}` : "Watching"}</small></div>
                    <div className="participant-actions">
                      <button type="button" className="link-btn" onClick={() => moderateParticipant(participant, "mute")}>Mute</button>
                      <button type="button" className="link-btn" onClick={() => moderateParticipant(participant, "unmute")}>Unmute</button>
                      <button type="button" className="link-btn danger" onClick={() => moderateParticipant(participant, "remove")}>Remove</button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel">
            <div className="panel-head"><h2>Live chat</h2><span className="muted small">{selected?.status === "LIVE" ? "Live" : "Offline"}</span></div>
            {comments.length === 0 ? <p className="empty">No messages for this broadcast.</p> : (
              <ul className="chat-moderation">
                {comments.map((comment) => (
                  <li key={comment.id} className={cx(comment.hidden && "hidden")}>
                    <div><strong>{comment.name}</strong><p>{comment.body}</p></div>
                    <button type="button" className="link-btn" onClick={() => hideComment(comment)}>{comment.hidden ? "Show" : "Hide"}</button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Administration                                                             */
/* -------------------------------------------------------------------------- */

type ContactRow = { id: string; name: string; email: string; body: string; read: boolean; createdAt: string };
type UserRow = {
  id: string;
  name: string | null;
  role: string;
  createdAt: string;
  _count: { likes: number; comments: number; viewEvents: number };
};

export function AdminPage() {
  return <OwnerGate><AdminInner /></OwnerGate>;
}

function AdminInner() {
  const { toast } = useApp();
  const [tab, setTab] = useState<"overview" | "contacts" | "users">("overview");
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [contacts, setContacts] = useState<ContactRow[]>([]);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [overviewData, contactData, userData] = await Promise.all([
        api<AdminOverview>("/api/admin/overview"),
        api<{ items: ContactRow[] }>("/api/admin/contacts"),
        api<{ items: UserRow[] }>("/api/admin/users"),
      ]);
      setOverview(overviewData);
      setContacts(contactData.items);
      setUsers(userData.items);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load administration data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const markContact = async (row: ContactRow) => {
    try {
      await api("/api/admin/contacts", { method: "PATCH", body: JSON.stringify({ id: row.id, read: !row.read }) });
      setContacts((current) => current.map((item) => item.id === row.id ? { ...item, read: !item.read } : item));
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not update the message.", "error");
    }
  };

  return (
    <div className="page studio-page">
      <PageHead eyebrow="Owner only" title="Administration" subtitle="System health, contact messages and viewer accounts.">
        <button type="button" className="btn" onClick={load} disabled={loading}><Icon name="eye" size={16} /> Refresh</button>
      </PageHead>

      <div className="settings-tabs">
        {([["overview", "Overview"], ["contacts", "Contact messages"], ["users", "Viewers"]] as const).map(([value, label]) => (
          <button key={value} type="button" className={cx(tab === value && "active")} onClick={() => setTab(value)}>
            {label}
            {value === "contacts" && overview && overview.contactUnread > 0 && <span className="badge">{overview.contactUnread}</span>}
          </button>
        ))}
      </div>

      {loading && <Loading label="Loading administration…" />}
      {error && <ErrorState message={error} retry={load} />}

      {!loading && !error && overview && tab === "overview" && (
        <>
          <div className="stat-grid">
            <div className="stat-card"><span className="stat-icon"><Icon name="video" /></span><div><strong>{fmtCount(Object.values(overview.counts).reduce((sum, value) => sum + value, 0))}</strong><span>Productions</span></div><small>{overview.statuses.PUBLISHED || 0} published</small></div>
            <div className="stat-card"><span className="stat-icon"><Icon name="download" /></span><div><strong>{fmtCount(overview.pendingDownloads)}</strong><span>Pending downloads</span></div><small>{overview.statuses.ARCHIVED || 0} archived</small></div>
            <div className="stat-card"><span className="stat-icon"><Icon name="comment" /></span><div><strong>{fmtCount(overview.commentCount)}</strong><span>Comments</span></div><small>{overview.unreadNotifications} unread alerts</small></div>
            <div className="stat-card"><span className="stat-icon"><Icon name="user" /></span><div><strong>{fmtCount((overview.roles.OWNER || 0) + (overview.roles.VISITOR || 0))}</strong><span>Accounts</span></div><small>{overview.roles.VISITOR || 0} viewers</small></div>
          </div>

          <div className="studio-columns">
            <section className="panel">
              <div className="panel-head"><h2>System checks</h2></div>
              <ul className="status-list">
                <li><span>Pooled database</span><span className={cx("pill", overview.system.database ? "ok" : "warn")}>{overview.system.database ? "Set" : "Missing"}</span></li>
                <li><span>Direct database URL</span><span className={cx("pill", overview.system.unpooled ? "ok" : "warn")}>{overview.system.unpooled ? "Set" : "Missing"}</span></li>
                <li><span>Session secret</span><span className={cx("pill", overview.system.auth ? "ok" : "warn")}>{overview.system.auth ? "Set" : "Missing"}</span></li>
                <li><span>Media storage</span><span className={cx("pill", overview.system.storage === "blob" ? "ok" : "warn")}>{overview.system.storage === "blob" ? "Vercel Blob" : "Local (dev)"}</span></li>
              </ul>
            </section>

            <section className="panel">
              <div className="panel-head"><h2>Engagement</h2></div>
              <div className="big-numbers">
                <div><strong>{fmtCount(overview.totals.views)}</strong><span>Views</span></div>
                <div><strong>{fmtCount(overview.totals.likes)}</strong><span>Likes</span></div>
                <div><strong>{fmtCount(overview.totals.comments)}</strong><span>Comments</span></div>
              </div>
              {overview.categories.length > 0 && (
                <div className="bar-list">
                  {overview.categories.slice(0, 5).map((row) => {
                    const max = Math.max(...overview.categories.map((item) => item.views), 1);
                    return (
                      <div className="bar-row" key={row.category}>
                        <span>{row.category}</span>
                        <div className="bar-track"><span style={{ width: `${Math.max(4, (row.views / max) * 100)}%` }} /></div>
                        <small>{fmtCount(row.views)}</small>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          <div className="studio-columns">
            <section className="panel">
              <div className="panel-head"><h2>Recent comments</h2><Link href="/studio/comments" className="link-btn">Moderate</Link></div>
              {overview.recentComments.length === 0 ? <p className="empty">No comments yet.</p> : (
                <ul className="mini-list">
                  {overview.recentComments.map((comment) => (
                    <li key={comment.id}>
                      <span className="mini-thumb">{comment.production.thumbnailUrl ? <img src={comment.production.thumbnailUrl} alt="" /> : <Icon name="comment" size={16} />}</span>
                      <div><strong>{comment.user.name || "Viewer"}</strong><small>{comment.body.slice(0, 100)}</small></div>
                      <small className="muted">{fmtDate(comment.createdAt)}</small>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="panel">
              <div className="panel-head"><h2>Pending downloads</h2><Link href="/studio/requests" className="link-btn">Decide</Link></div>
              {overview.latestRequests.length === 0 ? <p className="empty">Nothing waiting.</p> : (
                <ul className="mini-list">
                  {overview.latestRequests.map((request) => (
                    <li key={request.id}>
                      <span className="mini-thumb">{request.production.thumbnailUrl ? <img src={request.production.thumbnailUrl} alt="" /> : <Icon name="download" size={16} />}</span>
                      <div><strong>{request.production.title}</strong><small>{request.email} · {fmtDate(request.requestedAt)}</small></div>
                      <StatusBadge status={request.status} />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      )}

      {!loading && !error && tab === "contacts" && (
        <section className="panel">
          <div className="panel-head"><h2>Contact messages</h2><span className="muted small">{overview?.contactUnread || 0} unread</span></div>
          {contacts.length === 0 ? <p className="empty">No messages received yet.</p> : (
            <div className="contact-message-list">
              {contacts.map((row) => (
                <article className={cx("contact-message", !row.read && "unread")} key={row.id}>
                  <div className="contact-message-head">
                    <div>
                      <strong>{row.name}</strong>
                      <a href={`mailto:${row.email}`} className="muted small">{row.email}</a>
                    </div>
                    <div className="button-row">
                      <span className="muted small">{fmtDateTime(row.createdAt)}</span>
                      <button type="button" className="btn small" onClick={() => markContact(row)}>{row.read ? "Mark unread" : "Mark read"}</button>
                    </div>
                  </div>
                  <p>{row.body}</p>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {!loading && !error && tab === "users" && (
        <section className="panel">
          <div className="panel-head"><h2>Accounts</h2></div>
          {users.length === 0 ? <p className="empty">No accounts yet. Viewers appear after creating an account.</p> : (
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Name</th><th>Role</th><th>Likes</th><th>Comments</th><th>Views</th><th>Joined</th></tr></thead>
                <tbody>
                  {users.map((row) => (
                    <tr key={row.id}>
                      <td>{row.name || "—"}</td>
                      <td><span className={cx("pill", row.role === "OWNER" ? "accent" : "ok")}>{row.role === "OWNER" ? "Owner" : "Viewer"}</span></td>
                      <td>{row._count.likes}</td>
                      <td>{row._count.comments}</td>
                      <td>{row._count.viewEvents}</td>
                      <td>{fmtDate(row.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
