"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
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
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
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
      <div className={cx("modal", wide && "wide")} onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <div>
            <h2>{title}</h2>
            {subtitle && <p className="muted">{subtitle}</p>}
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
        </div>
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

/* -------------------------------------------------------------------------- */
/* Production card + automatic muted preview                                    */
/* -------------------------------------------------------------------------- */

let activePreview: HTMLVideoElement | null = null;

function PreviewThumb({ production, vertical, autoplay = false }: { production: Item; vertical?: boolean; autoplay?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const isVideo = ["VIDEO", "DOCUMENTARY", "HIGHLIGHT"].includes(production.type);
  const poster = production.thumbnailUrl || undefined;
  const src = production.mediaUrl || undefined;

  useEffect(() => {
    const video = ref.current;
    if (!autoplay || !video || !isVideo || !src) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let visible = false;
    const play = () => {
      if (!visible) return;
      if (activePreview && activePreview !== video) {
        try {
          activePreview.pause();
          activePreview.currentTime = 0;
        } catch {
          /* ignore */
        }
      }
      activePreview = video;
      video.muted = true;
      void video.play().catch(() => undefined);
    };
    const observer = new IntersectionObserver(
      (entries) => {
        visible = entries[0].isIntersecting && entries[0].intersectionRatio >= 0.72;
        if (visible) play();
        else video.pause();
      },
      { threshold: [0, 0.72, 1] }
    );
    observer.observe(video);
    return () => {
      observer.disconnect();
      video.pause();
      if (activePreview === video) activePreview = null;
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
        <video ref={ref} src={src} poster={poster} muted loop playsInline autoPlay={autoplay} preload={autoplay ? "auto" : "none"} aria-hidden="true" />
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
  return (
    <Link href={`/watch/${production.id}`} className="video-card" aria-label={production.title}>
      <PreviewThumb production={production} autoplay={autoplay} vertical={vertical} />
      <div className="card-body">
        <span className="owner-avatar">{production.type === "IMAGE" ? <Icon name="image" size={15} /> : <span>G</span>}</span>
        <div className="card-text">
          <h3>{production.title}</h3>
          <p className="owner-line">GAD&apos;S PROJECT</p>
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
        <p className="muted small">GAD&apos;S PROJECT · {fmtCount(item.viewCount)} views</p>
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
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const cursor = useRef<string | null>(null);
  const busy = useRef(false);
  const finished = useRef(false);
  const mounted = useRef(true);
  const generation = useRef(0);
  const sentinel = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    if (busy.current || finished.current) return;
    const request = generation.current;
    busy.current = true;
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams(base);
      if (cursor.current) params.set("cursor", cursor.current);
      const data = await api<{ items: Item[]; nextCursor: string | null }>(`/api/content?${params.toString()}`);
      // Ignore results from an earlier tab/list so a late response cannot
      // replace the current list after the filters change.
      if (!mounted.current || request !== generation.current) return;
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
    void load();
    return () => {
      mounted.current = false;
    };
  }, [base, load]);

  useEffect(() => {
    const element = sentinel.current;
    if (!element) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting) void load();
    }, { rootMargin: "700px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, [load]);

  return (
    <>
      {error && <ErrorState message={error} retry={load} />}
      {!error && items.length === 0 && !loading && <EmptyState title={empty} />}
      <div className="feed-grid">
        {items.map((item) => <ProductionCard key={item.id} production={item} />)}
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

type HomeData = {
  sections: RecSection[];
  featured: Item | null;
  personalized: boolean;
  optedOut: boolean;
};

export function HomePage() {
  const home = useApiData<HomeData>("/api/home");
  const videos = useApiData<{ items: Item[] }>("/api/content?type=VIDEO&limit=18&sort=newest");
  const shorts = useApiData<{ items: Item[] }>("/api/content?shorts=1&limit=10");
  const shortsItems = shorts.data?.items || [];

  const longVideos = useMemo(
    () => (videos.data?.items || []).filter((item) => item.docLength !== "SHORT"),
    [videos.data]
  );
  const featuredId = home.data?.featured?.id;
  // Only the featured long video is embedded on the home page. Everything else
  // opens from the buttons below, so a visitor never lands on a wall of players.
  const featured = useMemo(
    () => longVideos.find((item) => item.id === featuredId && item.mediaUrl)
      || longVideos.find((item) => item.mediaUrl)
      || longVideos.find((item) => item.id === featuredId)
      || longVideos[0],
    [longVideos, featuredId]
  );
  const loading = home.loading || videos.loading;
  const error = home.error || videos.error;

  return (
    <div className="page home-page">
      <div className="home-chips">
        <Link href="/" className="chip active">All</Link>
        <Link href="/live" className="chip"><span className="live-dot on" /> Live now</Link>
        <Link href="/videos" className="chip">Long videos</Link>
        <Link href="/shorts" className="chip">Shorts</Link>
        <Link href="/images?collection=Fashion" className="chip">Fashion</Link>
        <Link href="/images?collection=Commercial" className="chip">Commercial</Link>
        <Link href="/images?collection=Sports" className="chip">Sports</Link>
      </div>

      {loading && <Loading label="Loading cinema…" />}
      {error && <ErrorState message={error} retry={() => { void home.reload(); void videos.reload(); }} />}

      {!loading && !error && !featured && (
        <EmptyState title="No long videos published yet" />
      )}

      {featured && (
        <div className="cinema-feature">
          <ProductionCard production={featured} autoplay />
        </div>
      )}

      {shortsItems.length > 0 && (
        <section className="home-shelf">
          <div className="section-head">
            <div>
              <h2><Icon name="highlights" size={18} /> Shorts</h2>
            </div>
            <Link href="/shorts" className="btn">Open shorts</Link>
          </div>
          <div className="shelf-track shorts-shelf">
            {shortsItems.map((item) => (
              <ProductionCard key={item.id} production={item} vertical />
            ))}
          </div>
        </section>
      )}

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
  const [length, setLength] = useState("ALL");
  const params = new URLSearchParams({ type, limit: "12", sort });
  if (documentary && length !== "ALL") params.set("docLength", length);
  const base = params.toString();

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">{typeLabel(type)}</span>
          <h1>{title}</h1>
        </div>
        <div className="head-tools">
          {documentary && (
            <div className="segmented">
              {["ALL", "SHORT", "LONG"].map((value) => (
                <button key={value} type="button" className={cx(length === value && "active")} onClick={() => setLength(value)}>
                  {value === "ALL" ? "All" : value === "SHORT" ? "Short" : "Long"}
                </button>
              ))}
            </div>
          )}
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
  const [length, setLength] = useState<"LONG" | "SHORT">("LONG");
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">Videos</span>
          <h1>{length === "LONG" ? "Long videos" : "Shorts"}</h1>
        </div>
        <div className="head-tools">
          <div className="segmented">
            <button type="button" className={cx(length === "LONG" && "active")} onClick={() => setLength("LONG")}>Long videos</button>
            <button type="button" className={cx(length === "SHORT" && "active")} onClick={() => setLength("SHORT")}>Shorts</button>
          </div>
          {length === "SHORT" && <Link href="/shorts" className="btn"><Icon name="play" size={16} /> Open shorts</Link>}
        </div>
      </header>
      <InfiniteGrid
        base={length === "LONG" ? "type=VIDEO&limit=12&docLength=LONG" : "shorts=1&limit=12"}
        empty={length === "LONG" ? "No long videos published yet" : "No short videos published yet"}
      />
    </div>
  );
}

export function ShortsPage() {
  const { data, loading, error, reload } = useApiData<{ items: Item[] }>("/api/content?shorts=1&limit=24");
  const [index, setIndex] = useState(0);
  const items = data?.items || [];
  const current = items[Math.min(index, Math.max(0, items.length - 1))];

  useEffect(() => {
    if (index > 0 && index >= items.length) setIndex(Math.max(0, items.length - 1));
  }, [index, items.length]);

  return (
    <div className="page shorts-page">
      <header className="page-head">
        <div>
          <span className="eyebrow">Vertical</span>
          <h1>Shorts</h1>
        </div>
        <div className="head-tools">
          <Link href="/videos" className="btn">Long videos</Link>
        </div>
      </header>

      {loading && <Loading label="Loading shorts…" />}
      {error && <ErrorState message={error} retry={reload} />}
      {!loading && !error && items.length === 0 && <EmptyState title="No shorts published yet" />}

      {current && (
        <div className="shorts-layout">
          <div className="shorts-stage">
            <div className="shorts-frame">
              {current.mediaUrl ? (
                <video key={current.id} src={current.mediaUrl} poster={current.thumbnailUrl || undefined} controls autoPlay muted loop playsInline />
              ) : (
                <div className="thumb-fallback"><Icon name="play" size={34} /></div>
              )}
              <div className="shorts-overlay">
                <strong>{current.title}</strong>
                <p>{fmtCount(current.viewCount)} views · {fmtDate(current.publishedAt)}</p>
                <div className="shorts-actions">
                  <LikeButton production={current} />
                  <ShareButton production={current} />
                  <Link href={`/watch/${current.id}`} className="btn small"><Icon name="play" size={14} /> Watch</Link>
                </div>
              </div>
            </div>
            <div className="shorts-nav">
              <button type="button" className="btn" disabled={index === 0} onClick={() => setIndex((value) => Math.max(0, value - 1))}>Previous</button>
              <span className="muted small">{index + 1} / {items.length}</span>
              <button type="button" className="btn" disabled={index >= items.length - 1} onClick={() => setIndex((value) => Math.min(items.length - 1, value + 1))}>Next</button>
            </div>
          </div>
          <aside className="shorts-rail">
            {items.map((item, itemIndex) => (
              <button key={item.id} type="button" className={cx("shorts-thumb", itemIndex === index && "active")} onClick={() => setIndex(itemIndex)}>
                {item.thumbnailUrl ? <img src={item.thumbnailUrl} alt="" loading="lazy" /> : <span className="thumb-fallback"><Icon name="play" size={16} /></span>}
                <span>{item.title}</span>
              </button>
            ))}
          </aside>
        </div>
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
          <h1>{q ? `Results for “${q}”` : "Search GAD'S PROJECT"}</h1>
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
    <button type="button" className="action-btn" onClick={share}>
      <Icon name="share" size={18} />{label && <span>Share</span>}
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
  const videoRef = useRef<HTMLVideoElement>(null);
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

  const seek = (seconds: number) => {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = seconds;
    void video.play().catch(() => undefined);
  };

  return (
    <div className="player-wrap">
      <div className="player">
        {src ? (
          <video
            key={src}
            ref={videoRef}
            controls
            playsInline
            preload="metadata"
            poster={poster}
            onPlay={trackView}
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
              <img src={production.mediaUrl || production.thumbnailUrl || ""} alt={production.title} />
            </div>
          ) : (
            <div className="watch-audio">
              <div className="watch-audio-cover">
                {production.thumbnailUrl ? <img src={production.thumbnailUrl} alt="" /> : <Icon name="music" size={48} />}
              </div>
              <div>
                <h2>{production.title}</h2>
                <p className="muted">{production.artist || "GAD'S PROJECT"} · {fmtDuration(production.duration)}</p>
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
                <strong>GAD&apos;S PROJECT</strong>
                <p className="muted small">Ishimwe Fabrice</p>
              </div>
              <div className="watch-channel-actions">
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

      {data.related.length > 0 && (
        <section className="watch-more">
          <div className="section-head">
            <h2>More in {production.category}</h2>
            <Link href={section.href} className="btn">View all</Link>
          </div>
          <div className="watch-more-grid">
            {data.related.slice(0, 3).map((item) => <ProductionCard key={item.id} production={item as Item} />)}
          </div>
        </section>
      )}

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
/* Highlights                                                                 */
/* -------------------------------------------------------------------------- */

function ShortItem({ production, index, active, onActive }: { production: Item; index: number; active: boolean; onActive: (index: number) => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  const articleRef = useRef<HTMLElement | null>(null);
  const [muted, setMuted] = useState(true);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [downloadOpen, setDownloadOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const item = production;

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    if (active) {
      video.currentTime = 0;
      video.muted = muted;
      void video.play().catch(() => undefined);
    } else {
      video.pause();
    }
  }, [active, muted]);

  useEffect(() => {
    const element = articleRef.current;
    if (!element) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting && entries[0].intersectionRatio > 0.65) onActive(index);
    }, { threshold: [0.3, 0.65, 0.95] });
    observer.observe(element);
    return () => observer.disconnect();
  }, [index, onActive]);

  return (
    <article className="short" ref={articleRef}>
      {item.mediaUrl ? (
        <video ref={ref} src={item.mediaUrl} poster={item.thumbnailUrl || undefined} loop playsInline muted={muted} preload="metadata" onClick={() => setMuted((value) => !value)} />
      ) : (
        <div className="short-placeholder"><Icon name="highlights" size={40} /><p>Video file missing.</p></div>
      )}
      <div className="short-shade" />
      <button type="button" className="short-mute" onClick={() => setMuted((value) => !value)} aria-label={muted ? "Unmute" : "Mute"}>
        <Icon name={muted ? "volume" : "audio"} size={18} /> {muted ? "Tap to unmute" : "Mute"}
      </button>
      <div className="short-rail">
        <LikeButton production={item} />
        <button type="button" className="action-btn" onClick={() => setCommentsOpen(true)}><Icon name="comment" size={18} /><span>{fmtCount(item.commentCount)}</span></button>
        <ShareButton production={item} label={false} />
        {item.downloadAllowed && <button type="button" className="action-btn" onClick={() => setDownloadOpen(true)}><Icon name="download" size={18} /></button>}
        <button type="button" className="action-btn" onClick={() => setInfoOpen((value) => !value)}><Icon name="image" size={18} /></button>
        <Link href={`/watch/${item.id}`} className="action-btn"><Icon name="play" size={18} /></Link>
      </div>
      <div className="short-info">
        <Link href="/portfolio" className="short-owner"><span className="owner-avatar"><span>G</span></span> GAD&apos;S PROJECT</Link>
        <h2>{item.title}</h2>
        <p>{item.description || item.category}</p>
        <span className="category-chip">{item.category}</span>
      </div>
      {infoOpen && (
        <div className="short-info-panel">
          <h3>{item.title}</h3>
          <p>{item.description || "No description."}</p>
          <p className="muted small">{fmtDate(item.publishedAt)} · {fmtCount(item.viewCount)} views · {typeLabel(item.type)}</p>
          <button type="button" className="link-btn" onClick={() => setInfoOpen(false)}>Hide</button>
        </div>
      )}
      {commentsOpen && (
        <Modal title="Comments" subtitle={item.title} onClose={() => setCommentsOpen(false)}>
          <CommentsPanel productionId={item.id} compact />
        </Modal>
      )}
      {downloadOpen && <DownloadDialog production={item} onClose={() => setDownloadOpen(false)} />}
    </article>
  );
}

export function HighlightsPage() {
  const { data, loading, error, reload } = useApiData<{ items: Item[] }>("/api/content?type=HIGHLIGHT&limit=24");
  const [active, setActive] = useState(0);
  const activate = useCallback((index: number) => setActive(index), []);
  if (loading) return <div className="page"><Loading label="Loading highlights…" /></div>;
  if (error) return <div className="page"><ErrorState message={error} retry={reload} /></div>;
  if (!data?.items.length) {
    return <div className="page"><EmptyState title="No highlights yet" body="The owner has not published any short vertical productions." /></div>;
  }
  return (
    <div className="shorts-page">
      <div className="shorts-head">
        <span className="eyebrow"><span className="live-dot" /> Highlights</span>
        <span className="muted small">Scroll vertically · {data.items.length} shorts</span>
      </div>
      <div className="shorts-feed">
        {data.items.map((item, index) => (
          <ShortItem key={item.id} production={item} index={index} active={index === active} onActive={activate} />
        ))}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Gallery                                                                    */
/* -------------------------------------------------------------------------- */

const PHOTO_COLLECTIONS = ["Fashion", "Commercial", "Sports"] as const;

export function GalleryPage() {
  const searchParams = useSearchParams();
  const requested = searchParams.get("collection") || "";
  const { data, loading, error, reload } = useApiData<{ items: Item[] }>("/api/content?type=IMAGE&limit=120");
  const { user } = useApp();
  const [collection, setCollection] = useState<string>(PHOTO_COLLECTIONS.includes(requested as typeof PHOTO_COLLECTIONS[number]) ? requested : "ALL");
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const [downloadOpen, setDownloadOpen] = useState(false);

  useEffect(() => {
    const value = searchParams.get("collection") || "";
    if (PHOTO_COLLECTIONS.includes(value as typeof PHOTO_COLLECTIONS[number])) setCollection(value);
  }, [searchParams]);

  const collectionOf = (item: Item) => {
    const value = (item as Item & { collection?: string | null }).collection;
    // Older photographs without a collection belong to Fashion so the public
    // gallery always has exactly three groups.
    return PHOTO_COLLECTIONS.includes(value as typeof PHOTO_COLLECTIONS[number]) ? String(value) : "Fashion";
  };
  const all = data?.items || [];
  const groups = useMemo(
    () => PHOTO_COLLECTIONS.map((name) => ({ name, items: all.filter((item) => collectionOf(item) === name) })),
    [all]
  );
  const items = collection === "ALL" ? all : all.filter((item) => collectionOf(item) === collection);
  const open = openIndex !== null ? items[openIndex] : null;
  const openAt = (item: Item) => setOpenIndex(items.findIndex((entry) => entry.id === item.id));

  const renderGrid = (list: Item[]) => (
    <div className="gallery-grid">
      {list.map((item) => (
        <button key={item.id} type="button" className="gallery-item" onClick={() => openAt(item)}>
          {item.thumbnailUrl || item.mediaUrl ? <img src={item.thumbnailUrl || item.mediaUrl || ""} alt={item.title} loading="lazy" /> : <div className="thumb-fallback"><Icon name="image" size={30} /></div>}
          <span className="gallery-overlay">
            <strong>{item.title}</strong>
            <small><Icon name="heart" size={13} /> {fmtCount(item.likeCount)} · <Icon name="comment" size={13} /> {fmtCount(item.commentCount)}</small>
          </span>
        </button>
      ))}
    </div>
  );

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">Photography</span>
          <h1>Photography</h1>
        </div>
        {user?.role === "OWNER" && <Link href="/studio/upload" className="btn btn-neon"><Icon name="upload" size={16} /> Upload images</Link>}
      </header>
      <div className="filter-row">
        <button type="button" className={cx("chip", collection === "ALL" && "active")} onClick={() => setCollection("ALL")}>All</button>
        {PHOTO_COLLECTIONS.map((value) => (
          <button key={value} type="button" className={cx("chip", collection === value && "active")} onClick={() => setCollection(value)}>{value}</button>
        ))}
      </div>
      {loading && <Loading label="Loading photographs…" />}
      {error && <ErrorState message={error} retry={reload} />}
      {!loading && !error && items.length === 0 && <EmptyState title="No photographs published yet" />}
      {!loading && !error && collection === "ALL" && groups.map((group) => (
        <section className="photo-group" key={group.name}>
          <div className="section-head">
            <h2>{group.name}</h2>
            <span className="muted small">{group.items.length}</span>
          </div>
          {group.items.length > 0 ? renderGrid(group.items) : <p className="muted small">No photographs in this collection yet.</p>}
        </section>
      ))}
      {!loading && !error && collection !== "ALL" && renderGrid(items)}

      {open && openIndex !== null && (
        <Modal
          title={open.title}
          subtitle={open.description || open.category}
          onClose={() => setOpenIndex(null)}
          wide
          footer={
            <>
              <div className="modal-foot-actions">
                <LikeButton production={open} />
                <ShareButton production={open} />
                {open.downloadAllowed && <button type="button" className="btn" onClick={() => setDownloadOpen(true)}><Icon name="download" size={16} /> Request download</button>}
              </div>
              <div className="modal-nav">
                <button type="button" className="btn" onClick={() => setOpenIndex((value) => (value === null ? null : (value - 1 + items.length) % items.length))}>Previous</button>
                <button type="button" className="btn" onClick={() => setOpenIndex((value) => (value === null ? null : (value + 1) % items.length))}>Next</button>
              </div>
            </>
          }
        >
          <div className="lightbox">
            <img src={open.mediaUrl || open.thumbnailUrl || ""} alt={open.title} />
            <div className="lightbox-meta">
              <p className="muted small">{fmtDate(open.publishedAt)} · {fmtCount(open.viewCount)} views · {open.category}</p>
              <CommentsPanel productionId={open.id} compact />
            </div>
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
                <small>{item.artist || "GAD'S PROJECT"} · {item.category} · {fmtDuration(item.duration)}</small>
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
  startedAt: string | null;
  endedAt: string | null;
};
type LiveComment = { id: string; name: string; body: string; createdAt: string };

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
              {embed ? (
                <iframe src={embed} title={active.title} allow="autoplay; fullscreen; picture-in-picture" allowFullScreen />
              ) : active.playbackUrl ? (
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
        body="The page you requested does not exist on GAD'S PROJECT."
        action={<Link href="/" className="btn btn-neon">Back to home</Link>}
      />
    </div>
  );
}
