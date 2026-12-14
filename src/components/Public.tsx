"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type * as LiveKit from "livekit-client";
import {
  api,
  cx,
  fmtCount,
  fmtDate,
  fmtDateTime,
  fmtDuration,
  typeLabel,
  type Chapter,
  type CommentItem,
  type DownloadItem,
  type MediaType,
  type Part,
  type Production,
  type RecSection,
} from "@/lib/client";
import { Icon, formatTime, useApp } from "@/components/Shell";

export type Item = Production & { artist?: string | null; captionsUrl?: string | null };
type Detail = Item & {
  status: string;
  processing: string;
  storageKey: string | null;
  scheduledAt: string | null;
  sortOrder: number;
  collection: string | null;
  collectionOrder: number;
  createdAt: string;
  updatedAt: string;
  parts: Part[];
  chapters: Chapter[];
};

/* -------------------------------------------------------------------------- */
/* Shared UI                                                                  */
/* -------------------------------------------------------------------------- */

export function Loading({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="state-box">
      <span className="spinner" />
      <p>{label}</p>
    </div>
  );
}

export function ErrorState({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <div className="state-box error">
      <Icon name="close" size={22} />
      <p>{message}</p>
      {retry && <button type="button" className="btn" onClick={retry}>Try again</button>}
    </div>
  );
}

export function EmptyState({ title, body, action }: { title: string; body?: string; action?: React.ReactNode }) {
  return (
    <div className="state-box empty">
      <Icon name="folder" size={26} />
      <h3>{title}</h3>
      {body && <p>{body}</p>}
      {action}
    </div>
  );
}

export function Modal({
  title,
  subtitle,
  onClose,
  children,
  footer,
  wide,
  bare,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
  bare?: boolean;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [onClose]);
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
      <div className={cx("modal", wide && "wide", bare && "bare")} onClick={(event) => event.stopPropagation()}>
        {bare ? (
          <button type="button" className="icon-btn modal-float-close" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
        ) : (
          <div className="modal-head">
            <div>
              <h2>{title}</h2>
              {subtitle && <p className="muted">{subtitle}</p>}
            </div>
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
          </div>
        )}
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

function useApiData<T>(url: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    if (!url) return;
    setLoading(true);
    setError("");
    try {
      setData(await api<T>(url));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load data.");
    } finally {
      setLoading(false);
    }
  }, [url]);
  useEffect(() => {
    void load();
  }, [load]);
  return { data, loading, error, reload: load, setData };
}

/**
 * Cursor-paginated list used by the long-video feed, the vertical Shorts feed
 * and the photo gallery. A late response can never overwrite a newer query.
 */
function useInfiniteFeed(base: string) {
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [total, setTotal] = useState(0);
  const cursor = useRef<string | null>(null);
  const busy = useRef(false);
  const finished = useRef(false);
  const mounted = useRef(true);
  const generation = useRef(0);

  const load = useCallback(async () => {
    if (busy.current || finished.current) return;
    const request = generation.current;
    busy.current = true;
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams(base);
      if (cursor.current) params.set("cursor", cursor.current);
      const data = await api<{ items: Item[]; total?: number; nextCursor: string | null }>(`/api/content?${params.toString()}`);
      if (!mounted.current || request !== generation.current) return;
      if (typeof data.total === "number") setTotal(data.total);
      setItems((previous) => {
        const seen = new Set(previous.map((item) => item.id));
        return [...previous, ...data.items.filter((item) => !seen.has(item.id))];
      });
      cursor.current = data.nextCursor;
      if (!data.nextCursor) {
        finished.current = true;
        setDone(true);
      }
    } catch (caught) {
      if (!mounted.current || request !== generation.current) return;
      setError(caught instanceof Error ? caught.message : "Could not load productions.");
    } finally {
      if (request === generation.current) {
        busy.current = false;
        setLoading(false);
      }
    }
  }, [base]);

  useEffect(() => {
    mounted.current = true;
    generation.current += 1;
    cursor.current = null;
    finished.current = false;
    busy.current = false;
    setItems([]);
    setDone(false);
    setError("");
    setTotal(0);
    void load();
    return () => {
      mounted.current = false;
    };
  }, [base, load]);

  return { items, setItems, loading, error, done, total, load };
}

/** Loads the next page when the sentinel approaches the viewport. */
function useSentinel(load: () => void, enabled = true) {
  const sentinel = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const element = sentinel.current;
    if (!element || !enabled) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting) load();
    }, { rootMargin: "800px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, [load, enabled]);
  return sentinel;
}

/* -------------------------------------------------------------------------- */
/* Production card + automatic muted preview                                    */
/* -------------------------------------------------------------------------- */

const PREVIEW_RATE = 1.5;

function PreviewThumb({ production, vertical, autoplay = false }: { production: Item; vertical?: boolean; autoplay?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const isVideo = ["VIDEO", "DOCUMENTARY", "HIGHLIGHT"].includes(production.type);
  const poster = production.thumbnailUrl || undefined;
  const src = production.mediaUrl || undefined;

  useEffect(() => {
    const video = ref.current;
    if (!autoplay || !video || !isVideo || !src) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    video.muted = true;
    video.loop = true;
    video.playbackRate = PREVIEW_RATE;
    const start = () => {
      video.playbackRate = PREVIEW_RATE;
      void video.play().catch(() => undefined);
    };
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry.isIntersecting && entry.intersectionRatio >= 0.35) start();
        else video.pause();
      },
      { threshold: [0, 0.35, 0.75, 1] }
    );
    observer.observe(video);
    return () => {
      observer.disconnect();
      video.pause();
    };
  }, [isVideo, src, autoplay]);

  if (production.type === "IMAGE") {
    const image = production.thumbnailUrl || production.mediaUrl;
    return (
      <div className="card-thumb image-thumb">
        {image ? <img src={image} alt={production.title} loading="lazy" /> : <div className="thumb-fallback"><Icon name="image" size={30} /></div>}
        <span className="type-badge">{typeLabel(production.type)}</span>
      </div>
    );
  }

  if (production.type === "AUDIO") {
    return (
      <div className="card-thumb audio-thumb">
        {poster ? <img src={poster} alt={production.title} loading="lazy" /> : <div className="thumb-fallback"><Icon name="music" size={30} /></div>}
        <span className="play-orb"><Icon name="play" size={22} /></span>
        {production.duration ? <span className="duration-badge">{fmtDuration(production.duration)}</span> : null}
      </div>
    );
  }

  return (
    <div className={cx("card-thumb", vertical && "vertical")}>
      {isVideo && src ? (
        <video ref={ref} src={src} poster={poster} muted loop playsInline preload={autoplay ? "metadata" : "none"} aria-hidden="true" />
      ) : poster ? (
        <img src={poster} alt={production.title} loading="lazy" />
      ) : (
        <div className="thumb-fallback"><Icon name="video" size={30} /></div>
      )}
      <span className="type-badge">{typeLabel(production.type)}</span>
      {production.duration ? <span className="duration-badge">{fmtDuration(production.duration)}</span> : null}
    </div>
  );
}

export function ProductionCard({ production, autoplay = false, vertical = false }: { production: Item; autoplay?: boolean; vertical?: boolean }) {
  const isShort = production.type === "HIGHLIGHT" || production.docLength === "SHORT";
  return (
    <Link href={`/watch/${production.id}`} className={cx("video-card", isShort && "vertical-card")} aria-label={production.title}>
      <PreviewThumb production={production} autoplay={autoplay} vertical={vertical || isShort} />
      <div className="card-body">
        <span className="owner-avatar">{production.type === "IMAGE" ? <Icon name="image" size={15} /> : <span>G</span>}</span>
        <div className="card-text">
          <h3>{production.title}</h3>
          <p className="owner-line">GOD'S PORTFOLIO</p>
          <p className="meta-line">
            {fmtCount(production.viewCount)} views · {fmtDate(production.publishedAt)}
            {production.docLength ? ` · ${production.docLength === "LONG" ? "Long" : "Short"}` : ""}
          </p>
          <span className="category-chip">{production.category}</span>
        </div>
      </div>
    </Link>
  );
}

export function ProductionRow({ item }: { item: Item }) {
  return (
    <Link href={`/watch/${item.id}`} className="video-row">
      <div className="row-thumb">
        {item.thumbnailUrl ? <img src={item.thumbnailUrl} alt="" loading="lazy" /> : <div className="thumb-fallback"><Icon name="video" size={20} /></div>}
        {item.duration ? <span className="duration-badge">{fmtDuration(item.duration)}</span> : null}
      </div>
      <div>
        <strong>{item.title}</strong>
        <p className="muted small">GOD'S PORTFOLIO · {fmtCount(item.viewCount)} views</p>
        <p className="muted small">{fmtDate(item.publishedAt)}{item.category ? ` · ${item.category}` : ""}</p>
      </div>
    </Link>
  );
}

function Shelf({ section }: { section: RecSection }) {
  return (
    <section className="shelf">
      <div className="section-head">
        <div>
          <h2>{section.title}</h2>
          <p className="muted">{section.reason}</p>
        </div>
      </div>
      <div className="shelf-track">
        {section.items.map((item) => (
          <div className="shelf-card" key={item.id}><ProductionCard production={item as Item} /></div>
        ))}
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Infinite grid                                                              */
/* -------------------------------------------------------------------------- */

export function InfiniteGrid({ base, empty = "No published productions yet." }: { base: string; empty?: string }) {
  const { items, loading, error, done, load } = useInfiniteFeed(base);
  const sentinel = useSentinel(load);

  return (
    <>
      {error && <ErrorState message={error} retry={load} />}
      {!error && items.length === 0 && !loading && <EmptyState title={empty} />}
      <div className="feed-grid">
        {items.map((item) => <ProductionCard key={item.id} production={item} autoplay />)}
      </div>
      <div ref={sentinel} className="feed-sentinel">
        {loading && <Loading />}
        {done && items.length > 0 && <p className="muted center">You reached the end.</p>}
        {!done && !loading && <button type="button" className="btn" onClick={load}>Load more</button>}
      </div>
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* Home                                                                       */
/* -------------------------------------------------------------------------- */

/** Long-form productions only. Shorts and photographs have their own feeds. */
const LONG_FEED = "type=VIDEO,DOCUMENTARY&docLength=LONG&limit=18";
const HOME_SORTS = [
  { key: "newest", label: "Latest" },
  { key: "popular", label: "Popular" },
  { key: "oldest", label: "Oldest" },
] as const;

export function HomePage() {
  const [sort, setSort] = useState<string>("newest");

  return (
    <div className="page home-page">
      <div className="home-chips">
        <Link href="/" className="chip active">All</Link>
        <Link href="/shorts" className="chip"><Icon name="highlights" size={14} /> Shorts</Link>
        <Link href="/videos" className="chip">Long videos</Link>
        <Link href="/images" className="chip">Images</Link>
        <Link href="/following" className="chip">Following</Link>
        <Link href="/live" className="chip"><span className="live-dot on" /> Live</Link>
        <Link href="/images?collection=Fashion" className="chip">Fashion</Link>
        <Link href="/images?collection=Commercial" className="chip">Commercial</Link>
        <Link href="/images?collection=Sports" className="chip">Sports</Link>
      </div>

      <div className="home-head">
        <div>
          <h1>Recommended</h1>
          <p className="muted small">Latest uploads from GOD'S PORTFOLIO</p>
        </div>
        <div className="home-sort" role="tablist" aria-label="Sort long videos">
          {HOME_SORTS.map((option) => (
            <button
              key={option.key}
              type="button"
              role="tab"
              aria-selected={sort === option.key}
              className={cx("chip", sort === option.key && "active")}
              onClick={() => setSort(option.key)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {/* Shorts are intentionally excluded: type=VIDEO,DOCUMENTARY + docLength=LONG. */}
      <InfiniteGrid base={`${LONG_FEED}&sort=${sort}`} empty="No long videos published yet." />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Section pages                                                              */
/* -------------------------------------------------------------------------- */

export function SectionListPage({
  type,
  title,
  subtitle,
  documentary,
}: {
  type: MediaType;
  title: string;
  subtitle: string;
  documentary?: boolean;
}) {
  const [sort, setSort] = useState("newest");
  const params = new URLSearchParams({ type, limit: "12", sort });
  if (documentary) params.set("docLength", "LONG");
  const base = params.toString();

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">{typeLabel(type)}</span>
          <h1>{title}</h1>
        </div>
        <div className="head-tools">
          <select value={sort} onChange={(event) => setSort(event.target.value)} aria-label="Sort productions">
            <option value="newest">Newest first</option>
            <option value="popular">Most viewed</option>
            <option value="oldest">Oldest first</option>
            <option value="title">Title A–Z</option>
          </select>
        </div>
      </header>
      <InfiniteGrid base={base} empty={`No ${title.toLowerCase()} have been published yet.`} />
    </div>
  );
}

export function VideosPage() {
  const [sort, setSort] = useState("newest");
  const base = `type=VIDEO,DOCUMENTARY&docLength=LONG&limit=18&sort=${sort}`;
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">Long form</span>
          <h1>Long videos</h1>
        </div>
        <div className="head-tools">
          <select value={sort} onChange={(event) => setSort(event.target.value)} aria-label="Sort videos">
            <option value="newest">Newest first</option>
            <option value="popular">Most viewed</option>
            <option value="oldest">Oldest first</option>
            <option value="title">Title A–Z</option>
          </select>
        </div>
      </header>
      <InfiniteGrid base={base} empty="No long videos published yet." />
    </div>
  );
}

export function ShortsPage() {
  return <ShortsFeed scope="ALL" title="Shorts" />;
}

export function FollowingPage() {
  const following = useFollowing();
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">Subscriptions</span>
          <h1>Following</h1>
        </div>
        <div className="head-tools"><FollowButton /></div>
      </header>
      <div className="follow-channel">
        <span className="owner-avatar large"><span>G</span></span>
        <div>
          <strong>GOD'S PORTFOLIO</strong>
          <p className="muted small">Ishimwe Fabrice · {following ? "Following" : "Not following"}</p>
        </div>
      </div>
      {following ? (
        <InfiniteGrid base={LONG_FEED} empty="No long videos published yet." />
      ) : (
        <EmptyState
          title="Follow GOD'S PORTFOLIO"
          body="New long videos and shorts will appear here."
          action={<FollowButton />}
        />
      )}
    </div>
  );
}

export function SearchPage() {
  const params = useSearchParams();
  const router = useRouter();
  const q = params.get("q") || "";
  const [term, setTerm] = useState(q);
  const [type, setType] = useState("ALL");
  const [sort, setSort] = useState("newest");
  const [category, setCategory] = useState("ALL");
  const [categories, setCategories] = useState<Array<{ category: string; count: number }>>([]);

  useEffect(() => setTerm(q), [q]);
  useEffect(() => {
    api<{ categories: Array<{ category: string; count: number }> }>("/api/categories")
      .then((data) => setCategories(data.categories))
      .catch(() => undefined);
  }, []);

  const query = new URLSearchParams({ limit: "24", sort });
  if (q) query.set("q", q);
  if (type !== "ALL") query.set("type", type);
  if (category !== "ALL") query.set("category", category);
  const base = query.toString();
  const canSearch = Boolean(q || type !== "ALL" || category !== "ALL");

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">Search & discovery</span>
          <h1>{q ? `Results for “${q}”` : "Search GOD'S PORTFOLIO"}</h1>
        </div>
      </header>

      <form
        className="search-wide"
        onSubmit={(event) => {
          event.preventDefault();
          router.push(term.trim() ? `/search?q=${encodeURIComponent(term.trim())}` : "/search");
        }}
      >
        <input value={term} onChange={(event) => setTerm(event.target.value)} placeholder="Search productions…" aria-label="Search productions" />
        <button type="submit" className="btn btn-neon"><Icon name="search" size={16} /> Search</button>
      </form>

      <div className="filter-row">
        <select value={type} onChange={(event) => setType(event.target.value)} aria-label="Filter by type">
          <option value="ALL">All types</option>
          <option value="VIDEO">Videos</option>
          <option value="DOCUMENTARY">Documentaries</option>
          <option value="HIGHLIGHT">Highlights</option>
          <option value="IMAGE">Images</option>
          <option value="AUDIO">Audio</option>
        </select>
        <select value={category} onChange={(event) => setCategory(event.target.value)} aria-label="Filter by category">
          <option value="ALL">All categories</option>
          {categories.map((row) => <option key={row.category} value={row.category}>{row.category} ({row.count})</option>)}
        </select>
        <select value={sort} onChange={(event) => setSort(event.target.value)} aria-label="Sort results">
          <option value="newest">Newest first</option>
          <option value="popular">Most viewed</option>
          <option value="title">Title A–Z</option>
          <option value="oldest">Oldest first</option>
        </select>
      </div>

      {canSearch ? (
        <InfiniteGrid base={base} empty="No published production matches those filters." />
      ) : (
        <EmptyState title="Start with a word or a filter" />
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Likes, share, download, comments                                           */
/* -------------------------------------------------------------------------- */

const FOLLOW_KEY = "gad-following";

function readFollowing(): boolean {
  try {
    return window.localStorage.getItem(FOLLOW_KEY) === "1";
  } catch {
    return false;
  }
}

export function useFollowing(): boolean {
  const [following, setFollowing] = useState(false);
  useEffect(() => {
    const sync = () => setFollowing(readFollowing());
    sync();
    window.addEventListener("gad-follow", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("gad-follow", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  return following;
}

export function FollowButton({ compact = false }: { compact?: boolean }) {
  const { toast } = useApp();
  const [following, setFollowing] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setFollowing(readFollowing());
    setReady(true);
    const sync = () => setFollowing(readFollowing());
    window.addEventListener("gad-follow", sync);
    return () => window.removeEventListener("gad-follow", sync);
  }, []);

  const toggle = () => {
    const next = !following;
    try {
      window.localStorage.setItem(FOLLOW_KEY, next ? "1" : "0");
    } catch {
      // Storage can be unavailable in private mode; keep the session state.
    }
    setFollowing(next);
    window.dispatchEvent(new Event("gad-follow"));
    toast(next ? "Following GOD'S PORTFOLIO." : "Unfollowed GOD'S PORTFOLIO.", next ? "success" : "info");
  };

  return (
    <button
      type="button"
      className={cx("action-btn follow-btn", following && "active")}
      onClick={toggle}
      disabled={!ready}
      aria-pressed={following}
      aria-label={following ? "Following GOD'S PORTFOLIO" : "Follow GOD'S PORTFOLIO"}
      title={following ? "Following GOD'S PORTFOLIO" : "Follow GOD'S PORTFOLIO"}
    >
      <Icon name={following ? "check" : "plus"} size={compact ? 16 : 18} />
      {!compact && <span>{following ? "Following" : "Follow"}</span>}
    </button>
  );
}

export function LikeButton({ production, initialLiked = false, showCount = true }: { production: Item; initialLiked?: boolean; showCount?: boolean }) {
  const { user, toast } = useApp();
  const [liked, setLiked] = useState(initialLiked);
  const [count, setCount] = useState(production.likeCount);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setLiked(initialLiked);
    setCount(production.likeCount);
  }, [initialLiked, production.likeCount]);

  const toggle = async () => {
    if (!user) {
      toast("Sign in to like productions.", "info");
      return;
    }
    if (busy) return;
    setBusy(true);
    const next = !liked;
    setLiked(next);
    setCount((value) => Math.max(0, value + (next ? 1 : -1)));
    try {
      const result = await api<{ liked: boolean; likeCount: number }>("/api/like", {
        method: "POST",
        body: JSON.stringify({ productionId: production.id }),
      });
      setLiked(result.liked);
      setCount(result.likeCount);
    } catch (caught) {
      setLiked(!next);
      setCount(production.likeCount);
      toast(caught instanceof Error ? caught.message : "Could not update like.", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <button type="button" className={cx("action-btn", liked && "liked")} onClick={toggle} aria-pressed={liked} disabled={busy}>
      <Icon name="heart" size={18} />
      {showCount && <span>{fmtCount(count)}</span>}
    </button>
  );
}

export function ShareButton({ production, label = true }: { production: Item; label?: boolean }) {
  const { toast } = useApp();
  const share = async () => {
    const url = `${window.location.origin}/watch/${production.id}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: production.title, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      toast("Link copied to clipboard.", "success");
    } catch {
      toast("Could not share this production.", "error");
    }
  };
  return (
    <button type="button" className="action-btn" onClick={share} aria-label="Share" title="Share">
      <Icon name="share" size={18} />{label && <span>Share</span>}
    </button>
  );
}

const SAVED_PHOTOS_KEY = "gad-saved-photos";

function readSavedPhotos(): Set<string> {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(SAVED_PHOTOS_KEY) || "[]") as unknown;
    return new Set(Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === "string") : []);
  } catch {
    return new Set();
  }
}

export function SaveButton({ production }: { production: Item }) {
  const { toast } = useApp();
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setSaved(readSavedPhotos().has(production.id));
  }, [production.id]);

  const toggle = () => {
    const current = readSavedPhotos();
    const next = !current.has(production.id);
    if (next) current.add(production.id);
    else current.delete(production.id);
    try {
      window.localStorage.setItem(SAVED_PHOTOS_KEY, JSON.stringify([...current]));
    } catch {
      // Private mode can reject storage; keep the visible state for this view.
    }
    setSaved(next);
    toast(next ? "Saved to your library." : "Removed from your library.", next ? "success" : "info");
  };

  return (
    <button
      type="button"
      className={cx("action-btn", saved && "liked")}
      onClick={toggle}
      aria-pressed={saved}
      aria-label={saved ? "Remove from saved" : "Save"}
      title={saved ? "Remove from saved" : "Save"}
    >
      <Icon name="star" size={18} />
    </button>
  );
}

export function DownloadDialog({ production, onClose }: { production: Item; onClose: () => void }) {
  const { user, toast } = useApp();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState("");

  const submit = async () => {
    if (!user) return;
    setBusy(true);
    setError("");
    try {
      const result = await api<{ request: { status: string } }>("/api/downloads/request", {
        method: "POST",
        body: JSON.stringify({ productionId: production.id, email: user.email, note }),
      });
      setStatus(result.request.status);
      toast("Download request sent to the owner.", "success");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not send the request.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Request download"
      subtitle={`“${production.title}”`}
      onClose={onClose}
      footer={<button type="button" className="btn" onClick={onClose}>Close</button>}
    >
      {!production.downloadAllowed ? (
        <p className="notice-text">Downloads are currently disabled for this production by the owner.</p>
      ) : status ? (
        <div className="stack">
          <div className="success-box"><Icon name="check" /> Request received.</div>
          <p className="muted">
            Status: <strong>{status}</strong>.
          </p>
          <Link href="/library" className="btn">Open Library</Link>
        </div>
      ) : !user ? (
        <div className="stack">
          <p>Sign in to request this download.</p>
          <Link href={`/login?next=/watch/${production.id}`} className="btn btn-neon">Sign in</Link>
        </div>
      ) : (
        <div className="stack">
          <label className="field">
            <span>Account email</span>
            <input value={user.email} readOnly />
          </label>
          <label className="field">
            <span>Message to the owner (optional)</span>
            <textarea rows={3} value={note} maxLength={500} onChange={(event) => setNote(event.target.value)} placeholder="How will you use this production?" />
          </label>
          {error && <p className="form-error">{error}</p>}
          <button type="button" className="btn btn-neon" onClick={submit} disabled={busy}>
            {busy ? "Sending…" : "Send request"}
          </button>
        </div>
      )}
    </Modal>
  );
}

export function CommentsPanel({ productionId, compact }: { productionId: string; compact?: boolean }) {
  const { user, toast } = useApp();
  const [items, setItems] = useState<CommentItem[]>([]);
  const [body, setBody] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api<{ items: CommentItem[] }>(`/api/comments?productionId=${encodeURIComponent(productionId)}`);
      setItems(data.items);
    } catch {
      setError("Could not load comments.");
    } finally {
      setLoading(false);
    }
  }, [productionId]);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!body.trim()) return;
    setBusy(true);
    setError("");
    try {
      const data = await api<{ comment: CommentItem }>("/api/comments", {
        method: "POST",
        body: JSON.stringify({ productionId, body }),
      });
      setItems((previous) => [data.comment, ...previous]);
      setBody("");
      toast("Comment posted.", "success");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not post comment.");
    } finally {
      setBusy(false);
    }
  };

  const hide = async (id: string) => {
    try {
      await api(`/api/comments?id=${encodeURIComponent(id)}&action=hide`, { method: "DELETE" });
      setItems((previous) => previous.filter((item) => item.id !== id));
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not moderate comment.", "error");
    }
  };

  return (
    <section className={cx("comments", compact && "compact")}>
      <div className="section-head small">
        <h3>Comments <span className="muted">({items.length})</span></h3>
      </div>
      {user ? (
        <form className="comment-form" onSubmit={submit}>
          <textarea value={body} onChange={(event) => setBody(event.target.value)} rows={2} maxLength={2000} placeholder="Add a comment…" aria-label="Write a comment" />
          <button type="submit" className="btn btn-neon" disabled={busy || body.trim().length < 2}>{busy ? "Posting…" : "Comment"}</button>
        </form>
      ) : (
        <p className="comment-login">
          Sign in to comment. <Link href="/login">Sign in</Link>
        </p>
      )}
      {error && <p className="form-error">{error}</p>}
      {loading && <p className="muted small">Loading comments…</p>}
      {!loading && items.length === 0 && <p className="muted small">No comments yet.</p>}
      <div className="comment-list">
        {items.map((item) => (
          <article key={item.id} className="comment">
            <span className="owner-avatar small">{(item.user.name || "V").slice(0, 1).toUpperCase()}</span>
            <div>
              <div className="comment-head">
                <strong>{item.user.name || "Viewer"}</strong>
                <small>{fmtDateTime(item.createdAt)}</small>
                {user?.role === "OWNER" && (
                  <button type="button" className="link-btn danger" onClick={() => hide(item.id)}>Hide</button>
                )}
              </div>
              <p>{item.body}</p>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Watch page                                                                 */
/* -------------------------------------------------------------------------- */

function VideoPlayer({ production }: { production: Detail }) {
  const { toast } = useApp();
  const parts = production.parts.filter((part) => part.mediaUrl);
  const [partIndex, setPartIndex] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(production.duration || 0);
  const [paused, setPaused] = useState(true);
  const [muted, setMuted] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const playerRef = useRef<HTMLDivElement>(null);
  const tracked = useRef(false);
  const current = parts[partIndex];
  const src = current?.mediaUrl || production.mediaUrl || "";
  const poster = current?.thumbnailUrl || production.thumbnailUrl || undefined;

  const trackView = () => {
    if (tracked.current) return;
    tracked.current = true;
    void api("/api/events", { method: "POST", body: JSON.stringify({ kind: "view", productionId: production.id }) }).catch(() => undefined);
  };

  useEffect(() => {
    tracked.current = false;
    setPartIndex(0);
    setTime(0);
  }, [production.id]);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) void video.play().catch(() => undefined);
    else video.pause();
  }, []);

  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setMuted(video.muted);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const player = playerRef.current;
    if (!player) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await player.requestFullscreen();
    } catch {
      toast("Full screen is not available here.", "info");
    }
  }, [toast]);

  const togglePip = useCallback(async () => {
    const video = videoRef.current;
    if (!video) return;
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else if (document.pictureInPictureEnabled) await video.requestPictureInPicture();
      else toast("Picture-in-picture is not supported here.", "info");
    } catch {
      toast("Picture-in-picture is unavailable.", "error");
    }
  }, [toast]);

  const seek = (seconds: number) => {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = seconds;
    void video.play().catch(() => undefined);
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (["INPUT", "TEXTAREA", "SELECT", "BUTTON"].includes(target.tagName) || target.isContentEditable)) return;
      const video = videoRef.current;
      if (!video) return;
      switch (event.key.toLowerCase()) {
        case " ":
        case "k":
          event.preventDefault();
          togglePlay();
          break;
        case "arrowleft":
        case "j":
          event.preventDefault();
          video.currentTime = Math.max(0, video.currentTime - 5);
          break;
        case "arrowright":
        case "l":
          event.preventDefault();
          video.currentTime = Math.min(video.duration || video.currentTime + 5, video.currentTime + 5);
          break;
        case "arrowup":
          event.preventDefault();
          video.volume = Math.min(1, video.volume + 0.1);
          break;
        case "arrowdown":
          event.preventDefault();
          video.volume = Math.max(0, video.volume - 0.1);
          break;
        case "m":
          event.preventDefault();
          toggleMute();
          break;
        case "f":
          event.preventDefault();
          void toggleFullscreen();
          break;
        case "p":
          event.preventDefault();
          void togglePip();
          break;
        default:
          break;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [togglePlay, toggleMute, toggleFullscreen, togglePip]);

  return (
    <div className="player-wrap" tabIndex={0} aria-label="Video player">
      <div className="player" ref={playerRef}>
        {src ? (
          <video
            key={src}
            ref={videoRef}
            controls
            playsInline
            preload="metadata"
            poster={poster}
            onPlay={() => { setPaused(false); trackView(); }}
            onPause={() => setPaused(true)}
            onVolumeChange={(event) => setMuted(event.currentTarget.muted)}
            onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
            onLoadedMetadata={(event) => {
              setDuration(event.currentTarget.duration || production.duration || 0);
              event.currentTarget.playbackRate = speed;
            }}
          >
            <source src={src} />
            {production.captionsUrl && <track kind="captions" src={production.captionsUrl} srcLang="en" label="English" default />}
            Your browser does not support video playback.
          </video>
        ) : (
          <div className="player-placeholder">
            <Icon name="video" size={36} />
            <p>No video file has been attached to this production yet.</p>
          </div>
        )}
      </div>

      <div className="player-tools">
        <div className="player-tools-left">
          <button type="button" className="action-btn" onClick={togglePlay} aria-label={paused ? "Play" : "Pause"}>
            <Icon name={paused ? "play" : "pause"} size={16} />
          </button>
          <button type="button" className="action-btn" onClick={toggleMute} aria-label={muted ? "Unmute" : "Mute"}>
            <Icon name={muted ? "audio" : "volume"} size={16} />
          </button>
          <button type="button" className="action-btn" onClick={() => void togglePip()} aria-label="Picture in picture">
            <Icon name="video" size={16} /> PiP
          </button>
          <button type="button" className="action-btn" onClick={() => void toggleFullscreen()} aria-label="Full screen">
            <Icon name="eye" size={16} /> Full screen
          </button>
          {parts.length > 1 && (
            <label className="inline-field">
              <span>Part</span>
              <select value={partIndex} onChange={(event) => setPartIndex(Number(event.target.value))}>
                {parts.map((part, index) => <option key={part.id} value={index}>{index + 1}. {part.title}</option>)}
              </select>
            </label>
          )}
          <label className="inline-field">
            <span>Speed</span>
            <select
              value={speed}
              onChange={(event) => {
                const value = Number(event.target.value);
                setSpeed(value);
                if (videoRef.current) videoRef.current.playbackRate = value;
              }}
            >
              {[0.5, 0.75, 1, 1.25, 1.5, 2].map((value) => <option key={value} value={value}>{value}×</option>)}
            </select>
          </label>
          <span className="badge">Quality: source</span>
          {production.captionsUrl && <span className="badge">Captions</span>}
        </div>
        <span className="muted small">{formatTime(time)} / {formatTime(duration)}</span>
      </div>

      {parts.length > 1 && (
        <div id="watch-parts" className="parts-list watch-anchor">
          <h3>Parts</h3>
          {parts.map((part, index) => (
            <button key={part.id} type="button" className={cx("part-row", index === partIndex && "active")} onClick={() => { setPartIndex(index); setTime(0); }}>
              <span className="part-number">{index + 1}</span>
              <span>
                <strong>{part.title}</strong>
                {part.description && <small>{part.description}</small>}
              </span>
              {part.duration ? <span className="muted small">{fmtDuration(part.duration)}</span> : null}
            </button>
          ))}
        </div>
      )}

      {production.chapters.length > 0 && (
        <div id="watch-chapters" className="chapters watch-anchor">
          <h3>Chapters</h3>
          <div className="chapter-list">
            {production.chapters.map((chapter) => (
              <button key={chapter.id} type="button" className="chapter" onClick={() => seek(chapter.startSeconds)}>
                <span>{formatTime(chapter.startSeconds)}</span>
                <strong>{chapter.title}</strong>
              </button>
            ))}
          </div>
        </div>
      )}

      {src.endsWith(".m3u8") && (
        <p className="notice-text small">HLS stream</p>
      )}
      {!production.chapters.length && !parts.length && (
        <button type="button" className="link-btn" onClick={() => toast("This production has no chapters or extra parts.", "info")}>
          Chapter and parts information
        </button>
      )}
    </div>
  );
}

export function WatchPage({ id }: { id: string }) {
  const { data, loading, error, reload } = useApiData<{
    production: Detail;
    liked: boolean;
    downloadRequest: { status: string } | null;
    related: Item[];
  }>(`/api/content/${encodeURIComponent(id)}`);
  const { user } = useApp();
  const [downloadOpen, setDownloadOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [activeJump, setActiveJump] = useState("watch-overview");

  if (loading) return <div className="page"><Loading label="Loading production…" /></div>;
  if (error || !data) return <div className="page"><ErrorState message={error || "Production not found."} retry={reload} /></div>;
  const production = data.production;
  const section =
    production.type === "DOCUMENTARY"
      ? { href: "/documentaries", label: "Documentaries" }
      : production.type === "HIGHLIGHT"
        ? { href: "/highlights", label: "Highlights" }
        : production.type === "IMAGE"
          ? { href: "/images", label: "Photography" }
          : production.type === "AUDIO"
            ? { href: "/audio", label: "Audio" }
            : { href: "/videos", label: "Videos" };
  const description = production.description || "No description has been added.";
  const longDescription = description.length > 180;
  const playableParts = production.parts.filter((part) => part.mediaUrl).length;
  const jumps = [
    { id: "watch-overview", label: "Overview" },
    ...(production.chapters.length > 0 ? [{ id: "watch-chapters", label: `Chapters ${production.chapters.length}` }] : []),
    ...(playableParts > 1 ? [{ id: "watch-parts", label: `Parts ${playableParts}` }] : []),
    { id: "watch-comments", label: "Comments" },
  ];
  const jumpTo = (target: string) => {
    setActiveJump(target);
    document.getElementById(target)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="page watch-page">
      <div className="watch-topline">
        <nav className="watch-crumbs" aria-label="Breadcrumb">
          <Link href="/">Home</Link>
          <span aria-hidden="true">/</span>
          <Link href={section.href}>{section.label}</Link>
          <span aria-hidden="true">/</span>
          <span className="current">{production.title}</span>
        </nav>
        <span className="watch-status">
          <Icon name={production.status === "PUBLISHED" ? "check" : "eye"} size={13} />
          {production.status === "PUBLISHED" ? "Published" : production.status.toLowerCase()}
        </span>
      </div>

      <div className="watch-layout">
        <div className="watch-main">
          {["VIDEO", "DOCUMENTARY", "HIGHLIGHT"].includes(production.type) ? (
            <VideoPlayer production={production} />
          ) : production.type === "IMAGE" ? (
            <div className="watch-image">
              {production.mediaUrl || production.thumbnailUrl ? (
                <img src={production.mediaUrl || production.thumbnailUrl || ""} alt={production.title} />
              ) : (
                <div className="player-placeholder"><Icon name="image" size={36} /><p>No image file attached.</p></div>
              )}
            </div>
          ) : (
            <div className="watch-audio">
              <div className="watch-audio-cover">
                {production.thumbnailUrl ? <img src={production.thumbnailUrl} alt="" /> : <Icon name="music" size={48} />}
              </div>
              <div>
                <h2>{production.title}</h2>
                <p className="muted">{production.artist || "GOD'S PORTFOLIO"} · {fmtDuration(production.duration)}</p>
                <audio controls src={production.mediaUrl || undefined} onPlay={() => void api("/api/events", { method: "POST", body: JSON.stringify({ kind: "audio", productionId: production.id }) }).catch(() => undefined)} />
              </div>
            </div>
          )}

          <header className="watch-head">
            <div className="watch-title-row">
              <div className="watch-title-copy">
                <div className="watch-kicker">
                  <span className="category-chip">{production.category}</span>
                  <span className="badge">{typeLabel(production.type)}</span>
                </div>
                <h1>{production.title}</h1>
                <div className="watch-meta">
                  <span>{fmtCount(production.viewCount)} views</span>
                  <span aria-hidden="true">•</span>
                  <span>{fmtDate(production.publishedAt)}</span>
                  {production.duration ? <><span aria-hidden="true">•</span><span>{fmtDuration(production.duration)}</span></> : null}
                </div>
              </div>
              <div className="watch-actions">
                <LikeButton production={production as Item} initialLiked={data.liked} />
                <ShareButton production={production as Item} />
                {production.downloadAllowed && (
                  <button type="button" className="action-btn" onClick={() => setDownloadOpen(true)}><Icon name="download" size={18} /> Download</button>
                )}
                <button type="button" className="action-btn" onClick={() => setInfoOpen((value) => !value)}><Icon name="image" size={18} /> Info</button>
                {user?.role === "OWNER" && <Link href="/studio/content" className="action-btn"><Icon name="edit" size={18} /> Edit</Link>}
              </div>
            </div>

            <div className="watch-channel">
              <span className="owner-avatar watch-avatar"><span>G</span></span>
              <div className="watch-channel-copy">
                <strong>GOD'S PORTFOLIO</strong>
                <p className="muted small">Ishimwe Fabrice</p>
              </div>
              <div className="watch-channel-actions">
                <FollowButton />
                <Link href="/portfolio" className="btn">Portfolio</Link>
              </div>
            </div>
          </header>

          <div className="watch-jump" role="tablist" aria-label="Production sections">
            {jumps.map((jump) => (
              <button
                key={jump.id}
                type="button"
                role="tab"
                aria-selected={activeJump === jump.id}
                className={cx("filter-pill", activeJump === jump.id && "active")}
                onClick={() => jumpTo(jump.id)}
              >
                {jump.label}
              </button>
            ))}
          </div>

          <div id="watch-overview" className="description-card watch-anchor">
            <div className="description-head">
              <h2>Description</h2>
            </div>
            <p className={cx("description-text", longDescription && !expanded && "clamped")}>{description}</p>
            {longDescription && (
              <button type="button" className="link-btn" onClick={() => setExpanded((value) => !value)}>
                {expanded ? "Show less" : "Show more"}
              </button>
            )}
            {data.downloadRequest && (
              <p className="muted small">Your download request status: <strong>{data.downloadRequest.status}</strong> · <Link href="/library">View in Library</Link></p>
            )}
          </div>

          <div id="watch-comments" className="watch-anchor">
            <CommentsPanel productionId={production.id} />
          </div>
        </div>

        <aside className="watch-side">
          <div className="watch-side-head">
            <h2><Icon name="play" size={16} /> Up next</h2>
            <span className="muted small">{data.related.length} related</span>
          </div>
          <div className="watch-upnext">
            {data.related.length === 0 && <p className="muted small">No related published productions yet.</p>}
            {data.related.slice(0, 8).map((item) => <ProductionRow key={item.id} item={item as Item} />)}
          </div>

          <div className="side-card watch-about">
            <h3>Explore</h3>
            <div className="watch-about-links">
              <Link href="/highlights">Highlights</Link>
              <Link href="/images">Photography</Link>
              <Link href="/audio">Audio</Link>
              <Link href="/portfolio">Portfolio</Link>
            </div>
          </div>
        </aside>
      </div>

      {infoOpen && (
        <Modal title="Production information" onClose={() => setInfoOpen(false)} footer={<button className="btn" onClick={() => setInfoOpen(false)}>Close</button>}>
          <dl className="info-list">
            <div><dt>Title</dt><dd>{production.title}</dd></div>
            <div><dt>Type</dt><dd>{typeLabel(production.type)}</dd></div>
            <div><dt>Category</dt><dd>{production.category}</dd></div>
            <div><dt>Published</dt><dd>{fmtDate(production.publishedAt)}</dd></div>
            <div><dt>Duration</dt><dd>{fmtDuration(production.duration) || "Not set"}</dd></div>
            <div><dt>Views</dt><dd>{production.viewCount}</dd></div>
            <div><dt>Likes</dt><dd>{production.likeCount}</dd></div>
            <div><dt>Downloads</dt><dd>{production.downloadAllowed ? "By owner approval" : "Disabled"}</dd></div>
            <div><dt>Parts</dt><dd>{production.parts.length}</dd></div>
            <div><dt>Chapters</dt><dd>{production.chapters.length}</dd></div>
          </dl>
        </Modal>
      )}
      {downloadOpen && <DownloadDialog production={production as Item} onClose={() => setDownloadOpen(false)} />}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Shorts                                                                     */
/* -------------------------------------------------------------------------- */

function ShortItem({ production, index, active, onActive }: { production: Item; index: number; active: boolean; onActive: (index: number) => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  const articleRef = useRef<HTMLElement | null>(null);
  const [muted, setMuted] = useState(true);
  const [paused, setPaused] = useState(true);
  const [progress, setProgress] = useState(0);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [downloadOpen, setDownloadOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const item = production;
  const tag = (item.category || "GOD'S").replace(/[^a-zA-Z0-9]+/g, "");

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    video.muted = muted;
  }, [muted]);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    if (active) {
      video.currentTime = 0;
      setProgress(0);
      void video.play().then(() => setPaused(false)).catch(() => setPaused(true));
    } else {
      video.pause();
    }
  }, [active]);

  useEffect(() => {
    const element = articleRef.current;
    if (!element) return;
    const observer = new IntersectionObserver((entries) => {
      const entry = entries[0];
      if (entry.isIntersecting && entry.intersectionRatio >= 0.6) onActive(index);
    }, { threshold: [0.2, 0.6, 0.9] });
    observer.observe(element);
    return () => observer.disconnect();
  }, [index, onActive]);

  const togglePlay = () => {
    const video = ref.current;
    if (!video) return;
    if (video.paused) {
      void video.play().then(() => setPaused(false)).catch(() => undefined);
    } else {
      video.pause();
      setPaused(true);
    }
  };

  return (
    <article className={cx("short", active && "active")} ref={articleRef} aria-label={item.title}>
      <div className="short-inner">
        {item.mediaUrl ? (
          <video
            ref={ref}
            src={item.mediaUrl}
            poster={item.thumbnailUrl || undefined}
            loop
            playsInline
            muted={muted}
            preload="metadata"
            onClick={togglePlay}
            onPlay={() => setPaused(false)}
            onPause={() => setPaused(true)}
            onTimeUpdate={(event) => {
              const video = event.currentTarget;
              if (video.duration > 0) setProgress((video.currentTime / video.duration) * 100);
            }}
          />
        ) : (
          <div className="short-placeholder"><Icon name="highlights" size={40} /><p>Video unavailable.</p></div>
        )}

        <div className="short-shade" />

        {paused && active && (
          <button type="button" className="short-play" onClick={togglePlay} aria-label="Play short">
            <Icon name="play" size={30} />
          </button>
        )}

        <div className="short-top">
          <span className="short-index">{index + 1}</span>
          <button type="button" className="short-sound" onClick={() => setMuted((value) => !value)} aria-label={muted ? "Unmute" : "Mute"}>
            <Icon name={muted ? "audio" : "volume"} size={17} />
            {muted ? "Sound off" : "Sound on"}
          </button>
        </div>

        <div className="short-rail">
          <LikeButton production={item} />
          <button type="button" className="action-btn" onClick={() => setCommentsOpen(true)} aria-label="Comments">
            <Icon name="comment" size={18} /><span>{fmtCount(item.commentCount)}</span>
          </button>
          <ShareButton production={item} label={false} />
          <FollowButton compact />
          {item.downloadAllowed && <button type="button" className="action-btn" onClick={() => setDownloadOpen(true)} aria-label="Download"><Icon name="download" size={18} /></button>}
          <button type="button" className="action-btn" onClick={() => setInfoOpen((value) => !value)} aria-label="Information"><Icon name="image" size={18} /></button>
        </div>

        <div className="short-info">
          <Link href="/following" className="short-owner"><span className="owner-avatar"><span>G</span></span> GOD'S PORTFOLIO</Link>
          <h2>{item.title}</h2>
          <p>{item.description || item.category}</p>
          <div className="short-tags">
            <span>#{tag || "GOD"}</span>
            <span>{fmtCount(item.viewCount)} views</span>
          </div>
        </div>

        {infoOpen && (
          <div className="short-info-panel">
            <h3>{item.title}</h3>
            <p>{item.description || "No description."}</p>
            <p className="muted small">{fmtDate(item.publishedAt)} · {fmtCount(item.viewCount)} views · {typeLabel(item.type)}</p>
            <button type="button" className="link-btn" onClick={() => setInfoOpen(false)}>Hide</button>
          </div>
        )}

        <div className="short-progress" aria-hidden="true"><span style={{ width: `${Math.min(100, Math.max(0, progress))}%` }} /></div>
      </div>

      {commentsOpen && (
        <Modal title="Comments" subtitle={item.title} onClose={() => setCommentsOpen(false)}>
          <CommentsPanel productionId={item.id} compact />
        </Modal>
      )}
      {downloadOpen && <DownloadDialog production={item} onClose={() => setDownloadOpen(false)} />}
    </article>
  );
}

function ShortsFeed({ scope, title }: { scope: "ALL" | "HIGHLIGHT"; title: string }) {
  const base = scope === "HIGHLIGHT" ? "type=HIGHLIGHT&limit=8&sort=newest" : "shorts=1&limit=8&sort=newest";
  const { items, loading, error, done, load } = useInfiniteFeed(base);
  const [active, setActive] = useState(0);
  const activate = useCallback((index: number) => setActive(index), []);
  const sentinel = useSentinel(load, !done);

  useEffect(() => {
    if (active >= items.length) setActive(Math.max(0, items.length - 1));
  }, [active, items.length]);

  return (
    <div className="shorts-page shorts-immersive">
      <div className="shorts-head">
        <span className="eyebrow"><span className="live-dot on" /> {title}</span>
        <span className="shorts-counter">
          {items.length > 0 ? `${Math.min(active + 1, items.length)} / ${items.length}${done ? "" : "+"}` : ""}
        </span>
      </div>

      <div className="shorts-feed" role="feed" aria-label={title}>
        {items.map((item, index) => (
          <ShortItem key={item.id} production={item} index={index} active={index === active} onActive={activate} />
        ))}
        <div ref={sentinel} className="shorts-sentinel">
          {loading && <Loading label="Loading shorts…" />}
          {error && !items.length && <ErrorState message={error} retry={load} />}
          {done && items.length > 0 && <p className="muted small">End of feed</p>}
          {!loading && !done && items.length > 0 && <button type="button" className="btn" onClick={load}>More shorts</button>}
        </div>
      </div>

      {!loading && !error && items.length === 0 && (
        <div className="shorts-empty"><EmptyState title="No shorts published yet." /></div>
      )}
    </div>
  );
}

export function HighlightsPage() {
  return <ShortsFeed scope="HIGHLIGHT" title="Highlights" />;
}

/* -------------------------------------------------------------------------- */
/* Gallery                                                                    */
/* -------------------------------------------------------------------------- */

const PHOTO_COLLECTIONS = ["Fashion", "Commercial", "Sports"] as const;

const photoCollection = (item: Item) => {
  const value = (item as Item & { collection?: string | null }).collection;
  // Older photographs without a collection belong to Fashion so the public
  // gallery always has exactly three groups.
  return PHOTO_COLLECTIONS.includes(value as typeof PHOTO_COLLECTIONS[number]) ? String(value) : "Fashion";
};

export function GalleryPage() {
  const searchParams = useSearchParams();
  const requested = searchParams.get("collection") || "";
  const feed = useInfiniteFeed("type=IMAGE&limit=18&sort=newest");
  const sentinel = useSentinel(feed.load, !feed.done);
  const { user, config } = useApp();
  const [collection, setCollection] = useState<string>(PHOTO_COLLECTIONS.includes(requested as typeof PHOTO_COLLECTIONS[number]) ? requested : "ALL");
  const [tab, setTab] = useState<"posts" | "tagged">("posts");
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const [downloadOpen, setDownloadOpen] = useState(false);

  useEffect(() => {
    const value = searchParams.get("collection") || "";
    if (PHOTO_COLLECTIONS.includes(value as typeof PHOTO_COLLECTIONS[number])) setCollection(value);
    setTab(searchParams.get("tab") === "tagged" ? "tagged" : "posts");
  }, [searchParams]);

  const all = feed.items;
  const tagged = useMemo(() => all.filter((item) => /#[\p{L}\d_]+/u.test(item.description || "")), [all]);
  const scoped = tab === "tagged" ? tagged : all;
  const items = collection === "ALL" ? scoped : scoped.filter((item) => photoCollection(item) === collection);
  const open = openIndex !== null ? items[openIndex] : null;
  const openAt = (item: Item) => setOpenIndex(items.findIndex((entry) => entry.id === item.id));
  const handle = ((config.site.name || "GOD'S PORTFOLIO").toLowerCase().replace(/[^a-z0-9]+/g, "") || "godsportfolio");
  const avatar = all.find((item) => item.thumbnailUrl)?.thumbnailUrl || all.find((item) => item.mediaUrl)?.mediaUrl || "";
  const posts = feed.total || all.length;

  useEffect(() => {
    if (openIndex === null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
      event.preventDefault();
      const delta = event.key === "ArrowRight" ? 1 : -1;
      setOpenIndex((value) => (value === null ? null : (value + delta + items.length) % items.length));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openIndex, items.length]);

  const step = (delta: number) => setOpenIndex((value) => (value === null ? null : (value + delta + items.length) % items.length));

  const renderGrid = (list: Item[]) => (
    <div className="ig-grid gallery-grid">
      {list.map((item) => {
        const src = item.thumbnailUrl || item.mediaUrl;
        return (
          <button key={item.id} type="button" className="ig-cell gallery-item" onClick={() => openAt(item)} aria-label={item.title}>
            {src ? (
              <img src={src} alt={item.title} loading="lazy" decoding="async" draggable={false} />
            ) : (
              <span className="ig-cell-empty thumb-fallback"><Icon name="image" size={28} /></span>
            )}
            <span className="ig-cell-overlay gallery-overlay">
              <span><Icon name="heart" size={15} /> {fmtCount(item.likeCount)}</span>
              <span><Icon name="comment" size={15} /> {fmtCount(item.commentCount)}</span>
            </span>
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="page gallery-page">
      <header className="ig-profile">
        <div className="ig-avatar">
          {avatar ? <img src={avatar} alt="" /> : <span>{(config.site.name || "G").slice(0, 1).toUpperCase()}</span>}
        </div>
        <div className="ig-profile-body">
          <div className="ig-profile-row">
            <h1>{handle}</h1>
            <div className="ig-profile-actions">
              {user?.role === "OWNER" ? (
                <>
                  <Link href="/settings" className="btn small">Edit profile</Link>
                  <Link href="/studio/upload" className="btn small btn-neon"><Icon name="upload" size={15} /> New post</Link>
                </>
              ) : (
                <FollowButton />
              )}
            </div>
          </div>
          <div className="ig-stats">
            <span><strong>{posts}</strong> posts</span>
            <span><strong>{PHOTO_COLLECTIONS.length}</strong> collections</span>
            <span><strong>{tagged.length}</strong> tagged</span>
          </div>
          <p className="ig-name">{config.site.ownerName || "Ishimwe Fabrice"}</p>
          <p className="ig-bio">{config.site.tagline || "GOD'S PORTFOLIO"}</p>
        </div>
      </header>

      <nav className="ig-tabs" aria-label="Image sections">
        <button type="button" className={cx(tab === "posts" && "active")} aria-selected={tab === "posts"} onClick={() => { setTab("posts"); setOpenIndex(null); }}>
          <Icon name="image" size={16} /> Posts
        </button>
        <Link href="/shorts" className="ig-tab-link"><Icon name="highlights" size={16} /> Reels</Link>
        <button type="button" className={cx(tab === "tagged" && "active")} aria-selected={tab === "tagged"} onClick={() => { setTab("tagged"); setOpenIndex(null); }}>
          <Icon name="comment" size={16} /> Tagged
        </button>
      </nav>

      <div className="ig-collections filter-row">
        <button type="button" className={cx("chip", collection === "ALL" && "active")} onClick={() => { setCollection("ALL"); setOpenIndex(null); }}>All</button>
        {PHOTO_COLLECTIONS.map((value) => (
          <button key={value} type="button" className={cx("chip", collection === value && "active")} onClick={() => { setCollection(value); setOpenIndex(null); }}>{value}</button>
        ))}
      </div>

      {feed.loading && all.length === 0 && <Loading label="Loading images…" />}
      {feed.error && <ErrorState message={feed.error} retry={feed.load} />}
      {!feed.loading && !feed.error && items.length === 0 && (
        <EmptyState title={tab === "tagged" ? "No tagged posts yet." : "No images published yet."} />
      )}
      {!feed.error && items.length > 0 && renderGrid(items)}

      {!feed.error && tab === "posts" && all.length > 0 && (
        <div ref={sentinel} className="feed-sentinel">
          {feed.loading && <Loading label="Loading more…" />}
          {feed.done && <p className="muted small">End of gallery</p>}
          {!feed.loading && !feed.done && <button type="button" className="btn" onClick={feed.load}>Load more</button>}
        </div>
      )}

      {open && openIndex !== null && (
        <Modal title={open.title} onClose={() => setOpenIndex(null)} wide bare>
          <div className="ig-post">
            <div className="ig-post-media">
              {open.mediaUrl || open.thumbnailUrl ? (
                <img src={open.mediaUrl || open.thumbnailUrl || ""} alt={open.title} />
              ) : (
                <div className="lightbox-empty"><Icon name="image" size={40} /><p className="muted small">No image file attached.</p></div>
              )}
              {items.length > 1 && (
                <>
                  <button type="button" className="ig-nav prev" onClick={() => step(-1)} aria-label="Previous"><Icon name="chevron" size={22} /></button>
                  <button type="button" className="ig-nav next" onClick={() => step(1)} aria-label="Next"><Icon name="chevron" size={22} /></button>
                </>
              )}
            </div>

            <aside className="ig-post-side">
              <header className="ig-post-head">
                <span className="ig-avatar tiny">{avatar ? <img src={avatar} alt="" /> : <span>{(config.site.name || "G").slice(0, 1).toUpperCase()}</span>}</span>
                <div className="ig-post-author">
                  <strong>{handle}</strong>
                  <p>{config.site.ownerName || "Ishimwe Fabrice"}</p>
                </div>
                {user?.role === "OWNER" ? <Link href="/studio/content" className="btn small">Edit</Link> : <FollowButton compact />}
              </header>

              <div className="ig-post-scroll">
                {open.description && (
                  <div className="ig-caption"><strong>{handle}</strong> <span>{open.description}</span></div>
                )}
                <div className="ig-post-meta">
                  <span>{fmtCount(open.likeCount)} likes</span>
                  <span>{fmtCount(open.commentCount)} comments</span>
                  <time dateTime={open.publishedAt || undefined}>{fmtDate(open.publishedAt)}</time>
                </div>
                <CommentsPanel productionId={open.id} compact />
              </div>

              <div className="ig-post-actions">
                <LikeButton production={open} />
                <button type="button" className="action-btn" aria-label="Comment" title="Comment" onClick={() => document.querySelector<HTMLTextAreaElement>(".ig-post .comment-form textarea")?.focus()}><Icon name="comment" size={18} /></button>
                <ShareButton production={open} label={false} />
                <SaveButton production={open} />
                {open.downloadAllowed && (
                  <button type="button" className="action-btn" onClick={() => setDownloadOpen(true)} aria-label="Request download" title="Request download"><Icon name="download" size={18} /></button>
                )}
              </div>
            </aside>
          </div>
        </Modal>
      )}
      {downloadOpen && open && <DownloadDialog production={open} onClose={() => setDownloadOpen(false)} />}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Audio                                                                      */
/* -------------------------------------------------------------------------- */

export function AudioPage() {
  const { data, loading, error, reload } = useApiData<{ items: Item[] }>("/api/content?type=AUDIO&limit=60");
  const { music } = useApp();
  const [download, setDownload] = useState<Item | null>(null);

  useEffect(() => {
    if (data?.items.length) music.setQueue(data.items);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.items.length]);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">Audio</span>
          <h1>Audio productions</h1>
        </div>
      </header>
      {loading && <Loading label="Loading audio…" />}
      {error && <ErrorState message={error} retry={reload} />}
      {!loading && !error && !data?.items.length && <EmptyState title="No audio published yet" />}
      <div className="audio-list">
        {data?.items.map((item) => {
          const active = music.current?.id === item.id;
          return (
            <article key={item.id} className={cx("audio-row", active && "active")}>
              <button type="button" className="audio-play" onClick={() => music.playFromQueue(data.items, item)} aria-label={`Play ${item.title}`}>
                <Icon name={active && music.playing ? "pause" : "play"} />
              </button>
              <span className="audio-cover">{item.thumbnailUrl ? <img src={item.thumbnailUrl} alt="" /> : <Icon name="music" size={20} />}</span>
              <div className="audio-text">
                <strong>{item.title}</strong>
                <small>{item.artist || "GOD'S PORTFOLIO"} · {item.category} · {fmtDuration(item.duration)}</small>
              </div>
              {item.isDefaultTrack && <span className="badge">Portfolio default</span>}
              <LikeButton production={item} />
              {item.downloadAllowed && <button type="button" className="action-btn" onClick={() => setDownload(item)}><Icon name="download" size={18} /></button>}
              <Link href={`/watch/${item.id}`} className="action-btn"><Icon name="eye" size={18} /></Link>
            </article>
          );
        })}
      </div>
      {download && <DownloadDialog production={download} onClose={() => setDownload(null)} />}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Live                                                                       */
/* -------------------------------------------------------------------------- */

type LiveStream = {
  id: string;
  title: string;
  description: string;
  status: "OFFLINE" | "LIVE" | "ENDED";
  playbackUrl: string | null;
  embedUrl: string | null;
  roomName?: string;
  startedAt: string | null;
  endedAt: string | null;
};
type LiveComment = { id: string; name: string; body: string; createdAt: string };

type LiveTokenResponse = {
  token: string;
  serverUrl: string;
  roomName: string;
  identity: string;
  name: string;
  role: "host" | "viewer";
  expiresIn: number;
};

function liveErrorMessage(caught: unknown): string {
  const message = caught instanceof Error ? caught.message : String(caught || "");
  if (/permission|notallowed|not allowed|denied/i.test(message)) {
    return "Camera or microphone permission was blocked. Allow access in your browser and try again.";
  }
  if (/websocket|network|failed to fetch|connection|timeout|unreachable/i.test(message)) {
    return "Could not reach the live video service. Check your internet connection and try again.";
  }
  return message || "The live video could not start.";
}

function LiveKitPlayer({ stream }: { stream: LiveStream }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioHostRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"connecting" | "live" | "reconnecting" | "error">("connecting");
  const [message, setMessage] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [needsGesture, setNeedsGesture] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let room: LiveKit.Room | null = null;
    const audioElements: HTMLMediaElement[] = [];

    const playVideo = () => {
      const element = videoRef.current;
      if (!element) return;
      element.play().catch(() => setNeedsGesture(true));
    };

    async function connect() {
      setStatus("connecting");
      setMessage("");
      setNeedsGesture(false);
      try {
        const token = await api<LiveTokenResponse>("/api/live/token", {
          method: "POST",
          body: JSON.stringify({ streamId: stream.id }),
        });
        if (cancelled) return;
        const { Room, RoomEvent, Track } = await import("livekit-client");
        if (cancelled) return;
        room = new Room({ adaptiveStream: true, dynacast: true });
        room.on(RoomEvent.TrackSubscribed, (track: LiveKit.RemoteTrack) => {
          if (track.kind === Track.Kind.Video) {
            if (videoRef.current) track.attach(videoRef.current);
            playVideo();
          } else if (track.kind === Track.Kind.Audio) {
            const element = track.attach();
            element.autoplay = true;
            audioHostRef.current?.appendChild(element);
            audioElements.push(element);
            element.play().catch(() => setNeedsGesture(true));
          }
        });
        room.on(RoomEvent.TrackUnsubscribed, (track: LiveKit.RemoteTrack) => {
          track.detach().forEach((element) => element.remove());
        });
        room.on(RoomEvent.TrackPublished, () => playVideo());
        room.on(RoomEvent.Reconnecting, () => setStatus("reconnecting"));
        room.on(RoomEvent.Reconnected, () => setStatus("live"));
        room.on(RoomEvent.Disconnected, () => {
          if (!cancelled) {
            setStatus("error");
            setMessage("The broadcast ended or the connection was lost.");
          }
        });
        await room.connect(token.serverUrl, token.token, { autoSubscribe: true });
        if (cancelled) {
          room.disconnect();
          return;
        }
        setStatus("live");
        // Tracks that were already published before this viewer arrived.
        room.remoteParticipants.forEach((participant) => {
          participant.trackPublications.forEach((publication) => {
            const track = publication.track;
            if (!track) return;
            if (track.kind === Track.Kind.Video) {
              if (videoRef.current) track.attach(videoRef.current);
              playVideo();
            } else if (track.kind === Track.Kind.Audio) {
              const element = track.attach();
              element.autoplay = true;
              audioHostRef.current?.appendChild(element);
              audioElements.push(element);
              element.play().catch(() => setNeedsGesture(true));
            }
          });
        });
      } catch (caught) {
        if (cancelled) return;
        setStatus("error");
        setMessage(liveErrorMessage(caught));
      }
    }

    void connect();
    return () => {
      cancelled = true;
      room?.disconnect();
      audioElements.forEach((element) => element.remove());
    };
  }, [stream.id, stream.roomName, attempt]);

  const retry = () => setAttempt((value) => value + 1);
  const playNow = () => {
    setNeedsGesture(false);
    videoRef.current?.play().catch(() => setNeedsGesture(true));
    audioHostRef.current?.querySelectorAll("audio").forEach((element) => {
      (element as HTMLAudioElement).play().catch(() => setNeedsGesture(true));
    });
  };

  return (
    <div className="live-player lk-player">
      <video ref={videoRef} controls playsInline autoPlay className={cx(status === "live" && "is-live")} />
      <div ref={audioHostRef} className="lk-audio" aria-hidden="true" />
      {status === "connecting" && (
        <div className="lk-overlay"><span className="spinner" /><p>Connecting to the live broadcast…</p></div>
      )}
      {status === "reconnecting" && (
        <div className="lk-overlay soft"><span className="live-dot on" /><p>Reconnecting… your place is being held.</p></div>
      )}
      {status === "error" && (
        <div className="lk-overlay error">
          <Icon name="close" size={22} />
          <p>{message}</p>
          <button type="button" className="btn" onClick={retry}>Try again</button>
        </div>
      )}
      {status === "live" && needsGesture && (
        <button type="button" className="btn btn-neon lk-sound" onClick={playNow}>
          <Icon name="audio" size={16} /> Play sound
        </button>
      )}
      <span className={cx("lk-badge", status === "live" && "on")}>
        <span className={cx("live-dot", status === "live" && "on")} />
        {status === "live" ? "Live" : status === "reconnecting" ? "Reconnecting" : status === "error" ? "Offline" : "Connecting"}
      </span>
    </div>
  );
}

function embeddable(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.hostname.includes("youtube.com") && parsed.searchParams.get("v")) return `https://www.youtube.com/embed/${parsed.searchParams.get("v")}`;
    if (parsed.hostname === "youtu.be") return `https://www.youtube.com/embed/${parsed.pathname.slice(1)}`;
    if (parsed.hostname.includes("vimeo.com")) return `https://player.vimeo.com/video/${parsed.pathname.split("/").filter(Boolean)[0]}`;
    if (parsed.pathname.endsWith(".m3u8")) return null;
    return url;
  } catch {
    return null;
  }
}

export function LivePage() {
  const { user, toast, config } = useApp();
  const { data, loading, error, reload } = useApiData<{ streams: LiveStream[]; active: LiveStream | null; comments: LiveComment[] }>("/api/live");
  const [comments, setComments] = useState<LiveComment[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setComments(data?.comments || []);
  }, [data]);

  useEffect(() => {
    if (!data?.active) return;
    const timer = window.setInterval(async () => {
      try {
        const next = await api<{ items: LiveComment[] }>(`/api/live/comments?streamId=${data.active!.id}`);
        setComments(next.items);
      } catch {
        /* keep last */
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [data?.active]);

  const post = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!data?.active || !message.trim()) return;
    setBusy(true);
    try {
      await api("/api/live/comments", { method: "POST", body: JSON.stringify({ liveStreamId: data.active.id, body: message }) });
      setMessage("");
      const next = await api<{ items: LiveComment[] }>(`/api/live/comments?streamId=${data.active.id}`);
      setComments(next.items);
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not send message.", "error");
    } finally {
      setBusy(false);
    }
  };

  const active = data?.active;
  const embed = embeddable(active?.embedUrl || active?.playbackUrl);

  return (
    <div className="page live-page">
      <header className="page-head">
        <div>
          <span className="eyebrow"><span className={cx("live-dot", active && "on")} /> Live</span>
          <h1>{active ? active.title : "Live broadcasts"}</h1>
        </div>
        {user?.role === "OWNER" && <Link href="/studio/live" className="btn btn-neon"><Icon name="live" size={16} /> Open Live Studio</Link>}
      </header>

      {loading && <Loading label="Checking the live channel…" />}
      {error && <ErrorState message={error} retry={reload} />}

      {!loading && !active && (
        <div className="offline-card">
          <span className="offline-orb"><Icon name="live" size={26} /></span>
          <h2>Offline right now</h2>
        </div>
      )}

      {active && (
        <div className="live-layout">
          <div className="live-main">
            <div className="live-player">
              {active.roomName ? (
                <LiveKitPlayer key={`${active.id}-${active.roomName}`} stream={active} />
              ) : embed ? (
                <iframe src={embed} title={active.title} allow="autoplay; fullscreen; picture-in-picture" allowFullScreen />
              ) : active.playbackUrl && /^https?:\/\//i.test(active.playbackUrl) ? (
                <video src={active.playbackUrl} controls autoPlay playsInline />
              ) : (
                <div className="player-placeholder">
                  <Icon name="live" size={36} />
                  <p>Playback unavailable.</p>
                </div>
              )}
            </div>
            <div className="description-card">
              <h2>{active.title}</h2>
              <p className="description-text">{active.description || "No description."}</p>
              <p className="muted small">Started {fmtDateTime(active.startedAt)}</p>
            </div>
          </div>
          <aside className="live-chat">
            <h2>Live chat</h2>
            <div className="chat-list">
              {comments.length === 0 && <p className="muted small">No messages yet.</p>}
              {comments.map((comment) => (
                <div key={comment.id} className="chat-item">
                  <strong>{comment.name}</strong>
                  <p>{comment.body}</p>
                </div>
              ))}
            </div>
            {user ? (
              <form onSubmit={post} className="chat-form">
                <input value={message} onChange={(event) => setMessage(event.target.value)} maxLength={500} placeholder="Write a message…" aria-label="Live chat message" />
                <button type="submit" className="btn btn-neon" disabled={busy || !message.trim()}>Send</button>
              </form>
            ) : (
              <p className="muted small">Sign in to join the chat. <Link href="/login">Sign in</Link></p>
            )}
          </aside>
        </div>
      )}

      {data && data.streams.length > 0 && (
        <section className="section-block">
          <div className="section-head"><h2>Broadcast history</h2></div>
          <div className="history-list">
            {data.streams.map((stream) => (
              <div key={stream.id} className="history-row">
                <span className={cx("status-badge", stream.status.toLowerCase())}>{stream.status}</span>
                <strong>{stream.title}</strong>
                <span className="muted small">{stream.endedAt ? fmtDateTime(stream.endedAt) : fmtDateTime(stream.startedAt)}</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Library                                                                    */
/* -------------------------------------------------------------------------- */

type LibraryData = {
  likes: Item[];
  history: Item[];
  comments: Array<{ id: string; body: string; createdAt: string; production: { id: string; title: string } }>;
};

export function LibraryPage() {
  const { user } = useApp();
  const { data, loading, error, reload } = useApiData<LibraryData>(user ? "/api/library" : null);
  const downloads = useApiData<{ items: DownloadItem[] }>(user ? "/api/downloads/mine" : null);
  const [tab, setTab] = useState("likes");

  if (!user) {
    return (
      <div className="page">
        <EmptyState
          title="Your library"
          body="Sign in to see your likes, viewing history, comments and download requests."
          action={<Link href="/login" className="btn btn-neon">Sign in</Link>}
        />
      </div>
    );
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">Library</span>
          <h1>Your activity</h1>
          <p className="muted">Your viewer account. <Link href="/personalize">Personalization settings</Link></p>
        </div>
      </header>

      <div className="tabs">
        {[
          ["likes", "Liked"],
          ["history", "History"],
          ["downloads", "Downloads"],
          ["comments", "Comments"],
        ].map(([value, label]) => (
          <button key={value} type="button" className={cx(tab === value && "active")} onClick={() => setTab(value)}>{label}</button>
        ))}
      </div>

      {loading && <Loading />}
      {error && <ErrorState message={error} retry={reload} />}

      {tab === "likes" && (
        <div className="feed-grid">
          {data?.likes.map((item) => <ProductionCard key={item.id} production={item} />)}
          {data && data.likes.length === 0 && <EmptyState title="No likes yet" body="Like a published production and it will appear here." />}
        </div>
      )}

      {tab === "history" && (
        <div className="library-list">
          {data?.history.map((item) => <ProductionRow key={item.id} item={item} />)}
          {data && data.history.length === 0 && <EmptyState title="No viewing history" body="Published productions you open will appear here." />}
        </div>
      )}

      {tab === "downloads" && (
        <div className="download-list">
          {downloads.data?.items.map((item) => (
            <div key={item.id} className="download-row">
              <div>
                <strong>{item.production.title}</strong>
                <p className="muted small">{fmtDateTime(item.requestedAt)} · {item.production.type}</p>
              </div>
              <span className={cx("status-badge", item.status.toLowerCase())}>{item.status}</span>
              {item.status === "APPROVED" && item.tokenExpiresAt && new Date(item.tokenExpiresAt) > new Date() && item.downloadUrl && (
                <a className="btn btn-neon" href={item.downloadUrl}>Download</a>
              )}
              {item.status === "REJECTED" && <span className="muted small">Not approved</span>}
            </div>
          ))}
          {downloads.data && downloads.data.items.length === 0 && <EmptyState title="No download requests" body="Request a download from any production that allows it." />}
          {downloads.loading && <Loading label="Loading requests…" />}
        </div>
      )}

      {tab === "comments" && (
        <div className="library-list">
          {data?.comments.map((comment) => (
            <div key={comment.id} className="comment-history">
              <p>{comment.body}</p>
              <small className="muted">On <Link href={`/watch/${comment.production.id}`}>{comment.production.title}</Link> · {fmtDateTime(comment.createdAt)}</small>
            </div>
          ))}
          {data && data.comments.length === 0 && <EmptyState title="No comments yet" body="Comments you post appear here." />}
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Personalization                                                            */
/* -------------------------------------------------------------------------- */

type InterestsData = {
  interests: Array<{ id: string; category: string; weight: number }>;
  categories: Array<{ category: string; count: number }>;
  optOut: boolean;
};

export function PersonalizePage() {
  const { user, toast, refresh } = useApp();
  const { data, loading, error, reload } = useApiData<InterestsData>(user ? "/api/interests" : null);
  const recs = useApiData<{ optedOut: boolean; sections: RecSection[] }>(user ? "/api/recommendations" : null);
  const [selected, setSelected] = useState<string[]>([]);
  const [optOut, setOptOut] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!data) return;
    setSelected(data.interests.map((interest) => interest.category));
    setOptOut(data.optOut);
  }, [data]);

  if (!user) {
    return <div className="page"><EmptyState title="Personalized recommendations" body="Sign in to receive an individual recommendation experience." action={<Link href="/login" className="btn btn-neon">Sign in</Link>} /></div>;
  }

  const toggleCategory = (category: string) => {
    setSelected((previous) => previous.includes(category) ? previous.filter((value) => value !== category) : [...previous, category]);
  };

  const save = async () => {
    setBusy(true);
    try {
      await api("/api/interests", { method: "PUT", body: JSON.stringify({ categories: selected, optOut }) });
      toast("Personalization updated.", "success");
      await Promise.all([reload(), recs.reload(), refresh()]);
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not save interests.", "error");
    } finally {
      setBusy(false);
    }
  };

  const clear = async (what: "history" | "interests" | "all") => {
    setBusy(true);
    try {
      await api("/api/personalization/clear", { method: "POST", body: JSON.stringify({ what }) });
      toast("Personalization data cleared.", "success");
      await Promise.all([reload(), recs.reload()]);
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not clear data.", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">Personal AI</span>
          <h1>Your recommendation profile</h1>
        </div>
      </header>

      {loading && <Loading label="Loading your interests…" />}
      {error && <ErrorState message={error} retry={reload} />}

      <section className="settings-card">
        <div className="section-head small">
          <h2>Favorite categories</h2>
          <p className="muted">Select what you enjoy. Remove anything you do not want.</p>
        </div>
        <div className="chip-wrap">
          {data?.categories.map((row) => (
            <button key={row.category} type="button" className={cx("chip", selected.includes(row.category) && "active")} onClick={() => toggleCategory(row.category)}>
              {row.category} <small>{row.count}</small>
            </button>
          ))}
          {data?.categories.length === 0 && <p className="muted small">No categories exist until productions are published.</p>}
        </div>
        <label className="toggle-row">
          <input type="checkbox" checked={optOut} onChange={(event) => setOptOut(event.target.checked)} />
          <span>Disable personalized recommendations</span>
        </label>
        <div className="button-row">
          <button type="button" className="btn btn-neon" onClick={save} disabled={busy}>{busy ? "Saving…" : "Save personalization"}</button>
          <button type="button" className="btn" onClick={() => clear("history")} disabled={busy}>Clear viewing history</button>
          <button type="button" className="btn" onClick={() => clear("interests")} disabled={busy}>Reset interests</button>
          <button type="button" className="btn danger" onClick={() => clear("all")} disabled={busy}>Reset everything</button>
        </div>
      </section>

      {recs.data?.optedOut && <p className="notice-text">Personalization is disabled. Re-enable it above to see tailored sections.</p>}
      {recs.data?.sections.map((section) => <Shelf key={section.key} section={section} />)}

      <MusicNote />
    </div>
  );
}

function MusicNote() {
  const { music } = useApp();
  return (
    <div className="notice subtle">
      <Icon name="music" />
      <div>
        <strong>Portfolio soundtrack</strong>
      </div>
      <button type="button" className="btn" onClick={music.openLibrary}>Choose music</button>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 404                                                                        */
/* -------------------------------------------------------------------------- */

export function NotFound() {
  return (
    <div className="page">
      <EmptyState
        title="Page not found"
        body="The page you requested does not exist on GOD'S PORTFOLIO."
        action={<Link href="/" className="btn btn-neon">Back to home</Link>}
      />
    </div>
  );
}
