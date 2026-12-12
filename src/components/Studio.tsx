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
      toast("Account created. Welcome to GAD'S PROJECT.", "success");
      router.replace("/");
    });
  };

  return (
    <div className="page auth-page">
      <div className="auth-card">
        <div className="auth-brand">
          <span className="brand-mark large">G</span>
          <div>
            <span className="eyebrow">GAD&apos;S PROJECT</span>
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
  recentActivity: ActivityRow[];
  categories: Array<{ category: string; productions: number; views: number }>;
  system: { database: boolean; unpooled: boolean; storage: string; streaming: boolean; auth: boolean };
};

type ActivityRow = { id: string; actorEmail: string | null; action: string; detail: string | null; createdAt: string };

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
        subtitle="Everything published, requested and discussed on GAD'S PROJECT."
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
                <h2>Recent activity</h2>
                <Link href="/admin" className="link-btn">Admin log</Link>
              </div>
              {data.recentActivity.length === 0 ? (
                <p className="empty">Activity appears here as you work.</p>
              ) : (
                <ul className="activity-list compact">
                  {data.recentActivity.slice(0, 7).map((row) => (
                    <li key={row.id}>
                      <span className={cx("activity-dot", row.action.split(".")[0])} />
                      <div><strong>{row.action.replaceAll(".", " · ")}</strong><small>{row.detail || row.actorEmail || "—"}</small></div>
                      <small className="muted">{fmtDateTime(row.createdAt)}</small>
                    </li>
                  ))}
                </ul>
              )}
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
  const [draft, setDraft] = useState<ThemeConfig>(theme);
  const [site, setSite] = useState(config.site);
  const [profileName, setProfileName] = useState(user?.name || "");
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<"appearance" | "motion" | "site" | "account">("appearance");

  useEffect(() => {
    setDraft(theme);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme.bg, theme.accent, theme.mode]);

  useEffect(() => {
    setSite(config.site);
  }, [config.site]);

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

  const saveTheme = async () => {
    setBusy(true);
    try {
      const data = await api<{ theme: ThemeConfig }>("/api/theme", { method: "PUT", body: JSON.stringify({ theme: draft }) });
      setDraft(data.theme);
      setTheme(data.theme);
      toast("Appearance saved for every visitor.", "success");
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not save the appearance.", "error");
    } finally {
      setBusy(false);
    }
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
    setBusy(true);
    try {
      await api("/api/auth/profile", { method: "PATCH", body: JSON.stringify({ name: profileName }) });
      await refresh();
      toast("Profile updated.", "success");
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not update your profile.", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page studio-page">
      <PageHead eyebrow="Owner settings" title="Settings" subtitle="Shape the appearance, motion, site identity and your account.">
        <button type="button" className="btn" onClick={reloadSaved}><Icon name="eye" size={16} /> Revert preview</button>
        <button type="button" className="btn btn-neon" onClick={saveTheme} disabled={busy}>{busy ? "Saving…" : "Save appearance"}</button>
      </PageHead>

      <div className="settings-tabs">
        {([["appearance", "Appearance"], ["site", "Site & portfolio"], ["account", "Account & system"]] as const).map(([value, label]) => (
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
              <span className="eyebrow"><span className="live-dot on" /> GAD&apos;S PROJECT</span>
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
            <p className="muted small">Email: {user?.email}</p>
            <button type="button" className="btn btn-neon" onClick={saveProfile} disabled={busy}>{busy ? "Saving…" : "Save profile"}</button>
          </section>

          <section className="panel">
            <div className="panel-head"><h2>System status</h2></div>
            <ul className="status-list">
              <li><span>PostgreSQL (pooled)</span><span className={cx("pill", "ok")}>Configured</span></li>
              <li><span>PostgreSQL (direct)</span><span className={cx("pill", "ok")}>Used for migrations</span></li>
              <li><span>Session secret</span><span className={cx("pill", "ok")}>Server-side only</span></li>
              <li><span>Streaming provider</span><span className={cx("pill", config.streamingConfigured ? "ok" : "warn")}>{config.streamingConfigured ? "Configured" : "Playback URL mode"}</span></li>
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
        <button type="button" className="btn" onClick={reloadSaved}>Revert preview</button>
        <button type="button" className="btn btn-neon" onClick={saveTheme} disabled={busy}>{busy ? "Saving…" : "Save appearance"}</button>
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
  startedAt: string | null;
  endedAt: string | null;
  createdAt: string;
};

type LiveCommentRow = { id: string; name: string; body: string; hidden: boolean; createdAt: string };

export function LiveStudioPage() {
  return <OwnerGate><LiveStudioInner /></OwnerGate>;
}

function LiveStudioInner() {
  const { config, toast } = useApp();
  const [streams, setStreams] = useState<LiveStreamRow[]>([]);
  const [comments, setComments] = useState<LiveCommentRow[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ title: "", description: "", playbackUrl: "", embedUrl: "" });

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
    if (selected) {
      setForm({ title: selected.title, description: selected.description || "", playbackUrl: selected.playbackUrl || "", embedUrl: selected.embedUrl || "" });
    }
  }, [selected?.id]);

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

  const createStream = async () => {
    if (form.title.trim().length < 2) return toast("Give the broadcast a title.", "error");
    setBusy(true);
    try {
      const data = await api<{ stream: LiveStreamRow }>("/api/live", {
        method: "POST",
        body: JSON.stringify({ action: "create", ...form }),
      });
      setStreams((current) => [data.stream, ...current]);
      setSelectedId(data.stream.id);
      toast("Broadcast created offline.", "success");
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not create the broadcast.", "error");
    } finally {
      setBusy(false);
    }
  };

  const act = async (action: "start" | "end" | "update") => {
    if (!selected) return;
    setBusy(true);
    try {
      const data = await api<{ stream: LiveStreamRow }>("/api/live", {
        method: "POST",
        body: JSON.stringify({ action, id: selected.id, ...form, ...(action === "end" ? { recordingUrl: "" } : {}) }),
      });
      setStreams((current) => current.map((stream) => stream.id === data.stream.id ? data.stream : stream));
      toast(action === "start" ? "Broadcast marked live." : action === "end" ? "Broadcast ended." : "Broadcast details saved.", "success");
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not update the broadcast.", "error");
    } finally {
      setBusy(false);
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

  return (
    <div className="page studio-page">
      <PageHead
        eyebrow="Live"
        title="Live studio"
        subtitle="Create an event, connect a provider playback URL, then mark it live when you truly start broadcasting."
      >
        <Link href="/live" className="btn"><Icon name="live" size={16} /> Public live page</Link>
        <button type="button" className="btn" onClick={load} disabled={loading}><Icon name="eye" size={16} /> Refresh</button>
      </PageHead>

      <div className="live-layout">
        <div className="live-main">
          <section className="panel">
            <div className="panel-head"><h2>Broadcast</h2>{selected && <StatusBadge status={selected.status} />}</div>
            <Field label="Title" value={form.title} onChange={(value) => setForm({ ...form, title: value })} placeholder="Live from Kigali" />
            <Area label="Description" rows={3} value={form.description} onChange={(value) => setForm({ ...form, description: value })} />
            <div className="form-grid two">
              <Field label="Playback URL (HLS / MP4)" value={form.playbackUrl} onChange={(value) => setForm({ ...form, playbackUrl: value })} placeholder="https://…/live.m3u8" />
              <Field label="Embed URL (optional)" value={form.embedUrl} onChange={(value) => setForm({ ...form, embedUrl: value })} placeholder="https://…/embed/…" />
            </div>
            <div className="button-row wrap">
              <button type="button" className="btn btn-neon" onClick={createStream} disabled={busy}><Icon name="plus" size={15} /> Create new broadcast</button>
              {selected && (
                <>
                  <button type="button" className="btn" onClick={() => act("update")} disabled={busy}>Save details</button>
                  {selected.status !== "LIVE" ? (
                    <button type="button" className="btn btn-neon" onClick={() => act("start")} disabled={busy || !form.playbackUrl} title={!form.playbackUrl ? "Add a playback URL first" : undefined}>
                      <Icon name="live" size={16} /> Mark live
                    </button>
                  ) : (
                    <button type="button" className="btn danger" onClick={() => act("end")} disabled={busy}>End broadcast</button>
                  )}
                </>
              )}
            </div>
            {streams.length > 0 && (
              <label className="field">
                <span>Select broadcast</span>
                <select value={selectedId || ""} onChange={(event) => setSelectedId(event.target.value)}>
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
          <LocalCameraPreview />
          <section className="panel">
            <div className="panel-head"><h2>Live chat</h2><span className="muted small">{selected?.status === "LIVE" ? "Live" : "Replay/offline"}</span></div>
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

function LocalCameraPreview() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [active, setActive] = useState(false);
  const [error, setError] = useState("");
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState("");

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setActive(false);
  }, []);

  const start = async (id?: string) => {
    setError("");
    stop();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: id ? { deviceId: { exact: id } } : true,
        audio: true,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      setActive(true);
      const list = await navigator.mediaDevices.enumerateDevices();
      setDevices(list.filter((device) => device.kind === "videoinput"));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Camera or microphone permission was denied.");
    }
  };

  useEffect(() => () => stop(), [stop]);

  return (
    <section className="panel camera-panel">
      <div className="panel-head"><h2>Local camera test</h2><span className={cx("pill", active ? "ok" : "warn")}>{active ? "Previewing" : "Off"}</span></div>
      <div className="camera-frame">
        <video ref={videoRef} muted playsInline />
        {!active && <span className="camera-placeholder"><Icon name="live" size={26} /> Camera preview</span>}
      </div>
      {error && <p className="form-error">{error}</p>}
      {devices.length > 1 && (
        <label className="field">
          <span>Camera</span>
          <select value={deviceId} onChange={(event) => { setDeviceId(event.target.value); void start(event.target.value); }}>
            <option value="">Default camera</option>
            {devices.map((device) => <option key={device.deviceId} value={device.deviceId}>{device.label || "Camera"}</option>)}
          </select>
        </label>
      )}
      <div className="button-row">
        {active ? <button type="button" className="btn danger" onClick={stop}>Stop preview</button> : <button type="button" className="btn btn-neon" onClick={() => start()}>Start local preview</button>}
      </div>
    </section>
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
  const [tab, setTab] = useState<"overview" | "activity" | "contacts" | "users">("overview");
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [activity, setActivity] = useState<ActivityRow[]>([]);
  const [contacts, setContacts] = useState<ContactRow[]>([]);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [overviewData, activityData, contactData, userData] = await Promise.all([
        api<AdminOverview>("/api/admin/overview"),
        api<{ items: ActivityRow[] }>("/api/admin/activity"),
        api<{ items: ContactRow[] }>("/api/admin/contacts"),
        api<{ items: UserRow[] }>("/api/admin/users"),
      ]);
      setOverview(overviewData);
      setActivity(activityData.items);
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
      <PageHead eyebrow="Owner only" title="Administration" subtitle="System health, activity log, contact messages and viewer accounts.">
        <button type="button" className="btn" onClick={load} disabled={loading}><Icon name="eye" size={16} /> Refresh</button>
      </PageHead>

      <div className="settings-tabs">
        {([["overview", "Overview"], ["activity", "Activity log"], ["contacts", "Contact messages"], ["users", "Viewers"]] as const).map(([value, label]) => (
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
                  <li><span>Streaming provider</span><span className={cx("pill", overview.system.streaming ? "ok" : "warn")}>{overview.system.streaming ? "Configured" : "URL playback only"}</span></li>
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

      {!loading && !error && tab === "activity" && (
        <section className="panel">
          <div className="panel-head"><h2>Activity log</h2><span className="muted small">Latest 200 owner actions</span></div>
          {activity.length === 0 ? <p className="empty">No activity recorded yet.</p> : (
            <ul className="activity-list">
              {activity.map((row) => (
                <li key={row.id}>
                  <span className={cx("activity-dot", row.action.split(".")[0])} />
                  <div><strong>{row.action.replaceAll(".", " · ")}</strong><small>{row.detail || "—"}</small></div>
                  <small className="muted">{row.actorEmail || "system"}</small>
                  <small className="muted">{fmtDateTime(row.createdAt)}</small>
                </li>
              ))}
            </ul>
          )}
        </section>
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
