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
  type UploadKind,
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
        {subtitle && <p className="muted">{subtitle}</p>}
      </div>
      {children && <div className="head-tools">{children}</div>}
    </header>
  );
}

function Notice({ tone = "info", children }: { tone?: "info" | "warn" | "success"; children: React.ReactNode }) {
  return <div className={cx("notice", tone)}>{children}</div>;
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
  const inputRef = useRef<HTMLInputElement>(null);
  const onChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy(true);
    onBusy?.(true);
    try {
      const result = await uploadFile(file, kind, config.storage);
      onUploaded(result);
      toast("File uploaded.", "success");
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Upload failed.", "error");
    } finally {
      setBusy(false);
      onBusy?.(false);
    }
  };
  return (
    <>
      <button type="button" className={cx("btn", small && "small")} onClick={() => inputRef.current?.click()} disabled={busy}>
        <Icon name="upload" size={15} /> {busy ? "Uploading…" : label}
      </button>
      <input ref={inputRef} type="file" accept={accept} onChange={onChange} hidden />
    </>
  );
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
  const { user, refresh, toast, config } = useApp();
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "visitor" | "reset">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [devCode, setDevCode] = useState("");
  const [resetDone, setResetDone] = useState(false);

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

  const ownerLogin = (event: React.FormEvent) => {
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

  const requestCode = (purpose: "login" | "reset") => {
    void run(async () => {
      const result = await api<{ ok: boolean; sent: boolean; devCode?: string }>("/api/auth/request-code", {
        method: "POST",
        body: JSON.stringify({ email, purpose }),
      });
      setSent(true);
      setDevCode(result.devCode || "");
      toast(result.sent ? "Verification code sent to your email." : "Development code generated.", "success");
    });
  };

  const verifyCode = (event: React.FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await api("/api/auth/verify-code", {
        method: "POST",
        body: JSON.stringify({ email, code, name }),
      });
      await refresh();
      toast("Email verified. Welcome to GAD'S PROJECT.", "success");
      router.replace("/");
    });
  };

  const resetPassword = (event: React.FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await api("/api/auth/reset", { method: "POST", body: JSON.stringify({ email, code, password: newPassword }) });
      setResetDone(true);
      setPassword("");
      setNewPassword("");
      setCode("");
      toast("Password updated. Sign in with the new password.", "success");
      setMode("login");
    });
  };

  return (
    <div className="page auth-page">
      <div className="auth-card">
        <div className="auth-brand">
          <span className="brand-mark large">G</span>
          <div>
            <span className="eyebrow">GAD&apos;S PROJECT</span>
            <h1>{mode === "login" ? "Owner sign in" : mode === "visitor" ? "Viewer access" : "Reset password"}</h1>
          </div>
        </div>

        <div className="auth-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={mode === "login"} className={cx(mode === "login" && "active")} onClick={() => { setMode("login"); setError(""); }}>
            Owner
          </button>
          <button type="button" role="tab" aria-selected={mode === "visitor"} className={cx(mode === "visitor" && "active")} onClick={() => { setMode("visitor"); setError(""); setSent(false); }}>
            Viewer
          </button>
          <button type="button" role="tab" aria-selected={mode === "reset"} className={cx(mode === "reset" && "active")} onClick={() => { setMode("reset"); setError(""); setSent(false); }}>
            Reset
          </button>
        </div>

        {error && <div className="form-error" role="alert">{error}</div>}

        {mode === "login" && (
          <form className="auth-form" onSubmit={ownerLogin}>
            <p className="muted small">
              The owner account is created by the database seed. Use the <code>OWNER_EMAIL</code> and{" "}
              <code>OWNER_PASSWORD</code> you configured, then change the password if needed.
            </p>
            <Field label="Email" type="email" value={email} onChange={setEmail} placeholder="you@example.com" />
            <Field label="Password" type="password" value={password} onChange={setPassword} placeholder="Your password" />
            <button type="submit" className="btn btn-neon wide" disabled={busy}>
              {busy ? "Signing in…" : "Sign in as owner"}
            </button>
            <button type="button" className="link-btn center" onClick={() => setMode("reset")}>Forgot your password?</button>
          </form>
        )}

        {mode === "visitor" && (
          <form className="auth-form" onSubmit={verifyCode}>
            <p className="muted small">
              Viewers sign in with a one-time 6-digit code sent to their email. No password is stored for viewers.
              {!config.emailConfigured && " Email is not configured on this server, so the development code is shown below."}
            </p>
            {!sent ? (
              <>
                <Field label="Email" type="email" value={email} onChange={setEmail} placeholder="you@example.com" />
                <button type="button" className="btn btn-neon wide" disabled={busy || !email} onClick={() => requestCode("login")}>
                  {busy ? "Sending…" : "Email me a code"}
                </button>
              </>
            ) : (
              <>
                {devCode && <Notice tone="warn">Development code: <strong className="mono">{devCode}</strong> — configure email delivery before going live.</Notice>}
                <Field label="6-digit code" value={code} onChange={(value) => setCode(value.replace(/\D/g, "").slice(0, 6))} placeholder="000000" />
                <Field label="Display name (optional)" value={name} onChange={setName} placeholder="How your name appears" />
                <button type="submit" className="btn btn-neon wide" disabled={busy || code.length !== 6}>
                  {busy ? "Verifying…" : "Verify and continue"}
                </button>
                <button type="button" className="link-btn center" disabled={busy} onClick={() => requestCode("login")}>Resend code</button>
              </>
            )}
          </form>
        )}

        {mode === "reset" && (
          <form className="auth-form" onSubmit={resetPassword}>
            <p className="muted small">Reset your password with a one-time code. This also signs out every existing session.</p>
            {devCode && sent && <Notice tone="warn">Development code: <strong className="mono">{devCode}</strong></Notice>}
            <Field label="Email" type="email" value={email} onChange={setEmail} placeholder="you@example.com" />
            {!sent ? (
              <button type="button" className="btn btn-neon wide" disabled={busy || !email} onClick={() => requestCode("reset")}>
                {busy ? "Sending…" : "Send reset code"}
              </button>
            ) : (
              <>
                <Field label="6-digit code" value={code} onChange={(value) => setCode(value.replace(/\D/g, "").slice(0, 6))} placeholder="000000" />
                <Field label="New password" type="password" value={newPassword} onChange={setNewPassword} placeholder="At least 10 characters" hint="Minimum 10 characters." />
                <button type="submit" className="btn btn-neon wide" disabled={busy || code.length !== 6 || newPassword.length < 10}>
                  {busy ? "Updating…" : "Set new password"}
                </button>
                <button type="button" className="link-btn center" disabled={busy} onClick={() => requestCode("reset")}>Resend code</button>
              </>
            )}
            {resetDone && <Notice tone="success">Password updated. You can sign in now.</Notice>}
          </form>
        )}

        <p className="auth-foot">
          Returning viewers keep their library, likes and download requests across devices once verified.
        </p>
      </div>

      <div className="auth-side">
        <span className="hero-letter">G</span>
        <h2>Creator studio</h2>
        <p className="muted">
          Publish films, documentaries, highlights, photography, audio and the professional portfolio.
          Approve downloads, moderate comments, manage live events and shape the whole appearance of the site.
        </p>
        <ul className="check-list">
          <li><Icon name="check" size={16} /> Owner-only server-side authorization</li>
          <li><Icon name="check" size={16} /> Passwordless viewer accounts with email codes</li>
          <li><Icon name="check" size={16} /> IPv4/IPv6-free privacy: no media is stored in PostgreSQL</li>
        </ul>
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
  system: { database: boolean; unpooled: boolean; storage: string; email: boolean; streaming: boolean; auth: boolean };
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

          {totalProductions === 0 && (
            <Notice tone="info">
              <strong>Your studio is empty.</strong> Upload the first production, then build the professional portfolio.
              Everything you publish appears on the public site immediately.
            </Notice>
          )}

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
  docLength: "SHORT",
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

  const update = (patch: Partial<UploadForm>) => setForm((current) => ({ ...current, ...patch }));
  const isAudio = form.type === "AUDIO";
  const media = MEDIA_HINT[form.type];

  const chooseMedia = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError("");
    setUploading(true);
    setFileName(file.name);
    try {
      const result = await uploadFile(file, media.kind, config.storage);
      const duration = await probeDuration(file);
      update({ mediaUrl: result.url, mediaKey: result.key, duration: duration ? String(duration) : form.duration });
      toast("Media uploaded.", "success");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Upload failed.");
      setFileName("");
    } finally {
      setUploading(false);
    }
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

      {config.storage === "local" && (
        <Notice tone="warn">
          Local development storage is active. Files are saved under <code>public/uploads</code> and limited to{" "}
          <strong>{config.maxUploadMb} MB</strong> per file. Add <code>BLOB_READ_WRITE_TOKEN</code> in Vercel for large uploads.
        </Notice>
      )}

      {error && <div className="form-error" role="alert">{error}</div>}

      <div className="upload-layout">
        <div className="upload-main">
          <section className="panel">
            <div className="panel-head"><h2>1. Media</h2><span className="muted small">Stored outside PostgreSQL</span></div>
            <div className="type-switch">
              {(["VIDEO", "HIGHLIGHT", "DOCUMENTARY", "AUDIO", "IMAGE"] as MediaType[]).map((type) => (
                <button
                  key={type}
                  type="button"
                  className={cx("type-chip", form.type === type && "active")}
                  onClick={() => update({ type, mediaUrl: "", mediaKey: "", thumbnailUrl: type === "IMAGE" ? form.thumbnailUrl : form.thumbnailUrl })}
                >
                  <Icon name={type === "VIDEO" ? "video" : type === "HIGHLIGHT" ? "highlights" : type === "DOCUMENTARY" ? "documentary" : type === "AUDIO" ? "audio" : "image"} size={16} />
                  {TYPE_LABEL[type]}
                </button>
              ))}
            </div>

            <label className={cx("dropzone", form.mediaUrl && "has-file")}>
              <input type="file" accept={media.accept} onChange={chooseMedia} disabled={uploading} hidden />
              <Icon name={uploading ? "upload" : form.mediaUrl ? "check" : "upload"} size={28} />
              <strong>{uploading ? "Uploading…" : form.mediaUrl ? "Media ready" : `Choose ${media.label}`}</strong>
              <span>{form.mediaUrl ? fileName || form.mediaUrl : "Click to browse. The original file is preserved in object storage."}</span>
            </label>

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
                <Field label="Duration (seconds)" type="number" value={form.duration} onChange={(value) => update({ duration: value.replace(/[^\d]/g, "") })} hint="Detected automatically when possible." />
              </div>
            )}

            {form.mediaUrl && (
              <div className="media-preview">
                {form.type === "IMAGE" ? (
                  <img src={form.mediaUrl} alt="" />
                ) : isAudio ? (
                  <audio controls src={form.mediaUrl} />
                ) : (
                  <video controls src={form.mediaUrl} poster={form.thumbnailUrl || undefined} />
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
              <Field label="Collection / series" value={form.collection} onChange={(value) => update({ collection: value })} placeholder="Optional" />
              {isAudio && <Field label="Artist" value={form.artist} onChange={(value) => update({ artist: value })} placeholder="Performer or composer" />}
              {form.type === "DOCUMENTARY" && (
                <label className="field">
                  <span>Documentary length</span>
                  <select value={form.docLength} onChange={(event) => update({ docLength: event.target.value === "LONG" ? "LONG" : "SHORT" })}>
                    <option value="SHORT">Short form</option>
                    <option value="LONG">Long form</option>
                  </select>
                </label>
              )}
              <Field label="Captions file URL" value={form.captionsUrl} onChange={(value) => update({ captionsUrl: value })} placeholder="https://…/captions.vtt" hint="Optional WebVTT captions." />
            </div>
          </section>

          <section className="panel">
            <div className="panel-head"><h2>3. Parts</h2><span className="muted small">Optional chapters of a larger work</span></div>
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
            <div className="panel-head"><h2>4. Chapters</h2><span className="muted small">Timestamps shown in the player</span></div>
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
            <p className="muted small">Drafts stay private. Publishing makes the work visible to everyone immediately.</p>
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
              <Toggle label="Feature on home" checked={form.featured} onChange={(checked) => update({ featured: checked })} hint="Shown as the hero feature." />
              <Toggle label="Allow download requests" checked={form.downloadAllowed} onChange={(checked) => update({ downloadAllowed: checked })} hint="Every download still needs your approval." />
              {isAudio && (
                <>
                  <Toggle label="Add to music library" checked={form.inMusicLibrary} onChange={(checked) => update({ inMusicLibrary: checked })} hint="Appears in the floating soundtrack player." />
                  <Toggle label="Make the default track" checked={form.isDefaultTrack} onChange={(checked) => update({ isDefaultTrack: checked })} hint="Selected first when the portfolio opens." />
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
            <p className="muted small">Media never enters the database. PostgreSQL stores only the title, description, metadata and the storage URL.</p>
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
    docLength: production.docLength === "LONG" ? "LONG" : "SHORT",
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
                    <Field label="Collection / series" value={draft.collection} onChange={(value) => patch({ collection: value })} />
                    {draft.type === "DOCUMENTARY" && (
                      <label className="field">
                        <span>Documentary length</span>
                        <select value={draft.docLength} onChange={(event) => patch({ docLength: event.target.value === "LONG" ? "LONG" : "SHORT" })}>
                          <option value="SHORT">Short form</option>
                          <option value="LONG">Long form</option>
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
                  <div className="panel-head"><h2>Media</h2><span className="muted small">Files stay in object storage</span></div>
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
                  {config.storage === "local" && <p className="muted small">Local development storage is active (max {config.maxUploadMb} MB per file).</p>}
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
  const { config, toast } = useApp();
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
        subtitle="Every email must be verified. Approved links expire after 24 hours and can only be used by that requester."
      >
        <button type="button" className="btn" onClick={load} disabled={loading}><Icon name="eye" size={16} /> Refresh</button>
      </PageHead>

      {!config.emailConfigured && (
        <Notice tone="warn">
          Email delivery is not configured (<code>EMAIL_SERVICE_API_KEY</code>). Approved links are generated, but the requester will not receive an email until email is configured.
        </Notice>
      )}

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
        <EmptyState title="No comments found" body="Verified viewers can comment on productions. Comments appear here for moderation." />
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

type ColorKey = "bg" | "sidebarBg" | "cardBg" | "inputBg" | "border" | "text" | "muted" | "heading" | "link" | "accent" | "buttonBg" | "buttonText" | "glowColor" | "trailColor" | "marqueeBg" | "marqueeTextColor";

const COLOR_FIELDS: Array<[ColorKey, string]> = [
  ["bg", "Page background"],
  ["sidebarBg", "Sidebar background"],
  ["cardBg", "Card background"],
  ["inputBg", "Input background"],
  ["border", "Borders"],
  ["text", "Body text"],
  ["muted", "Muted text"],
  ["heading", "Headings"],
  ["link", "Links"],
  ["accent", "Accent / neon"],
  ["buttonBg", "Button background"],
  ["buttonText", "Button text"],
  ["glowColor", "Glow colour"],
];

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

      <Notice tone="info">
        Changes preview immediately on this page. Visitors only see them after you press <strong>Save appearance</strong>.
        Reduced-motion preferences are always respected.
      </Notice>

      <div className="settings-tabs">
        {([["appearance", "Appearance"], ["motion", "Trail & marquee"], ["site", "Site & portfolio"], ["account", "Account & system"]] as const).map(([value, label]) => (
          <button key={value} type="button" className={cx(tab === value && "active")} onClick={() => setTab(value)}>{label}</button>
        ))}
      </div>

      {tab === "appearance" && (
        <div className="settings-grid">
          <section className="panel">
            <div className="panel-head"><h2>Theme</h2></div>
            <div className="segmented">
              {(["dark", "light"] as const).map((mode) => (
                <button key={mode} type="button" className={cx(draft.mode === mode && "active")} onClick={() => update({ mode })}>{mode === "dark" ? "Dark cinematic" : "Light"}</button>
              ))}
            </div>
            <div className="form-grid two">
              <label className="field">
                <span>Heading font</span>
                <select value={draft.fontHeading} onChange={(event) => update({ fontHeading: event.target.value })}>
                  <option value="'Helvetica Neue', Arial, sans-serif">Helvetica / clean sans</option>
                  <option value="Georgia, 'Times New Roman', serif">Georgia / editorial serif</option>
                  <option value="'Courier New', monospace">Courier / technical</option>
                  <option value="Arial, sans-serif">Arial / neutral</option>
                </select>
              </label>
              <label className="field">
                <span>Body font</span>
                <select value={draft.fontBody} onChange={(event) => update({ fontBody: event.target.value })}>
                  <option value="'Inter', 'Segoe UI', Arial, sans-serif">Inter / interface</option>
                  <option value="'Segoe UI', Arial, sans-serif">Segoe UI / system</option>
                  <option value="Georgia, 'Times New Roman', serif">Georgia / editorial</option>
                  <option value="'Courier New', monospace">Courier / technical</option>
                </select>
              </label>
            </div>
            <label className="range-field"><span>Corner radius: {draft.radius}px</span><input type="range" min={0} max={34} value={draft.radius} onChange={(event) => update({ radius: Number(event.target.value) })} /></label>
            <label className="range-field"><span>Glow intensity: {Math.round(draft.glowIntensity * 100)}%</span><input type="range" min={0} max={1} step={0.05} value={draft.glowIntensity} onChange={(event) => update({ glowIntensity: Number(event.target.value) })} /></label>
          </section>

          <section className="panel">
            <div className="panel-head"><h2>Colours</h2></div>
            <div className="color-grid">
              {COLOR_FIELDS.map(([key, label]) => (
                <ColorField key={key} label={label} value={draft[key]} onChange={(value) => update({ [key]: value } as Partial<ThemeConfig>)} />
              ))}
            </div>
          </section>

          <section className="panel preview-panel">
            <div className="panel-head"><h2>Live preview</h2></div>
            <div className="preview-card">
              <span className="eyebrow"><span className="live-dot on" /> GAD&apos;S PROJECT</span>
              <h3>Stories worth keeping.</h3>
              <p className="muted">This is how cards, buttons and typography will feel across the site.</p>
              <div className="button-row">
                <button type="button" className="btn btn-neon">Primary action</button>
                <button type="button" className="btn">Secondary</button>
              </div>
              <div className="preview-chips"><span>Documentaries</span><span>Photography</span><span>Audio</span></div>
            </div>
          </section>
        </div>
      )}

      {tab === "motion" && (
        <div className="settings-grid">
          <section className="panel">
            <div className="panel-head"><h2>Mouse trail</h2><span className="muted small">Desktop pointer only</span></div>
            <Toggle label="Enable the mouse trail" checked={draft.trailEnabled} onChange={(checked) => update({ trailEnabled: checked })} hint="Automatically disabled on touch devices and with reduced motion." />
            <ColorField label="Trail colour" value={draft.trailColor} onChange={(value) => update({ trailColor: value })} />
            <label className="range-field"><span>Length: {draft.trailLength} points</span><input type="range" min={4} max={60} value={draft.trailLength} onChange={(event) => update({ trailLength: Number(event.target.value) })} /></label>
            <label className="range-field"><span>Fade speed: {draft.trailSpeed.toFixed(2)}</span><input type="range" min={0.02} max={0.5} step={0.01} value={draft.trailSpeed} onChange={(event) => update({ trailSpeed: Number(event.target.value) })} /></label>
            <label className="range-field"><span>Opacity: {Math.round(draft.trailOpacity * 100)}%</span><input type="range" min={0.05} max={1} step={0.05} value={draft.trailOpacity} onChange={(event) => update({ trailOpacity: Number(event.target.value) })} /></label>
          </section>

          <section className="panel">
            <div className="panel-head"><h2>Announcement marquee</h2></div>
            <Toggle label="Show the marquee" checked={draft.marqueeEnabled} onChange={(checked) => update({ marqueeEnabled: checked })} />
            <Field label="Marquee text" value={draft.marqueeText} onChange={(value) => update({ marqueeText: value })} />
            <div className="button-row">
              <UploadButton label="Marquee image" accept="image/*" kind="image" small onUploaded={(result) => update({ marqueeImage: result.url })} />
              {draft.marqueeImage && <button type="button" className="btn small danger" onClick={() => update({ marqueeImage: "" })}>Remove image</button>}
            </div>
            {draft.marqueeImage && <img className="editor-preview-image" src={draft.marqueeImage} alt="" />}
            <div className="segmented">
              {(["left", "right"] as const).map((direction) => (
                <button key={direction} type="button" className={cx(draft.marqueeDirection === direction && "active")} onClick={() => update({ marqueeDirection: direction })}>{direction === "left" ? "Scroll left" : "Scroll right"}</button>
              ))}
            </div>
            <label className="range-field"><span>Speed: {draft.marqueeSpeed}</span><input type="range" min={2} max={80} value={draft.marqueeSpeed} onChange={(event) => update({ marqueeSpeed: Number(event.target.value) })} /></label>
            <div className="color-grid">
              <ColorField label="Marquee background" value={draft.marqueeBg} onChange={(value) => update({ marqueeBg: value })} />
              <ColorField label="Marquee text" value={draft.marqueeTextColor} onChange={(value) => update({ marqueeTextColor: value })} />
            </div>
          </section>

          <section className="panel preview-panel">
            <div className="panel-head"><h2>Preview</h2></div>
            <div className="marquee-preview" style={{ background: draft.marqueeBg, color: draft.marqueeTextColor }}>
              {draft.marqueeImage && <img src={draft.marqueeImage} alt="" />}
              <span>{draft.marqueeText || "Your announcement appears here."}</span>
            </div>
            <div className="trail-preview">
              <span style={{ background: draft.trailColor, opacity: draft.trailOpacity }} />
              <span style={{ background: draft.trailColor, opacity: draft.trailOpacity * 0.7 }} />
              <span style={{ background: draft.trailColor, opacity: draft.trailOpacity * 0.4 }} />
              <p className="muted small">Move the pointer around the site to see the real trail.</p>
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
            <p className="muted">The portfolio is edited section by section with drafts and a publish snapshot.</p>
            <Link href="/studio/portfolio" className="btn btn-neon"><Icon name="portfolio" size={16} /> Open portfolio editor</Link>
            <Link href="/portfolio" className="btn"><Icon name="eye" size={16} /> Preview portfolio</Link>
          </section>

          <section className="panel">
            <div className="panel-head"><h2>Media storage</h2></div>
            <p><span className={cx("pill", config.storage === "blob" ? "ok" : "warn")}>{config.storage === "blob" ? "Vercel Blob" : "Local development storage"}</span></p>
            <p className="muted small">
              {config.storage === "blob"
                ? "Large files upload directly to Vercel Blob. PostgreSQL stores only metadata and URLs."
                : `Files are saved in public/uploads and limited to ${config.maxUploadMb} MB. Add BLOB_READ_WRITE_TOKEN on Vercel for production uploads.`}
            </p>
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
              <li><span>Email delivery</span><span className={cx("pill", config.emailConfigured ? "ok" : "warn")}>{config.emailConfigured ? "Configured" : "Not configured"}</span></li>
              <li><span>Streaming provider</span><span className={cx("pill", config.streamingConfigured ? "ok" : "warn")}>{config.streamingConfigured ? "Configured" : "Playback URL mode"}</span></li>
              <li><span>Object storage</span><span className={cx("pill", config.storage === "blob" ? "ok" : "warn")}>{config.storage === "blob" ? "Vercel Blob" : "Local (dev)"}</span></li>
            </ul>
            <p className="muted small">Secrets are read from environment variables only. They are never stored in the database or shown to visitors.</p>
          </section>

          <section className="panel">
            <div className="panel-head"><h2>Reset appearance</h2></div>
            <p className="muted small">Load the default cinematic theme into the preview, then save to apply it.</p>
            <button type="button" className="btn" onClick={() => { setDraft(FALLBACK_THEME); applyPreview(FALLBACK_THEME); }}>Load defaults</button>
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

      <Notice tone="warn">
        <strong>Honest limits:</strong> browsers cannot publish RTMP/HLS streams by themselves. This studio manages the event and plays a provider URL
        (for example a Vercel-compatible streaming provider, Mux, Cloudflare Stream or an RTMP provider). The camera below is a private local preview only — it never appears on the public site.
        {!config.streamingConfigured && " No provider playback URL is configured in this environment."}
      </Notice>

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
      <p className="muted small">Private to this browser tab. Nothing is transmitted or recorded.</p>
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
  emailVerified: boolean;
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
      <PageHead eyebrow="Owner only" title="Administration" subtitle="System health, activity log, contact messages and verified viewers.">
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
                <li><span>Email delivery</span><span className={cx("pill", overview.system.email ? "ok" : "warn")}>{overview.system.email ? "Configured" : "Not configured"}</span></li>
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
          <div className="panel-head"><h2>Accounts</h2><span className="muted small">The owner is the only administrator</span></div>
          {users.length === 0 ? <p className="empty">No accounts yet. Visitors appear after email verification.</p> : (
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Name</th><th>Role</th><th>Email verified</th><th>Likes</th><th>Comments</th><th>Views</th><th>Joined</th></tr></thead>
                <tbody>
                  {users.map((row) => (
                    <tr key={row.id}>
                      <td>{row.name || "—"}</td>
                      <td><span className={cx("pill", row.role === "OWNER" ? "accent" : "ok")}>{row.role === "OWNER" ? "Owner" : "Viewer"}</span></td>
                      <td>{row.emailVerified ? "Yes" : "No"}</td>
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
