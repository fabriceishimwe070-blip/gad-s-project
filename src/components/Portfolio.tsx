"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  api,
  cx,
  fmtCount,
  fmtDate,
  fmtDuration,
  type ThemeConfig,
  type PortfolioSectionData,
  type Production,
  uploadFile,
  type UploadKind,
} from "@/lib/client";
import { Icon, useApp } from "@/components/Shell";
import {
  EmptyState,
  ErrorState,
  Loading,
  Modal,
  ProductionCard,
  type Item,
} from "@/components/Public";

/* -------------------------------------------------------------------------- */
/* Types + helpers                                                            */
/* -------------------------------------------------------------------------- */

type Content = Record<string, any>;

type PortfolioData = {
  published: boolean;
  sections: PortfolioSectionData[];
  productions: Item[];
};

function contentOf(section: PortfolioSectionData): Content {
  const value = section.draftContent ?? section.content;
  return value && typeof value === "object" ? (value as Content) : {};
}
function text(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}
function numberValue(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}
function list<T = Content>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}
function socialUrl(value: string, base: string): string {
  if (!value) return "";
  const trimmed = value.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (base.includes("wa.me")) return `${base}${trimmed.replace(/[^\d]/g, "")}`;
  return `${base}${trimmed.replace(/^@/, "")}`;
}
function paragraphs(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => String(item)).filter(Boolean);
  if (typeof value === "string") return value.split(/\n\s*\n/).map((item) => item.trim()).filter(Boolean);
  return [];
}
function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

const KIND_LABELS: Record<string, string> = {
  hero: "Overview",
  about: "About",
  skills: "Skills",
  education: "Education",
  experience: "Experience",
  achievements: "Achievements",
  certificates: "Certificates",
  projects: "Projects",
  gallery: "Gallery",
  services: "Services",
  audio: "Audio",
  contact: "Contact",
  custom: "More",
};

const KIND_ICONS: Record<string, string> = {
  hero: "portfolio",
  about: "user",
  skills: "star",
  education: "library",
  experience: "portfolio",
  achievements: "star",
  certificates: "star",
  projects: "video",
  gallery: "image",
  services: "star",
  audio: "audio",
  contact: "comment",
  custom: "folder",
};

function kindLabel(kind: string): string {
  return KIND_LABELS[kind] || "Portfolio";
}

function sectionSlug(section: PortfolioSectionData, sections: PortfolioSectionData[]): string {
  const base = section.kind === "custom" ? `custom-${section.id}` : section.kind || `section-${section.id}`;
  const sameKind = sections.filter((item) =>
    (item.kind === "custom" ? `custom-${item.id}` : item.kind || `section-${item.id}`) === base
  ).length;
  // Keep URLs readable unless two sections share a type, in which case the
  // database id keeps every link unambiguous and refreshable.
  return sameKind > 1 ? `${base}-${section.id}` : base;
}

function sectionHref(section: PortfolioSectionData, sections: PortfolioSectionData[]): string {
  return `/portfolio/${encodeURIComponent(sectionSlug(section, sections))}`;
}

function sectionSummary(section: PortfolioSectionData, byId: Map<string, Item>): string {
  const content = contentOf(section);
  switch (section.kind) {
    case "hero":
      return text(content.intro).slice(0, 180);
    case "about":
      return paragraphs(content.paragraphs).join(" ").slice(0, 180);
    case "skills": {
      const groups = list(content.groups);
      const total = groups.reduce((sum, group) => sum + list(group.items).length, 0);
      return total ? `${plural(total, "skill")} across ${plural(groups.length, "group")}` : "";
    }
    case "education":
    case "experience": {
      const entries = list(content.entries);
      if (!entries.length) return "";
      const first = entries[0];
      const org = text(first.organization) || text(first.position) || text(first.qualification);
      return `${plural(entries.length, "entry", "entries")}${org ? ` · ${org}` : ""}`;
    }
    case "achievements":
    case "certificates": {
      const entries = list(content.entries);
      return entries.length ? plural(entries.length, section.kind === "certificates" ? "certificate" : "award") : "";
    }
    case "projects": {
      const items = list<string>(content.productionIds)
        .map((id) => byId.get(id))
        .filter((item): item is Item => Boolean(item));
      return items.length ? `${plural(items.length, "production")} · ${items.slice(0, 2).map((item) => item.title).join(", ")}` : "";
    }
    case "gallery": {
      const images = list(content.images).filter((item) => text(item.url).trim());
      return images.length ? plural(images.length, "photograph") : "";
    }
    case "services": {
      const items = list(content.items);
      return items.length ? plural(items.length, "service") : "";
    }
    case "audio": {
      const tracks = list<string>(content.productionIds)
        .map((id) => byId.get(id))
        .filter((item): item is Item => Boolean(item) && item!.type === "AUDIO");
      return tracks.length ? plural(tracks.length, "track") : "";
    }
    case "contact":
      return [text(content.email), text(content.phone)].filter(Boolean).join(" · ");
    default:
      return paragraphs(content.paragraphs).join(" ").slice(0, 180);
  }
}

function sectionImage(section: PortfolioSectionData, byId: Map<string, Item>): string {
  const content = contentOf(section);
  if (section.kind === "hero") return text(content.background) || text(content.photo);
  if (section.kind === "about") return text(content.image);
  if (section.kind === "gallery") {
    const first = list(content.images).find((item) => text(item.url).trim());
    return first ? text(first.url) : "";
  }
  if (section.kind === "achievements" || section.kind === "certificates") {
    const first = list(content.entries).find((entry) => text(entry.image).trim());
    return first ? text(first.image) : "";
  }
  if (section.kind === "projects" || section.kind === "audio") {
    const first = list<string>(content.productionIds)
      .map((id) => byId.get(id))
      .find((item) => item && (item.thumbnailUrl || item.mediaUrl));
    return first ? first.thumbnailUrl || first.mediaUrl || "" : "";
  }
  return "";
}

const SHAPES = [
  ["circle", "Circle"],
  ["square", "Square"],
  ["rounded", "Rounded"],
  ["portrait", "Portrait"],
  ["heart", "Heart"],
  ["arch", "Arch"],
];

export function Photo({
  src,
  shape = "circle",
  zoom = 1,
  x = 50,
  y = 50,
  alt = "",
}: {
  src?: string | null;
  shape?: string;
  zoom?: number;
  x?: number;
  y?: number;
  alt?: string;
}) {
  const className = cx("portfolio-photo", `mask-${shape || "circle"}`);
  if (!src) {
    return <div className={cx(className, "photo-empty")}><Icon name="user" size={48} /><span>No photograph</span></div>;
  }
  return (
    <div className={className}>
      <img
        src={src}
        alt={alt}
        style={{ objectPosition: `${x}% ${y}%`, transform: `scale(${Math.min(2.5, Math.max(1, zoom))})` }}
        loading="lazy"
      />
    </div>
  );
}

function SectionShell({ section, owner, children, flat = false }: { section: PortfolioSectionData; owner: boolean; children: React.ReactNode; flat?: boolean }) {
  return (
    <section className={cx(`portfolio-section section-${section.kind}`, flat && "is-flat")} id={`section-${section.id}`} data-kind={section.kind}>
      <div className="portfolio-section-inner">
        {!flat && (
          <header className="portfolio-section-head">
            <span className="section-index">{String(section.order + 1).padStart(2, "0")}</span>
            <h2>{section.title}</h2>
            <span className="section-line" />
            {owner && <Link href="/studio/portfolio" className="edit-chip"><Icon name="edit" size={14} /> Edit</Link>}
          </header>
        )}
        {children}
      </div>
    </section>
  );
}

function EmptySection({ owner, label }: { owner: boolean; label: string }) {
  return (
    <div className="portfolio-empty">
      <p>{owner ? `This section is ready for your ${label}. Use Edit to add information.` : "Details will be published soon."}</p>
      {owner && <Link href="/studio/portfolio" className="btn">Add {label}</Link>}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Public portfolio                                                           */
/* -------------------------------------------------------------------------- */

function usePortfolioData() {
  const [data, setData] = useState<PortfolioData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await api<PortfolioData>("/api/portfolio"));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load the portfolio.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return { data, loading, error, setError, load };
}

function PortfolioDraftBanner({ onPublished, setError }: { onPublished: () => Promise<void>; setError: (message: string) => void }) {
  const [publishing, setPublishing] = useState(false);
  return (
    <div className="draft-banner">
      <span><Icon name="eye" size={16} /> Draft preview ΓÇö visitors cannot see this portfolio until you publish it.</span>
      <div>
        <Link href="/studio/portfolio" className="btn btn-neon">Open editor</Link>
        <button
          type="button"
          className="btn"
          disabled={publishing}
          onClick={async () => {
            if (publishing) return;
            setPublishing(true);
            try {
              await api("/api/portfolio/publish", { method: "POST" });
              await onPublished();
            } catch (caught) {
              setError(caught instanceof Error ? caught.message : "Could not publish the portfolio.");
            } finally {
              setPublishing(false);
            }
          }}
        >
          {publishing ? "PublishingΓÇª" : "Publish now"}
        </button>
      </div>
    </div>
  );
}

function PortfolioMusicBar({ audioItems }: { audioItems: Item[] }) {
  const { music } = useApp();
  const defaultTrack = audioItems.find((item) => item.isDefaultTrack);
  return (
    <div className="portfolio-music-bar">
      <div>
        <Icon name="music" />
        <span>Listen while you explore</span>
      </div>
      <div className="portfolio-music-actions">
        {defaultTrack && (
          <button type="button" className="btn btn-neon" onClick={() => music.playFromQueue(audioItems, defaultTrack)}>
            <Icon name="play" size={16} /> Play default soundtrack
          </button>
        )}
        <button type="button" className="btn" onClick={music.openLibrary}><Icon name="folder" size={16} /> Music library</button>
      </div>
    </div>
  );
}

function PortfolioNav({ sections, currentId }: { sections: PortfolioSectionData[]; currentId?: string }) {
  return (
    <nav className="portfolio-nav portfolio-page-nav" aria-label="Portfolio sections">
      <Link href="/portfolio" aria-current={currentId ? undefined : "page"}>Overview</Link>
      {sections.map((section) => (
        <Link
          key={section.id}
          href={sectionHref(section, sections)}
          aria-current={section.id === currentId ? "page" : undefined}
        >
          {section.title}
        </Link>
      ))}
    </nav>
  );
}

function PortfolioHubCard({
  href,
  title,
  kicker,
  summary,
  image,
  icon,
  current = false,
  overview = false,
  motion,
}: {
  href: string;
  title: string;
  kicker: string;
  summary: string;
  image: string;
  icon: string;
  current?: boolean;
  overview?: boolean;
  motion?: MotionProps;
}) {
  return (
    <Link
      href={href}
      className={cx("portfolio-hub-card", current && "is-current", overview && "is-overview")}
      aria-current={current ? "page" : undefined}
      {...motion}
    >
      <div className="portfolio-hub-media">
        {image
          ? <img src={image} alt="" loading="lazy" decoding="async" />
          : <span className="portfolio-hub-glyph"><Icon name={icon} size={30} /></span>}
      </div>
      <div className="portfolio-hub-body">
        <span className="portfolio-hub-kicker">{kicker}</span>
        <h3>{title}</h3>
        {summary && <p>{summary}</p>}
        <span className="portfolio-hub-meta">{current ? "You are here" : "Open section"} <Icon name="chevron" size={14} /></span>
      </div>
    </Link>
  );
}

function PortfolioSignoff() {
  return (
    <div className="portfolio-signoff">
      <span className="hero-letter small">G</span>
      <p>Gad Shingiro Portfolio</p>
      <small>Made by Programmer Ishimwe Fabrice</small>
    </div>
  );
}

function PortfolioGuards({
  loading,
  error,
  load,
  owner,
  published,
}: {
  loading: boolean;
  error: string;
  load: () => Promise<void>;
  owner: boolean;
  published: boolean;
}) {
  if (loading) return <div className="page"><Loading label="Opening the portfolioΓÇª" /></div>;
  if (error) return <div className="page"><ErrorState message={error} retry={load} /></div>;
  if (!published && !owner) {
    return (
      <div className="page">
        <div className="portfolio-coming">
          <span className="hero-letter">G</span>
          <h1>Portfolio in preparation</h1>
          <Link href="/" className="btn btn-neon">Back to home</Link>
        </div>
      </div>
    );
  }
  return null;
}

type MotionProps = Record<string, unknown>;

/** Reveal attributes only for the sections the owner chose to animate. */
function motionFor(theme: ThemeConfig, kind?: string): MotionProps {
  if (!theme.portfolioAnimations) return {};
  const selected = theme.portfolioAnimatedSections;
  if (selected.length && kind && !selected.includes(kind)) return {};
  return { "data-pf-reveal": "true" };
}

function portfolioRootProps(theme: ThemeConfig): MotionProps {
  return {
    "data-pf-anim": theme.portfolioAnimations ? theme.portfolioAnimationStyle : "none",
    "data-pf-trigger": theme.portfolioAnimationTrigger,
    "data-pf-button-style": theme.buttonStyle,
    ...(theme.portfolioAnimations && theme.portfolioAnimImages ? { "data-pf-images": "true" } : {}),
    ...(theme.portfolioAnimations && theme.portfolioAnimVideos ? { "data-pf-videos": "true" } : {}),
  };
}

function usePortfolioMotion(ref: React.RefObject<HTMLDivElement | null>, theme: ThemeConfig, contentKey: string | number) {
  useEffect(() => {
    const root = ref.current;
    if (!root || !theme.portfolioAnimations) return;
    const nodes = Array.from(root.querySelectorAll<HTMLElement>("[data-pf-reveal]"));
    if (!nodes.length) return;
    const finish = (element: HTMLElement) => {
      element.classList.add("pf-visible");
      window.setTimeout(() => element.removeAttribute("data-pf-reveal"), 1400);
    };
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      nodes.forEach((element) => {
        element.classList.add("pf-visible");
        element.removeAttribute("data-pf-reveal");
      });
      return;
    }
    if (theme.portfolioAnimationTrigger === "load") {
      const timers = nodes.map((element, index) => window.setTimeout(() => finish(element), index * 90));
      return () => timers.forEach((timer) => window.clearTimeout(timer));
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          finish(entry.target as HTMLElement);
          observer.unobserve(entry.target);
        }
      },
      { threshold: 0.1, rootMargin: "0px 0px -6% 0px" },
    );
    nodes.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [ref, theme, contentKey]);
}

export function PortfolioPage() {
  const { user, theme } = useApp();
  const { data, loading, error, setError, load } = usePortfolioData();
  const owner = user?.role === "OWNER";
  const rootRef = useRef<HTMLDivElement>(null);
  usePortfolioMotion(rootRef, theme, data ? `${data.sections.length}:${data.productions.length}` : "loading");

  const guard = <PortfolioGuards loading={loading} error={error} load={load} owner={owner} published={Boolean(data?.published)} />;
  if (loading || error || !data || (!data.published && !owner)) return guard;

  const visible = data.sections.filter((section) => owner || (section.published && section.visible));
  const hero = visible.find((section) => section.kind === "hero");
  const sections = visible.filter((section) => section.kind !== "hero");
  const audioItems = data.productions.filter((item) => item.type === "AUDIO");
  const byId = new Map(data.productions.map((item) => [item.id, item]));
  const contact = sections.find((section) => section.kind === "contact");
  const heroContent = hero ? contentOf(hero) : {};
  const overviewTitle = text(heroContent.name, "Shingiro Gad");
  const overviewSummary = text(heroContent.intro).slice(0, 180) || "The introduction, featured work and every portfolio chapter in one place.";
  const rootProps = portfolioRootProps(theme);

  return (
    <div className="portfolio" ref={rootRef} {...rootProps}>
      <svg width="0" height="0" className="svg-defs" aria-hidden="true">
        <defs>
          <clipPath id="gad-heart-shape" clipPathUnits="objectBoundingBox">
            <path d="M0.5,0.96 C0.18,0.72 0,0.48 0.04,0.27 C0.1,0.03 0.34,0 0.5,0.2 C0.66,0 0.9,0.03 0.96,0.27 C1,0.48 0.82,0.72 0.5,0.96 Z" />
          </clipPath>
        </defs>
      </svg>

      {owner && !data.published && <PortfolioDraftBanner onPublished={load} setError={setError} />}

      {hero ? (
        <PortfolioHero section={hero} owner={owner} contactHref={contact ? sectionHref(contact, sections) : undefined} motion={motionFor(theme, "hero")} />
      ) : (
        <section className="portfolio-hero">
          <div className="portfolio-hero-copy" {...motionFor(theme, "hero")}>
            <h1>Shingiro Gad</h1>
            <p className="hero-title">Filmmaker · Photographer · Creative Technologist</p>
            {owner && <Link href="/studio/portfolio" className="btn btn-neon">Build the hero section</Link>}
          </div>
        </section>
      )}

    
      <section className="portfolio-hub" aria-labelledby="portfolio-hub-title">
        <div className="portfolio-hub-head" {...motionFor(theme, "hero")}>
          <span className="eyebrow">Explore the portfolio</span>
          <h2 id="portfolio-hub-title">Every chapter has its own page</h2>
          <p>Choose a section to read the full story, browse the gallery, watch selected work, or get in touch.</p>
        </div>
        <div className="portfolio-hub-grid">
          <PortfolioHubCard
            href="/portfolio"
            title={overviewTitle}
            kicker="Start here"
            summary={overviewSummary}
            image={hero ? sectionImage(hero, byId) : ""}
            icon="portfolio"
            current
            overview
            motion={motionFor(theme, "hero")}
          />
          {sections.map((section) => (
            <PortfolioHubCard
              key={section.id}
              href={sectionHref(section, sections)}
              title={section.title || kindLabel(section.kind)}
              kicker={kindLabel(section.kind)}
              summary={sectionSummary(section, byId)}
              image={sectionImage(section, byId)}
              icon={KIND_ICONS[section.kind] || "folder"}
              motion={motionFor(theme, section.kind)}
            />
          ))}
        </div>
        {!sections.length && (
          <div className="portfolio-empty">
            <p>{owner ? "Add portfolio sections in the editor to build the navigation." : "The owner is preparing the portfolio chapters."}</p>
            {owner && <Link href="/studio/portfolio" className="btn btn-neon">Open editor</Link>}
          </div>
        )}
      </section>

      <PortfolioSignoff />
    </div>
  );
}

export function PortfolioSectionPage({ slug }: { slug: string }) {
  const { user, theme } = useApp();
  const { data, loading, error, setError, load } = usePortfolioData();
  const owner = user?.role === "OWNER";
  const rootRef = useRef<HTMLDivElement>(null);
  usePortfolioMotion(rootRef, theme, data ? `${slug}:${data.sections.length}` : "loading");

  if (loading || error || !data || (!data.published && !owner)) {
    return <PortfolioGuards loading={loading} error={error} load={load} owner={owner} published={Boolean(data?.published)} />;
  }

  const visible = data.sections.filter((section) => owner || (section.published && section.visible));
  const sections = visible.filter((section) => section.kind !== "hero");
  const section = sections.find((item) => sectionSlug(item, sections) === slug || item.id === slug);

  if (!section) {
    return (
      <div className="page">
        <EmptyState
          title="Portfolio section not found"
          body="This portfolio page does not exist or is no longer published."
          action={<Link href="/portfolio" className="btn btn-neon">Back to portfolio</Link>}
        />
      </div>
    );
  }

  const audioItems = data.productions.filter((item) => item.type === "AUDIO");
  const byId = new Map(data.productions.map((item) => [item.id, item]));
  const index = visible.indexOf(section);
  const position = sections.indexOf(section);
  const previous = sections.length > 1 ? sections[(position - 1 + sections.length) % sections.length] : null;
  const next = sections.length > 1 ? sections[(position + 1) % sections.length] : null;
  const rootProps = portfolioRootProps(theme);

  return (
    <div className="portfolio portfolio-subpage" ref={rootRef} {...rootProps}>
      <svg width="0" height="0" className="svg-defs" aria-hidden="true">
        <defs>
          <clipPath id="gad-heart-shape" clipPathUnits="objectBoundingBox">
            <path d="M0.5,0.96 C0.18,0.72 0,0.48 0.04,0.27 C0.1,0.03 0.34,0 0.5,0.2 C0.66,0 0.9,0.03 0.96,0.27 C1,0.48 0.82,0.72 0.5,0.96 Z" />
          </clipPath>
        </defs>
      </svg>

      {owner && !data.published && <PortfolioDraftBanner onPublished={load} setError={setError} />}

      <PortfolioNav sections={sections} currentId={section.id} />

      <header className="portfolio-page-head" {...motionFor(theme, section.kind)}>
        <Link href="/portfolio" className="portfolio-back-link"><Icon name="prev" size={13} /> All portfolio sections</Link>
        <span className="eyebrow">{kindLabel(section.kind)} · {String(index + 1).padStart(2, "0")}</span>
        <h1>{section.title || kindLabel(section.kind)}</h1>
        {owner && <Link href="/studio/portfolio" className="edit-chip"><Icon name="edit" size={14} /> Edit this section</Link>}
      </header>

      <div className="portfolio-page-body" {...motionFor(theme, section.kind)}>
        <PortfolioSectionView
          section={section}
          owner={owner}
          productions={data.productions}
          byId={byId}
          audioItems={audioItems}
          flat
        />
      </div>

      <nav className="portfolio-pager" aria-label="Portfolio pagination">
        <Link href="/portfolio" className="btn"><Icon name="portfolio" size={15} /> Portfolio home</Link>
        <div className="portfolio-pager-links">
          {previous && <Link href={sectionHref(previous, sections)} className="btn"><Icon name="prev" size={13} /> {previous.title}</Link>}
          {next && <Link href={sectionHref(next, sections)} className="btn">{next.title} <Icon name="chevron" size={13} /></Link>}
        </div>
      </nav>

      <PortfolioSignoff />
    </div>
  );
}

function PortfolioHero({
  section,
  owner,
  contactHref,
  motion,
}: {
  section: PortfolioSectionData;
  owner: boolean;
  contactHref?: string;
  motion?: MotionProps;
}) {
  const { theme } = useApp();
  const content = contentOf(section);
  const name = text(content.name, "Shingiro Gad");
  const title = text(content.title, "Filmmaker · Photographer · Creative Technologist");
  const intro = theme.homepageHeroText || text(content.intro);
  const email = text(content.email);
  const phone = text(content.phone);
  const whatsapp = text(content.whatsapp);
  const website = text(content.website);
  const background = theme.homepageHeroBackground || text(content.background);
  const heroBackgroundStyle = background
    ? {
        backgroundImage: `linear-gradient(90deg, rgba(0,0,0,${theme.homepageHeroBackgroundOpacity}), rgba(0,0,0,${Math.max(0.35, theme.homepageHeroBackgroundOpacity - 0.25)})), url(${background})`,
        backgroundPosition: theme.homepageHeroImagePosition,
        backgroundSize: theme.homepageHeroImageDisplay,
        padding: theme.homepageSpacing,
      } as React.CSSProperties
    : ({ padding: theme.homepageSpacing } as React.CSSProperties);
  const homepageLogoStyle = {
    width: theme.homepageLogoWidth,
    height: theme.homepageLogoHeight,
    objectFit: "contain" as const,
    opacity: theme.homepageLogoOpacity,
  };
  return (
    <section className="portfolio-hero" id="hero" style={heroBackgroundStyle}>
      {theme.homepageLogoMode === "behind" && theme.homepageLogo && (
        <img
          className="portfolio-homepage-logo behind"
          src={theme.homepageLogo}
          alt=""
          aria-hidden="true"
          style={{ ...homepageLogoStyle, left: `${theme.homepageLogoPositionX}%`, top: `${theme.homepageLogoPositionY}%` }}
        />
      )}
      <div className="portfolio-hero-copy" style={{ textAlign: theme.homepageHeroTextAlign }} {...motion}>
        {theme.homepageLogoMode === "front" && theme.homepageLogo && (
          <img className={`portfolio-homepage-logo front ${theme.homepageLogoPosition}`} src={theme.homepageLogo} alt="Gad Shingiro Portfolio" style={homepageLogoStyle} />
        )}
        <h1>{name}</h1>
        <p className="hero-title">{title}</p>
        {intro && <p className="portfolio-intro">{intro}</p>}
        <div className="hero-actions">
          {contactHref ? (
            <Link href={contactHref} className="btn btn-neon"><Icon name="comment" size={16} /> Get in touch</Link>
          ) : email ? (
            <a href={`mailto:${email}`} className="btn btn-neon"><Icon name="comment" size={16} /> Get in touch</a>
          ) : null}
          {email && contactHref && <a href={`mailto:${email}`} className="btn"><Icon name="user" size={16} /> Email</a>}
          {owner && <Link href="/studio/portfolio" className="btn"><Icon name="edit" size={16} /> Edit hero</Link>}
        </div>
        <div className="portfolio-socials">
          {phone && <a href={`tel:${phone}`}>Phone: {phone}</a>}
          {whatsapp && <a href={socialUrl(whatsapp, "https://wa.me/")} target="_blank" rel="noreferrer">WhatsApp</a>}
          {website && <a href={socialUrl(website, "https://")} target="_blank" rel="noreferrer">Website</a>}
        </div>
      </div>
      <div className="portfolio-hero-photo" {...motion}>
        <Photo
          src={text(content.photo)}
          shape={text(content.photoShape, "circle")}
          zoom={numberValue(content.photoZoom, 1)}
          x={numberValue(content.photoX, 50)}
          y={numberValue(content.photoY, 50)}
          alt={name}
        />
        <span className="photo-caption">Gad Shingiro · Gad Shingiro Portfolio</span>
      </div>
    </section>
  );
}

function PortfolioSectionView({
  section,
  owner,
  productions,
  byId,
  audioItems,
  flat = false,
}: {
  section: PortfolioSectionData;
  owner: boolean;
  productions: Item[];
  byId: Map<string, Item>;
  audioItems: Item[];
  flat?: boolean;
}) {
  const content = contentOf(section);
  const heading = text(content.heading, section.title);

  if (section.kind === "about") {
    const items = paragraphs(content.paragraphs);
    return (
      <SectionShell section={section} owner={owner} flat={flat}>
        <div className="portfolio-about">
          <div>
            {items.length ? items.map((paragraph, index) => <p key={index}>{paragraph}</p>) : <EmptySection owner={owner} label="biography" />}
          </div>
          <Photo src={text(content.image)} shape={text(content.imageShape, "rounded")} alt="About" />
        </div>
      </SectionShell>
    );
  }

  if (section.kind === "skills") {
    const groups = list(content.groups);
    return (
      <SectionShell section={section} owner={owner} flat={flat}>
        <h3 className="sr-only">{heading}</h3>
        {groups.length === 0 && <EmptySection owner={owner} label="skills" />}
        <div className="skill-groups">
          {groups.map((group, index) => (
            <div className="skill-group" key={index}>
              <h3>{text(group.name, "Skills")}</h3>
              <div className="skill-items">
                {list(group.items).map((skill, skillIndex) => (
                  <div className="skill-item" key={skillIndex}>
                    <div className="skill-item-head">
                      <strong>{text(skill.name)}</strong>
                      {skill.level !== undefined && skill.level !== "" && <span>{Number(skill.level) || 0}%</span>}
                    </div>
                    {text(skill.description) && <p>{text(skill.description)}</p>}
                    {skill.level !== undefined && skill.level !== "" && (
                      <div className="skill-bar"><span style={{ width: `${Math.max(0, Math.min(100, Number(skill.level) || 0))}%` }} /></div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </SectionShell>
    );
  }

  if (section.kind === "education" || section.kind === "experience") {
    const entries = list(content.entries);
    return (
      <SectionShell section={section} owner={owner} flat={flat}>
        {entries.length === 0 && <EmptySection owner={owner} label={section.kind} />}
        <div className="timeline">
          {entries.map((entry, index) => (
            <article className="timeline-item" key={index}>
              <span className="timeline-dot" />
              <div>
                <span className="timeline-date">{text(entry.start)}{text(entry.end) ? ` ΓÇö ${text(entry.end)}` : ""}</span>
                <h3>{text(entry.position, text(entry.qualification, "Entry"))}</h3>
                <p className="timeline-org">{text(entry.organization)}</p>
                {text(entry.description) && <p className="muted">{text(entry.description)}</p>}
              </div>
            </article>
          ))}
        </div>
      </SectionShell>
    );
  }

  if (section.kind === "achievements") {
    const entries = list(content.entries);
    return (
      <SectionShell section={section} owner={owner} flat={flat}>
        {entries.length === 0 && <EmptySection owner={owner} label="achievements" />}
        <div className="card-grid three">
          {entries.map((entry, index) => (
            <article className="portfolio-card" key={index}>
              {text(entry.image) && <img src={text(entry.image)} alt="" loading="lazy" />}
              <span className="muted small">{text(entry.date)}</span>
              <h3>{text(entry.title, "Achievement")}</h3>
              <p>{text(entry.description)}</p>
            </article>
          ))}
        </div>
      </SectionShell>
    );
  }

  if (section.kind === "certificates") {
    const entries = list(content.entries);
    return (
      <SectionShell section={section} owner={owner} flat={flat}>
        {entries.length === 0 && <EmptySection owner={owner} label="certificates" />}
        <div className="card-grid three">
          {entries.map((entry, index) => (
            <CertificateCard key={index} entry={entry} />
          ))}
        </div>
      </SectionShell>
    );
  }

  if (section.kind === "projects") {
    const ids = list<string>(content.productionIds);
    const selected = ids.map((id) => byId.get(id)).filter((item): item is Item => Boolean(item));
    return (
      <SectionShell section={section} owner={owner} flat={flat}>
        {selected.length === 0 && <EmptySection owner={owner} label="projects" />}
        <div className="feed-grid">{selected.map((item) => <ProductionCard key={item.id} production={item} />)}</div>
      </SectionShell>
    );
  }

  if (section.kind === "gallery") {
    const images = list(content.images);
    return (
      <SectionShell section={section} owner={owner} flat={flat}>
        {images.length === 0 && <EmptySection owner={owner} label="photographs" />}
        <PortfolioGallery images={images} />
      </SectionShell>
    );
  }

  if (section.kind === "services") {
    const items = list(content.items);
    return (
      <SectionShell section={section} owner={owner} flat={flat}>
        {items.length === 0 && <EmptySection owner={owner} label="services" />}
        <div className="card-grid three">
          {items.map((item, index) => (
            <article className="portfolio-card service-card" key={index}>
              <span className="service-icon"><Icon name="star" size={20} /></span>
              <h3>{text(item.name, "Service")}</h3>
              <p>{text(item.description)}</p>
            </article>
          ))}
        </div>
      </SectionShell>
    );
  }

  if (section.kind === "audio") {
    return <AudioSection section={section} owner={owner} byId={byId} audioItems={audioItems} content={content} flat={flat} />;
  }

  if (section.kind === "contact") {
    return (
      <SectionShell section={section} owner={owner} flat={flat}>
        <ContactSection content={content} />
      </SectionShell>
    );
  }

  const items = paragraphs(content.paragraphs);
  return (
    <SectionShell section={section} owner={owner}>
      {items.length ? items.map((paragraph, index) => <p key={index}>{paragraph}</p>) : <EmptySection owner={owner} label="content" />}
    </SectionShell>
  );
}

// Portfolio audio uses the global soundtrack player.
function AudioSection({
  section,
  owner,
  content,
  byId,
  audioItems,
  flat = false,
}: {
  section: PortfolioSectionData;
  owner: boolean;
  content: Content;
  byId: Map<string, Item>;
  audioItems: Item[];
  flat?: boolean;
}) {
  const { music } = useApp();
  const ids = list<string>(content.productionIds);
  const tracks = ids.map((id) => byId.get(id)).filter((item): item is Item => Boolean(item) && item!.type === "AUDIO");
  return (
    <SectionShell section={section} owner={owner} flat={flat}>
      {tracks.length === 0 && <EmptySection owner={owner} label="audio showcase" />}
      <div className="portfolio-audio">
        {tracks.map((track) => (
          <div className={cx("portfolio-audio-row", music.current?.id === track.id && "active")} key={track.id}>
            <button
              type="button"
              className="audio-play"
              aria-label={`Play ${track.title}`}
              onClick={() => {
                const queue = [...new Map([...tracks, ...audioItems].map((item) => [item.id, item])).values()];
                if (music.current?.id === track.id) music.toggle();
                else music.playFromQueue(queue, track);
              }}
            >
              <Icon name={music.current?.id === track.id && music.playing ? "pause" : "play"} />
            </button>
            <span className="audio-cover">{track.thumbnailUrl ? <img src={track.thumbnailUrl} alt="" /> : <Icon name="music" size={18} />}</span>
            <div>
              <strong>{track.title}</strong>
              <small>{track.artist || "Gad Shingiro Portfolio"} · {fmtDuration(track.duration)}</small>
            </div>
            <button type="button" className="link-btn" onClick={() => music.openLibrary()}>Library</button>
          </div>
        ))}
      </div>
    </SectionShell>
  );
}

function CertificateCard({ entry }: { entry: Content }) {
  const [open, setOpen] = useState(false);
  const image = text(entry.image);
  return (
    <>
      <article className="portfolio-card certificate-card">
        {image ? <button type="button" className="cert-image" onClick={() => setOpen(true)}><img src={image} alt="" loading="lazy" /></button> : <span className="cert-placeholder"><Icon name="star" size={24} /></span>}
        <span className="muted small">{text(entry.date)}</span>
        <h3>{text(entry.title, "Certificate")}</h3>
        <p className="muted small">{text(entry.organization)}</p>
        {text(entry.description) && <p>{text(entry.description)}</p>}
        {text(entry.document) && <a className="link-btn" href={text(entry.document)} target="_blank" rel="noreferrer">Open document</a>}
      </article>
      {open && image && (
        <Modal title={text(entry.title, "Certificate")} subtitle={text(entry.organization)} onClose={() => setOpen(false)} wide>
          <img className="full-image" src={image} alt={text(entry.title, "Certificate")} />
        </Modal>
      )}
    </>
  );
}

function PortfolioGallery({ images }: { images: Content[] }) {
  const photos = images.filter((item) => text(item.url).trim());
  const [open, setOpen] = useState<number | null>(null);
  const [limit, setLimit] = useState(24);
  const shown = photos.slice(0, limit);

  useEffect(() => {
    if (open === null || photos.length < 2) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        setOpen((value) => (value === null ? null : (value - 1 + photos.length) % photos.length));
      }
      if (event.key === "ArrowRight") {
        event.preventDefault();
        setOpen((value) => (value === null ? null : (value + 1) % photos.length));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, photos.length]);

  if (!photos.length) return null;
  const image = open !== null ? photos[open] : null;

  return (
    <>
      <div className="portfolio-gallery">
        {shown.map((item, index) => {
          const caption = text(item.caption);
          return (
            <button
              key={`${text(item.url)}-${index}`}
              type="button"
              className="portfolio-gallery-item"
              onClick={() => setOpen(index)}
              aria-label={caption ? `Open photograph: ${caption}` : `Open photograph ${index + 1}`}
            >
              <img src={text(item.url)} alt={caption || `Photograph ${index + 1}`} loading="lazy" decoding="async" />
              {caption && <span className="gallery-caption">{caption}</span>}
            </button>
          );
        })}
      </div>
      {photos.length > limit && (
        <div className="portfolio-gallery-foot">
          <button type="button" className="btn" onClick={() => setLimit((value) => value + 24)}>
            Show {Math.min(24, photos.length - limit)} more photographs
          </button>
        </div>
      )}
      {image && open !== null && (
        <Modal
          title={text(image.caption, "Photograph")}
          subtitle={`${open + 1} of ${photos.length}`}
          onClose={() => setOpen(null)}
          wide
          footer={
            <div className="modal-nav">
              <button type="button" className="btn" onClick={() => setOpen((value) => (value === null ? null : (value - 1 + photos.length) % photos.length))} disabled={photos.length < 2}>Previous</button>
              <span className="muted small">{open + 1} / {photos.length}</span>
              <button type="button" className="btn" onClick={() => setOpen((value) => (value === null ? null : (value + 1) % photos.length))} disabled={photos.length < 2}>Next</button>
              <a className="btn" href={text(image.url)} target="_blank" rel="noreferrer">Open original</a>
            </div>
          }
        >
          <img className="full-image" src={text(image.url)} alt={text(image.caption, "Photograph")} />
          {text(image.caption) && <p className="muted center">{text(image.caption)}</p>}
        </Modal>
      )}
    </>
  );
}

function ContactSection({ content }: { content: Content }) {
  const { user, toast } = useApp();
  const [name, setName] = useState(user?.name || "");
  const [email, setEmail] = useState(user?.email || "");
  const [body, setBody] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const showForm = content.showForm !== false;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await api("/api/contact", { method: "POST", body: JSON.stringify({ name, email, body }) });
      setSent(true);
      setBody("");
      toast("Message sent to the owner.", "success");
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not send message.", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="portfolio-contact">
      <div>
        <h3>Let&apos;s create something worth keeping.</h3>
        <div className="contact-methods">
          {text(content.email) && <a href={`mailto:${text(content.email)}`} className="btn"><Icon name="mail" size={16} /> {text(content.email)}</a>}
          {text(content.phone) && <a href={`tel:${text(content.phone)}`} className="btn"><Icon name="phone" size={16} /> {text(content.phone)}</a>}
          {text(content.whatsapp) && <a href={socialUrl(text(content.whatsapp), "https://wa.me/")} target="_blank" rel="noreferrer" className="btn"><Icon name="comment" size={16} /> WhatsApp</a>}
          {text(content.instagram) && <a href={socialUrl(text(content.instagram), "https://instagram.com/")} target="_blank" rel="noreferrer" className="btn"><Icon name="instagram" size={16} /> Instagram</a>}
        </div>
      </div>
      {showForm && (
        <form className="contact-form" onSubmit={submit}>
          {sent ? (
            <div className="success-box"><Icon name="check" /> Your message was sent. The owner will reply by email.</div>
          ) : (
            <>
              <label className="field"><span>Name</span><input value={name} onChange={(event) => setName(event.target.value)} required maxLength={100} /></label>
              <label className="field"><span>Email</span><input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required maxLength={254} /></label>
              <label className="field"><span>Message</span><textarea rows={4} value={body} onChange={(event) => setBody(event.target.value)} required maxLength={4000} /></label>
              <button type="submit" className="btn btn-neon" disabled={busy}>{busy ? "SendingΓÇª" : "Send message"}</button>
            </>
          )}
        </form>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Owner portfolio editor                                                     */
/* -------------------------------------------------------------------------- */

const KINDS = [
  ["hero", "Hero / introduction"],
  ["about", "About me"],
  ["skills", "Skills"],
  ["education", "Education"],
  ["experience", "Work experience"],
  ["achievements", "Achievements"],
  ["certificates", "Certificates"],
  ["projects", "Projects & productions"],
  ["gallery", "The Visual Experience gallery"],
  ["services", "Services"],
  ["audio", "Audio showcase"],
  ["contact", "Contact"],
  ["custom", "Custom section"],
];

function defaultContent(kind: string): Content {
  switch (kind) {
    case "hero": return { name: "Shingiro Gad", title: "Filmmaker · Photographer · Creative Technologist", intro: "", photo: "", background: "", photoShape: "circle", photoZoom: 1, photoX: 50, photoY: 50, email: "", phone: "", whatsapp: "", website: "" };
    case "about": return { heading: "About Me", paragraphs: [], image: "", imageShape: "rounded" };
    case "skills": return { heading: "Skills & Expertise", groups: [{ name: "Technical skills", items: [{ name: "", description: "", level: 80 }] }] };
    case "education": return { heading: "Education", entries: [{ organization: "", qualification: "", start: "", end: "", description: "" }] };
    case "experience": return { heading: "Work Experience", entries: [{ organization: "", position: "", start: "", end: "", description: "" }] };
    case "achievements": return { heading: "Achievements & Awards", entries: [{ title: "", description: "", date: "", image: "" }] };
    case "certificates": return { heading: "Certificates", entries: [{ title: "", organization: "", date: "", description: "", image: "", document: "" }] };
    case "projects": return { heading: "Projects & Productions", productionIds: [] };
    case "gallery": return { heading: "The Visual Experience", images: [] };
    case "services": return { heading: "Services", items: [{ name: "", description: "" }] };
    case "audio": return { heading: "Audio Showcase", productionIds: [] };
    case "contact": return { heading: "Contact", email: "", phone: "", whatsapp: "", instagram: "", location: "", showForm: true };
    default: return { heading: "New section", paragraphs: [] };
  }
}

function FileButton({
  label,
  accept,
  kind,
  onUploaded,
}: {
  label: string;
  accept: string;
  kind: UploadKind;
  onUploaded: (url: string) => void;
}) {
  const { config, toast } = useApp();
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const choose = () => inputRef.current?.click();
  const onChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy(true);
    try {
      const result = await uploadFile(file, kind, config.storage);
      onUploaded(result.url);
      toast("File uploaded.", "success");
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Upload failed.", "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" className="btn small" onClick={choose} disabled={busy}>{busy ? "UploadingΓÇª" : label}</button>
      <input ref={inputRef} type="file" accept={accept} onChange={onChange} hidden />
    </>
  );
}

export function PortfolioEditor() {
  const { user, toast } = useApp();
  const [data, setData] = useState<PortfolioData | null>(null);
  const [sections, setSections] = useState<PortfolioSectionData[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [addKind, setAddKind] = useState("about");
  const [assets, setAssets] = useState<Item[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [portfolio, content] = await Promise.all([
        api<PortfolioData>("/api/portfolio"),
        api<{ items: Item[] }>("/api/content?limit=48"),
      ]);
      setData(portfolio);
      setSections(portfolio.sections);
      setAssets(content.items);
      setSelectedId((previous) => previous && portfolio.sections.some((s) => s.id === previous) ? previous : portfolio.sections[0]?.id || null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load the portfolio editor.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user?.role === "OWNER") void load();
    else setLoading(false);
  }, [user, load]);

  const selected = useMemo(() => sections.find((section) => section.id === selectedId) || null, [sections, selectedId]);
  const content = selected ? contentOf(selected) : {};

  if (!user) {
    return <div className="page"><EmptyState title="Owner sign-in required" body="The portfolio editor is private." action={<Link href="/login" className="btn btn-neon">Sign in</Link>} /></div>;
  }
  if (user.role !== "OWNER") {
    return <div className="page"><EmptyState title="Owner access only" body="You are signed in as a viewer. Portfolio editing is restricted to the owner." /></div>;
  }

  const updateContent = (updater: Content | ((current: Content) => Content)) => {
    if (!selected) return;
    setSections((previous) => previous.map((section) => {
      if (section.id !== selected.id) return section;
      const current = contentOf(section);
      const next = typeof updater === "function" ? updater(current) : updater;
      return { ...section, draftContent: next, content: section.content };
    }));
  };
  const updateTitle = (title: string) => {
    if (!selected) return;
    setSections((previous) => previous.map((section) => section.id === selected.id ? { ...section, title } : section));
  };

  const saveSection = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      await api("/api/portfolio", { method: "PATCH", body: JSON.stringify({ id: selected.id, title: selected.title, content }) });
      toast("Section saved as draft.", "success");
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not save section.", "error");
    } finally {
      setBusy(false);
    }
  };

  const move = async (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= sections.length) return;
    const next = [...sections];
    [next[index], next[target]] = [next[target], next[index]];
    setSections(next);
    try {
      await api("/api/portfolio/reorder", { method: "POST", body: JSON.stringify({ ids: next.map((section) => section.id) }) });
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not reorder sections.", "error");
      await load();
    }
  };

  const toggleVisible = async (section: PortfolioSectionData) => {
    try {
      await api("/api/portfolio", { method: "PATCH", body: JSON.stringify({ id: section.id, visible: !section.visible }) });
      setSections((previous) => previous.map((item) => item.id === section.id ? { ...item, visible: !item.visible } : item));
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not change visibility.", "error");
    }
  };

  const remove = async (section: PortfolioSectionData) => {
    if (!window.confirm(`Remove the ΓÇ£${section.title}ΓÇ¥ section? The published snapshot will also be removed.`)) return;
    try {
      await api(`/api/portfolio?id=${encodeURIComponent(section.id)}`, { method: "DELETE" });
      setSections((previous) => previous.filter((item) => item.id !== section.id));
      setSelectedId((previous) => previous === section.id ? null : previous);
      toast("Section removed.", "success");
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not remove section.", "error");
    }
  };

  const addSection = async () => {
    setBusy(true);
    try {
      const result = await api<{ section: PortfolioSectionData }>("/api/portfolio", {
        method: "POST",
        body: JSON.stringify({ kind: addKind, title: KINDS.find(([kind]) => kind === addKind)?.[1] || "New section", content: defaultContent(addKind) }),
      });
      setSections((previous) => [...previous, result.section]);
      setSelectedId(result.section.id);
      toast("Section added.", "success");
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not add section.", "error");
    } finally {
      setBusy(false);
    }
  };

  const publish = async () => {
    setBusy(true);
    try {
      // One atomic request: every section in the editor is saved as both the
      // draft and the public snapshot, so nothing is lost between requests.
      const result = await api<{ changed?: boolean }>("/api/portfolio/publish", {
        method: "POST",
        body: JSON.stringify({
          sections: sections.map((section) => ({
            id: section.id,
            title: section.title,
            content: contentOf(section),
            visible: section.visible,
          })),
        }),
      });
      toast(result?.changed === false ? "Portfolio is already up to date." : "Portfolio published. Visitors can now see it.", "success");
      await load();
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not publish portfolio.", "error");
    } finally {
      setBusy(false);
    }
  };

  const unpublish = async () => {
    setBusy(true);
    try {
      await api("/api/portfolio/unpublish", { method: "POST" });
      toast("Portfolio hidden from visitors. Drafts are preserved.", "success");
      await load();
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not unpublish portfolio.", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page studio-page">
      <header className="page-head">
        <div>
          <span className="eyebrow"><span className={cx("live-dot", data?.published && "on")} /> Portfolio editor</span>
          <h1>Professional portfolio</h1>
          <p className="muted">{data?.published ? "Published to visitors." : "Not published. Only you can preview this portfolio."}</p>
        </div>
        <div className="head-tools">
          <Link href="/portfolio" className="btn"><Icon name="eye" size={16} /> Preview</Link>
          <button type="button" className="btn btn-neon" onClick={publish} disabled={busy}>Publish portfolio</button>
          {data?.published && <button type="button" className="btn" onClick={unpublish} disabled={busy}>Unpublish</button>}
        </div>
      </header>

      {loading && <Loading label="Loading editorΓÇª" />}
      {error && <ErrorState message={error} retry={load} />}

      {!loading && !error && (
        <div className="editor-layout">
          <aside className="editor-side">
            <div className="editor-side-head">
              <h2>Sections</h2>
              <span className="muted small">{sections.length}</span>
            </div>
            <div className="editor-section-list">
              {sections.map((section, index) => (
                <div key={section.id} className={cx("editor-section-item", section.id === selectedId && "active", !section.visible && "hidden-section")}>
                  <button type="button" className="editor-section-name" onClick={() => setSelectedId(section.id)}>
                    <span className="drag-dots">Γï«Γï«</span>
                    <span>
                      <strong>{section.title}</strong>
                      <small>{section.kind}{section.published ? " · published" : " · draft"}</small>
                    </span>
                  </button>
                  <div className="editor-section-tools">
                    <button type="button" className="icon-btn tiny" onClick={() => move(index, -1)} aria-label="Move up"><Icon name="chevron" size={13} className="rotate-up" /></button>
                    <button type="button" className="icon-btn tiny" onClick={() => move(index, 1)} aria-label="Move down"><Icon name="chevron" size={13} className="rotate-down" /></button>
                    <button type="button" className="icon-btn tiny" onClick={() => toggleVisible(section)} aria-label={section.visible ? "Hide section" : "Show section"}><Icon name={section.visible ? "eye" : "lock"} size={13} /></button>
                    <button type="button" className="icon-btn tiny danger" onClick={() => remove(section)} aria-label="Remove section"><Icon name="trash" size={13} /></button>
                  </div>
                </div>
              ))}
            </div>
            <div className="editor-add">
              <select value={addKind} onChange={(event) => setAddKind(event.target.value)} aria-label="Section type">
                {KINDS.map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
              </select>
              <button type="button" className="btn" onClick={addSection} disabled={busy}><Icon name="plus" size={15} /> Add section</button>
            </div>
          </aside>

          <div className="editor-main">
            {!selected ? (
              <EmptyState title="Select a section" body="Choose a section on the left or add a new one." />
            ) : (
              <>
                <div className="editor-toolbar">
                  <div>
                    <input className="title-input" value={selected.title} onChange={(event) => updateTitle(event.target.value)} aria-label="Section title" />
                    <p className="muted small">Section type: {selected.kind} · {selected.published ? "has a published snapshot" : "draft only"}</p>
                  </div>
                  <div className="button-row">
                    <button type="button" className="btn btn-neon" onClick={saveSection} disabled={busy}>{busy ? "SavingΓÇª" : "Save draft"}</button>
                  </div>
                </div>
                <div className="editor-form">
                  <SectionEditor kind={selected.kind} content={content} onChange={updateContent} assets={assets} />
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------- section forms ---------------------------- */

function Field({ label, value, onChange, textarea, rows = 3, placeholder, type = "text" }: {
  label: string;
  value: string | number;
  onChange: (value: string) => void;
  textarea?: boolean;
  rows?: number;
  placeholder?: string;
  type?: string;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {textarea ? (
        <textarea rows={rows} value={String(value ?? "")} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} />
      ) : (
        <input type={type} value={String(value ?? "")} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} />
      )}
    </label>
  );
}

function RowCard({ children, onRemove, title }: { children: React.ReactNode; onRemove: () => void; title: string }) {
  return (
    <div className="editor-row-card">
      <div className="editor-row-head">
        <strong>{title}</strong>
        <button type="button" className="icon-btn tiny danger" onClick={onRemove} aria-label="Remove entry"><Icon name="trash" size={14} /></button>
      </div>
      {children}
    </div>
  );
}

function SectionEditor({
  kind,
  content,
  onChange,
  assets,
}: {
  kind: string;
  content: Content;
  onChange: (updater: (current: Content) => Content) => void;
  assets: Item[];
}) {
  const set = (patch: Content) => onChange((current) => ({ ...current, ...patch }));
  const paragraphsValue = paragraphs(content.paragraphs);

  if (kind === "hero") {
    return (
      <>
        <div className="form-grid two">
          <Field label="Full name" value={content.name || ""} onChange={(value) => set({ name: value })} />
          <Field label="Professional title" value={content.title || ""} onChange={(value) => set({ title: value })} />
        </div>
        <Field label="Short introduction" textarea rows={4} value={content.intro || ""} onChange={(value) => set({ intro: value })} />
        <div className="form-grid two">
          <Field label="Email" value={content.email || ""} onChange={(value) => set({ email: value })} />
          <Field label="Phone number" value={content.phone || ""} onChange={(value) => set({ phone: value })} />
          <Field label="WhatsApp (number or link)" value={content.whatsapp || ""} onChange={(value) => set({ whatsapp: value })} />
          <Field label="Website" value={content.website || ""} onChange={(value) => set({ website: value })} />
        </div>
        <div className="image-editor">
          <Photo src={content.photo} shape={content.photoShape || "circle"} zoom={numberValue(content.photoZoom, 1)} x={numberValue(content.photoX, 50)} y={numberValue(content.photoY, 50)} />
          <div className="image-editor-controls">
            <Field
              label="Profile image URL (preferred)"
              value={content.photo || ""}
              onChange={(value) => set({ photo: value.trim() })}
              placeholder="https://example.com/profile-photo.jpg"
            />
            <div className="button-row">
              <FileButton label="Or upload profile photograph" accept="image/*" kind="image" onUploaded={(url) => set({ photo: url })} />
              {content.photo && <button type="button" className="btn small danger" onClick={() => set({ photo: "" })}>Remove</button>}
            </div>
            <label className="field"><span>Shape / mask</span>
              <select value={content.photoShape || "circle"} onChange={(event) => set({ photoShape: event.target.value })}>
                {SHAPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label className="range-field"><span>Zoom {Number(content.photoZoom || 1).toFixed(2)}├ù</span><input type="range" min={1} max={2.5} step={0.01} value={numberValue(content.photoZoom, 1)} onChange={(event) => set({ photoZoom: Number(event.target.value) })} /></label>
            <label className="range-field"><span>Horizontal position {numberValue(content.photoX, 50)}%</span><input type="range" min={0} max={100} value={numberValue(content.photoX, 50)} onChange={(event) => set({ photoX: Number(event.target.value) })} /></label>
            <label className="range-field"><span>Vertical position {numberValue(content.photoY, 50)}%</span><input type="range" min={0} max={100} value={numberValue(content.photoY, 50)} onChange={(event) => set({ photoY: Number(event.target.value) })} /></label>
          </div>
        </div>
        <Field
          label="Hero background image URL (preferred)"
          value={content.background || ""}
          onChange={(value) => set({ background: value.trim() })}
          placeholder="https://example.com/hero-background.jpg"
        />
        <div className="button-row">
          <FileButton label="Or upload background photograph" accept="image/*" kind="image" onUploaded={(url) => set({ background: url })} />
          {content.background && <button type="button" className="btn small danger" onClick={() => set({ background: "" })}>Remove background</button>}
        </div>
      </>
    );
  }

  if (kind === "about") {
    return (
      <>
        <Field label="Heading" value={content.heading || ""} onChange={(value) => set({ heading: value })} />
        <label className="field">
          <span>Biography (separate paragraphs with a blank line)</span>
          <textarea rows={8} value={paragraphsValue.join("\n\n")} onChange={(event) => set({ paragraphs: event.target.value.split(/\n\s*\n/).map((item) => item.trim()).filter(Boolean) })} />
        </label>
        <div className="image-editor">
          <Photo src={content.image} shape={content.imageShape || "rounded"} />
          <div className="image-editor-controls">
            <Field
              label="Photograph image URL (preferred)"
              value={content.image || ""}
              onChange={(value) => set({ image: value.trim() })}
              placeholder="https://example.com/about-photo.jpg"
            />
            <div className="button-row">
              <FileButton label="Or upload photograph" accept="image/*" kind="image" onUploaded={(url) => set({ image: url })} />
              {content.image && <button type="button" className="btn small danger" onClick={() => set({ image: "" })}>Remove</button>}
            </div>
            <label className="field"><span>Shape / mask</span>
              <select value={content.imageShape || "rounded"} onChange={(event) => set({ imageShape: event.target.value })}>
                {SHAPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          </div>
        </div>
      </>
    );
  }

  if (kind === "skills") {
    const groups = list(content.groups);
    const updateGroup = (index: number, patch: Content) => set({ groups: groups.map((group, groupIndex) => groupIndex === index ? { ...group, ...patch } : group) });
    return (
      <>
        <Field label="Heading" value={content.heading || ""} onChange={(value) => set({ heading: value })} />
        {groups.map((group, groupIndex) => (
          <RowCard key={groupIndex} title={group.name || `Group ${groupIndex + 1}`} onRemove={() => set({ groups: groups.filter((_, index) => index !== groupIndex) })}>
            <Field label="Group name" value={group.name || ""} onChange={(value) => updateGroup(groupIndex, { name: value })} />
            <div className="stack">
              {list(group.items).map((skill, skillIndex) => (
                <div className="sub-row" key={skillIndex}>
                  <div className="form-grid two">
                    <Field label="Skill" value={skill.name || ""} onChange={(value) => updateGroup(groupIndex, { items: list(group.items).map((item, index) => index === skillIndex ? { ...item, name: value } : item) })} />
                    <Field label="Proficiency %" type="number" value={skill.level ?? ""} onChange={(value) => updateGroup(groupIndex, { items: list(group.items).map((item, index) => index === skillIndex ? { ...item, level: value === "" ? "" : Number(value) } : item) })} />
                  </div>
                  <Field label="Description" value={skill.description || ""} onChange={(value) => updateGroup(groupIndex, { items: list(group.items).map((item, index) => index === skillIndex ? { ...item, description: value } : item) })} />
                  <button type="button" className="link-btn danger" onClick={() => updateGroup(groupIndex, { items: list(group.items).filter((_, index) => index !== skillIndex) })}>Remove skill</button>
                </div>
              ))}
            </div>
            <button type="button" className="btn small" onClick={() => updateGroup(groupIndex, { items: [...list(group.items), { name: "", description: "", level: 80 }] })}><Icon name="plus" size={14} /> Add skill</button>
          </RowCard>
        ))}
        <button type="button" className="btn" onClick={() => set({ groups: [...groups, { name: "New group", items: [{ name: "", description: "", level: 80 }] }] })}><Icon name="plus" size={15} /> Add skill group</button>
      </>
    );
  }

  if (kind === "education" || kind === "experience") {
    const entries = list(content.entries);
    const updateEntry = (index: number, patch: Content) => set({ entries: entries.map((entry, entryIndex) => entryIndex === index ? { ...entry, ...patch } : entry) });
    return (
      <>
        <Field label="Heading" value={content.heading || ""} onChange={(value) => set({ heading: value })} />
        {entries.map((entry, index) => (
          <RowCard key={index} title={`${entry.organization || "Entry"} ${entry.start ? `· ${entry.start}` : ""}`} onRemove={() => set({ entries: entries.filter((_, entryIndex) => entryIndex !== index) })}>
            <div className="form-grid two">
              <Field label={kind === "education" ? "Institution" : "Organization"} value={entry.organization || ""} onChange={(value) => updateEntry(index, { organization: value })} />
              <Field label={kind === "education" ? "Qualification" : "Position"} value={entry.position || entry.qualification || ""} onChange={(value) => updateEntry(index, { [kind === "education" ? "qualification" : "position"]: value })} />
              <Field label="Start date" value={entry.start || ""} onChange={(value) => updateEntry(index, { start: value })} placeholder="2024" />
              <Field label="End date (optional)" value={entry.end || ""} onChange={(value) => updateEntry(index, { end: value })} placeholder="Present" />
            </div>
            <Field label="Description" textarea value={entry.description || ""} onChange={(value) => updateEntry(index, { description: value })} />
          </RowCard>
        ))}
        <button type="button" className="btn" onClick={() => set({ entries: [...entries, { organization: "", position: "", qualification: "", start: "", end: "", description: "" }] })}><Icon name="plus" size={15} /> Add {kind} entry</button>
      </>
    );
  }

  if (kind === "achievements" || kind === "certificates") {
    const entries = list(content.entries);
    const updateEntry = (index: number, patch: Content) => set({ entries: entries.map((entry, entryIndex) => entryIndex === index ? { ...entry, ...patch } : entry) });
    return (
      <>
        <Field label="Heading" value={content.heading || ""} onChange={(value) => set({ heading: value })} />
        {entries.map((entry, index) => (
          <RowCard key={index} title={entry.title || `${kind === "achievements" ? "Achievement" : "Certificate"} ${index + 1}`} onRemove={() => set({ entries: entries.filter((_, entryIndex) => entryIndex !== index) })}>
            <div className="form-grid two">
              <Field label="Title" value={entry.title || ""} onChange={(value) => updateEntry(index, { title: value })} />
              <Field label="Date" value={entry.date || ""} onChange={(value) => updateEntry(index, { date: value })} placeholder="2025" />
              <Field label="Issuing organization" value={entry.organization || ""} onChange={(value) => updateEntry(index, { organization: value })} />
            </div>
            <Field label="Description" textarea value={entry.description || ""} onChange={(value) => updateEntry(index, { description: value })} />
            <div className="button-row">
              <FileButton label={entry.image ? "Replace image" : "Upload image"} accept="image/*" kind="image" onUploaded={(url) => updateEntry(index, { image: url })} />
              {entry.image && <button type="button" className="btn small danger" onClick={() => updateEntry(index, { image: "" })}>Remove image</button>}
              {kind === "certificates" && <FileButton label="Upload document (PDF)" accept="application/pdf,image/*" kind="document" onUploaded={(url) => updateEntry(index, { document: url })} />}
            </div>
            <Field
              label={`${kind === "achievements" ? "Achievement" : "Certificate"} image URL`}
              value={entry.image || ""}
              onChange={(value) => updateEntry(index, { image: value.trim() })}
              placeholder="https://example.com/award-or-certificate.jpg"
            />
            {kind === "certificates" && (
              <Field
                label="Certificate document URL"
                value={entry.document || ""}
                onChange={(value) => updateEntry(index, { document: value.trim() })}
                placeholder="https://example.com/certificate.pdf"
              />
            )}
            {entry.image && <img className="editor-preview-image" src={entry.image} alt="" />}
          </RowCard>
        ))}
        <button type="button" className="btn" onClick={() => set({ entries: [...entries, { title: "", organization: "", date: "", description: "", image: "", document: "" }] })}><Icon name="plus" size={15} /> Add {kind === "achievements" ? "achievement" : "certificate"}</button>
      </>
    );
  }

  if (kind === "projects" || kind === "audio") {
    const selectedIds = list<string>(content.productionIds);
    const pool = assets.filter((item) => kind === "audio" ? item.type === "AUDIO" : item.type !== "AUDIO" && item.type !== "IMAGE");
    return (
      <>
        <Field label="Heading" value={content.heading || ""} onChange={(value) => set({ heading: value })} />
        <div className="asset-picker">
          {pool.length === 0 && <p className="muted small">No published productions available yet.</p>}
          {pool.map((item) => {
            const checked = selectedIds.includes(item.id);
            return (
              <label key={item.id} className={cx("asset-option", checked && "active")}>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => set({ productionIds: checked ? selectedIds.filter((id) => id !== item.id) : [...selectedIds, item.id] })}
                />
                <span className="asset-thumb">{item.thumbnailUrl ? <img src={item.thumbnailUrl} alt="" /> : <Icon name="video" size={16} />}</span>
                <span><strong>{item.title}</strong><small>{item.type} · {item.category}</small></span>
              </label>
            );
          })}
        </div>
      </>
    );
  }

  if (kind === "gallery") {
    const images = list(content.images);
    const updateImage = (index: number, patch: Content) => set({ images: images.map((image, imageIndex) => imageIndex === index ? { ...image, ...patch } : image) });
    return (
      <>
        <Field label="Heading" value={content.heading || ""} onChange={(value) => set({ heading: value })} />
        {images.map((image, index) => (
          <RowCard key={index} title={image.caption || `Photograph ${index + 1}`} onRemove={() => set({ images: images.filter((_, imageIndex) => imageIndex !== index) })}>
            <Field label="Caption" value={image.caption || ""} onChange={(value) => updateImage(index, { caption: value })} />
            <Field label="Image URL" value={image.url || ""} onChange={(value) => updateImage(index, { url: value })} />
            <div className="button-row">
              <FileButton label={image.url ? "Replace photograph" : "Upload photograph"} accept="image/*" kind="image" onUploaded={(url) => updateImage(index, { url })} />
              {image.url && <img className="editor-preview-image" src={image.url} alt="" />}
            </div>
          </RowCard>
        ))}
        <button type="button" className="btn" onClick={() => set({ images: [...images, { url: "", caption: "" }] })}><Icon name="plus" size={15} /> Add photograph</button>
      </>
    );
  }

  if (kind === "services") {
    const items = list(content.items);
    const updateItem = (index: number, patch: Content) => set({ items: items.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item) });
    return (
      <>
        <Field label="Heading" value={content.heading || ""} onChange={(value) => set({ heading: value })} />
        {items.map((item, index) => (
          <RowCard key={index} title={item.name || `Service ${index + 1}`} onRemove={() => set({ items: items.filter((_, itemIndex) => itemIndex !== index) })}>
            <Field label="Service name" value={item.name || ""} onChange={(value) => updateItem(index, { name: value })} />
            <Field label="Description" textarea value={item.description || ""} onChange={(value) => updateItem(index, { description: value })} />
          </RowCard>
        ))}
        <button type="button" className="btn" onClick={() => set({ items: [...items, { name: "", description: "" }] })}><Icon name="plus" size={15} /> Add service</button>
      </>
    );
  }

  if (kind === "contact") {
    return (
      <>
        <Field label="Heading" value={content.heading || ""} onChange={(value) => set({ heading: value })} />
        <div className="form-grid two">
          <Field label="Email" value={content.email || ""} onChange={(value) => set({ email: value })} />
          <Field label="Phone number" value={content.phone || ""} onChange={(value) => set({ phone: value })} />
          <Field label="WhatsApp (number or link)" value={content.whatsapp || ""} onChange={(value) => set({ whatsapp: value })} />
          <Field label="Instagram (username or link)" value={content.instagram || ""} onChange={(value) => set({ instagram: value })} />
          <Field label="Location" value={content.location || ""} onChange={(value) => set({ location: value })} />
        </div>
        <label className="toggle-row"><input type="checkbox" checked={content.showForm !== false} onChange={(event) => set({ showForm: event.target.checked })} /><span>Show the contact form</span></label>
      </>
    );
  }

  return (
    <>
      <Field label="Heading" value={content.heading || ""} onChange={(value) => set({ heading: value })} />
      <label className="field">
        <span>Content (separate paragraphs with a blank line)</span>
        <textarea rows={8} value={paragraphsValue.join("\n\n")} onChange={(event) => set({ paragraphs: event.target.value.split(/\n\s*\n/).map((item) => item.trim()).filter(Boolean) })} />
      </label>
    </>
  );
}
