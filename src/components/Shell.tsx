"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  api,
  cx,
  fmtDate,
  googleFontUrlFor,
  type NotificationItem,
  type Production,
  type ThemeConfig,
  type UserPublic,
} from "@/lib/client";

export type SiteConfig = {
  storage: "blob" | "local";
  r2Enabled?: boolean;
  storageProviders?: { vercelBlob?: boolean; cloudflareR2?: boolean; local?: boolean };
  streamingConfigured: boolean;
  livekitMissing: string[];
  maxUploadMb: number;
  site: { name?: string; ownerName?: string; tagline?: string };
  portfolioPublished: boolean;
};

export const FALLBACK_THEME: ThemeConfig = {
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
  bg: "#090A0F",
  sidebarBg: "#0E1017",
  cardBg: "#12141B",
  inputBg: "#0B0D12",
  border: "#1F232C",
  text: "#E7ECEF",
  muted: "#8A94A6",
  heading: "#FFFFFF",
  link: "#D7DEE6",
  textColor: "",
  mutedTextColor: "",
  scrollbarColor: "",
  accent: "#1FDCC4",
  buttonBg: "#151922",
  buttonText: "#FFFFFF",
  portfolioButtonBorder: "#1FDCC4",
  portfolioButtonFont: "'Inter', 'Segoe UI', Arial, sans-serif",
  portfolioHeadingFont: "'Helvetica Neue', Arial, sans-serif",
  portfolioBodyFont: "'Inter', 'Segoe UI', Arial, sans-serif",
  glowColor: "#1FDCC4",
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
  buttonStyle: "solid",
  portfolioAnimations: true,
  portfolioAnimationStyle: "fade",
  portfolioAnimationSpeed: "normal",
  portfolioAnimationDirection: "up",
  portfolioAnimationTrigger: "scroll",
  portfolioAnimatedSections: [],
  portfolioAnimImages: true,
  portfolioAnimVideos: true,
};

type Toast = { id: number; message: string; tone: "info" | "success" | "error" };

export type Daypart = "morning" | "afternoon" | "evening" | "night";

/**
 * Local clock, not the server clock, so every visitor sees the palette that
 * matches their own part of the day.
 */
export function currentDaypart(date: Date = new Date()): Daypart {
  const hour = date.getHours();
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 17) return "afternoon";
  if (hour >= 17 && hour < 21) return "evening";
  return "night";
}

/**
 * Reference palettes:
 * - dark: cinematic near-black with a teal accent
 * - light: crisp white surfaces with black chips and grey secondary text
 */
export const LIGHT_PALETTE: Partial<ThemeConfig> = {
  mode: "light",
  bg: "#FFFFFF",
  sidebarBg: "#FFFFFF",
  cardBg: "#FFFFFF",
  inputBg: "#F2F2F2",
  border: "#E5E5E5",
  text: "#0F0F0F",
  muted: "#606060",
  heading: "#0F0F0F",
  link: "#065FD4",
  accent: "#0F0F0F",
  buttonBg: "#F2F2F2",
  buttonText: "#0F0F0F",
  glowColor: "#0F0F0F",
  glowIntensity: 0.08,
};

export const DARK_PALETTE: Partial<ThemeConfig> = {
  mode: "dark",
  bg: "#090A0F",
  sidebarBg: "#0E1017",
  cardBg: "#12141B",
  inputBg: "#0B0D12",
  border: "#1F232C",
  text: "#E7ECEF",
  muted: "#8A94A6",
  heading: "#FFFFFF",
  link: "#D7DEE6",
  accent: "#1FDCC4",
  buttonBg: "#151922",
  buttonText: "#FFFFFF",
  glowColor: "#1FDCC4",
  glowIntensity: 0.5,
};

const DAYPART_THEMES: Record<Daypart, Partial<ThemeConfig>> = {
  morning: LIGHT_PALETTE,
  afternoon: LIGHT_PALETTE,
  evening: DARK_PALETTE,
  night: DARK_PALETTE,
};

export type ColorMode = "auto" | "light" | "dark";
const COLOR_MODE_KEY = "gadmediahouse-color-mode";

function resolvePalette(theme: ThemeConfig, preference: ColorMode) {
  const phase = currentDaypart();
  const palette = preference === "auto" ? DAYPART_THEMES[phase] : preference === "light" ? LIGHT_PALETTE : DARK_PALETTE;
  const active = { ...theme, ...palette } as ThemeConfig;
  active.mode = active.mode === "light" ? "light" : "dark";
  return { active, phase, mode: active.mode };
}

type MusicValue = {
  tracks: Production[];
  current: Production | null;
  playing: boolean;
  progress: number;
  duration: number;
  volume: number;
  loading: boolean;
  loadTracks: () => Promise<Production[]>;
  setQueue: (tracks: Production[]) => void;
  playFromQueue: (tracks: Production[], track: Production) => void;
  playTrack: (track: Production) => void;
  toggle: () => void;
  next: () => void;
  prev: () => void;
  seek: (seconds: number) => void;
  setVolume: (value: number) => void;
  stop: () => void;
  openLibrary: () => void;
  closeLibrary: () => void;
  libraryOpen: boolean;
};

type AppValue = {
  user: UserPublic | null;
  theme: ThemeConfig;
  config: SiteConfig;
  notifications: NotificationItem[];
  unread: number;
  ready: boolean;
  dbConnected: boolean;
  mode: ColorMode;
  resolvedMode: "light" | "dark";
  setMode: (mode: ColorMode) => void;
  refresh: () => Promise<void>;
  setUser: (user: UserPublic | null) => void;
  setTheme: (theme: ThemeConfig) => void;
  applyPreview: (theme: ThemeConfig) => void;
  toast: (message: string, tone?: "info" | "success" | "error") => void;
  music: MusicValue;
};

const AppContext = createContext<AppValue | null>(null);

export function useApp(): AppValue {
  const value = useContext(AppContext);
  if (!value) throw new Error("useApp must be used inside AppProvider");
  return value;
}

const DEFAULT_CONFIG: SiteConfig = {
  storage: "local",
  r2Enabled: false,
  storageProviders: { vercelBlob: false, cloudflareR2: false, local: true },
  streamingConfigured: false,
  livekitMissing: [],
  maxUploadMb: 51200,
  site: { name: "Gad Shingiro Portfolio", ownerName: "Gad Shingiro", tagline: "Stories worth keeping." },
  portfolioPublished: false,
};

function applyThemeVars(theme: ThemeConfig, preference: ColorMode = "auto") {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const { active, phase, mode } = resolvePalette(theme, preference);
  // The owner can override text and scrollbar colours; the rest of the palette
  // still follows the selected light or dark reference.
  const textColor = theme.textColor || active.text;
  const mutedColor = theme.mutedTextColor || active.muted;
  const headingColor = theme.textColor || active.heading;
  const linkColor = theme.textColor || active.link;
  const scrollbarColor = theme.scrollbarColor || active.accent;
  const vars: Record<string, string> = {
    "--bg": active.bg,
    "--sidebar-bg": active.sidebarBg,
    "--card-bg": active.cardBg,
    "--input-bg": active.inputBg,
    "--border": active.border,
    "--text": textColor,
    "--muted": mutedColor,
    "--heading": headingColor,
    "--link": linkColor,
    "--scrollbar": scrollbarColor,
    "--accent": active.accent,
    "--accent-text": mode === "light" ? "#FFFFFF" : "#041014",
    "--button-bg": active.buttonBg,
    "--button-text": active.buttonText,
    "--glow": active.glowColor,
    "--glow-alpha": String(active.glowIntensity),
    "--radius": `${active.radius}px`,
    "--font-heading": active.fontHeading,
    "--font-body": active.fontBody,
    // Portfolio-only controls: the owner's saved values are not overridden by
    // the light/dark reference palettes.
    "--pf-muted": mutedColor,
    "--pf-link": linkColor,
    "--pf-button-bg": theme.buttonBg,
    "--pf-button-text": theme.buttonText,
    "--pf-button-border": theme.portfolioButtonBorder || theme.accent,
    "--pf-button-radius": `${theme.buttonRadius}px`,
    "--pf-button-font": theme.portfolioButtonFont || active.fontBody,
    "--pf-heading-font": theme.portfolioHeadingFont || active.fontHeading,
    "--pf-body-font": theme.portfolioBodyFont || active.fontBody,
    "--pf-anim-duration":
      theme.portfolioAnimationSpeed === "slow" ? "1.1s" : theme.portfolioAnimationSpeed === "fast" ? "0.4s" : "0.7s",
    "--pf-anim-x":
      theme.portfolioAnimationDirection === "left" ? "-34px" : theme.portfolioAnimationDirection === "right" ? "34px" : "0px",
    "--pf-anim-y":
      theme.portfolioAnimationDirection === "down" ? "-34px" : theme.portfolioAnimationDirection === "up" ? "34px" : "0px",
  };
  for (const [key, value] of Object.entries(vars)) root.style.setProperty(key, value);
  root.dataset.mode = mode;
  root.dataset.daypart = phase;
  document.body.dataset.mode = mode;
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserPublic | null>(null);
  const [theme, setThemeState] = useState<ThemeConfig>(FALLBACK_THEME);
  const [mode, setModeState] = useState<ColorMode>("auto");
  const [config, setConfig] = useState<SiteConfig>(DEFAULT_CONFIG);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [ready, setReady] = useState(false);
  const [dbConnected, setDbConnected] = useState(true);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [musicTracks, setMusicTracks] = useState<Production[]>([]);
  const [current, setCurrent] = useState<Production | null>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(0.8);
  const [musicLoading, setMusicLoading] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);
  const toastId = useRef(0);
  const refreshing = useRef(false);

  const toast = useCallback((message: string, tone: "info" | "success" | "error" = "info") => {
    const id = ++toastId.current;
    setToasts((items) => [...items, { id, message, tone }]);
    window.setTimeout(() => setToasts((items) => items.filter((item) => item.id !== id)), 4200);
  }, []);

  const refresh = useCallback(async () => {
    if (refreshing.current) return;
    refreshing.current = true;
    try {
      const data = await api<{
        user: UserPublic | null;
        theme: ThemeConfig;
        dbConnected: boolean;
        notifications: NotificationItem[];
        unread: number;
        config: SiteConfig;
      }>("/api/bootstrap");
      setUser(data.user);
      setThemeState(data.theme || FALLBACK_THEME);
      setConfig({ ...DEFAULT_CONFIG, ...data.config });
      setNotifications(data.notifications || []);
      setUnread(data.unread || 0);
      setDbConnected(data.dbConnected !== false);
    } catch {
      setDbConnected(false);
    } finally {
      refreshing.current = false;
      setReady(true);
    }
  }, []);

  // New contact messages and other owner events are created on the server while
  // the dashboard may already be open. Poll the lightweight notifications
  // endpoint so the badge updates without waiting for a full reload.
  const refreshNotifications = useCallback(async () => {
    try {
      const data = await api<{ items: NotificationItem[]; unread: number }>("/api/notifications");
      setNotifications(data.items || []);
      setUnread(data.unread || 0);
    } catch {
      // Keep the last known notifications; the next poll will try again.
    }
  }, []);

  const ownerId = user?.role === "OWNER" ? user.id : null;

  useEffect(() => {
    if (!ready || !ownerId) return;
    void refreshNotifications();
    const timer = window.setInterval(() => void refreshNotifications(), 15_000);
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") void refreshNotifications();
    };
    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [ready, ownerId, refreshNotifications]);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(COLOR_MODE_KEY);
      if (stored === "light" || stored === "dark" || stored === "auto") setModeState(stored);
    } catch {
      // Private browsing can block storage; auto mode still works.
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // If the server or database was unreachable (for example while it restarts),
  // quietly keep retrying so the banner clears itself without a page reload.
  useEffect(() => {
    if (!ready || dbConnected) return;
    const timer = window.setInterval(() => void refresh(), 12_000);
    return () => window.clearInterval(timer);
  }, [ready, dbConnected, refresh]);

  const setMode = useCallback((next: ColorMode) => {
    setModeState(next);
    try {
      window.localStorage.setItem(COLOR_MODE_KEY, next);
    } catch {
      // Ignore storage failures; the current tab still switches.
    }
  }, []);

  const setTheme = useCallback((next: ThemeConfig) => {
    setThemeState(next);
    applyThemeVars(next, mode);
  }, [mode]);

  useEffect(() => {
    applyThemeVars(theme, mode);
  }, [theme, mode]);

  // Load only the fonts the owner actually selected for the portfolio.
  useEffect(() => {
    const stacks = [theme.portfolioButtonFont, theme.portfolioHeadingFont, theme.portfolioBodyFont];
    const loaded = new Set(
      Array.from(document.querySelectorAll<HTMLLinkElement>("link[data-pf-font]"))
        .map((link) => link.href)
    );
    for (const stack of stacks) {
      const href = googleFontUrlFor(stack);
      if (!href || loaded.has(href)) continue;
      loaded.add(href);
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = href;
      link.dataset.pfFont = "true";
      document.head.appendChild(link);
    }
  }, [theme.portfolioButtonFont, theme.portfolioHeadingFont, theme.portfolioBodyFont]);

  // Keep the palette moving with the clock while auto mode is active.
  useEffect(() => {
    if (mode !== "auto") return;
    const timer = window.setInterval(() => applyThemeVars(theme, "auto"), 60_000);
    return () => window.clearInterval(timer);
  }, [theme, mode]);

  const loadTracks = useCallback(async () => {
    setMusicLoading(true);
    try {
      const data = await api<{ tracks: Production[] }>("/api/music");
      setMusicTracks(data.tracks);
      setCurrent((active) => active || data.tracks.find((track) => track.isDefaultTrack) || data.tracks[0] || null);
      return data.tracks;
    } catch {
      toast("Could not load the music library.", "error");
      return [];
    } finally {
      setMusicLoading(false);
    }
  }, [toast]);

  const playTrack = useCallback((track: Production) => {
    if (!track.mediaUrl) {
      toast("This track has no audio file yet.", "error");
      return;
    }
    setProgress(0);
    setDuration(track.duration || 0);
    setCurrent(track);
    setPlaying(true);
  }, [toast]);

  const setQueue = useCallback((items: Production[]) => setMusicTracks(items), []);

  const playFromQueue = useCallback((items: Production[], track: Production) => {
    setMusicTracks(items);
    playTrack(track);
  }, [playTrack]);

  const toggle = useCallback(() => {
    if (!current) {
      if (musicTracks.length) playTrack(musicTracks[0]);
      else void loadTracks().then((tracks) => tracks[0] && playTrack(tracks[0]));
      return;
    }
    setPlaying((value) => !value);
  }, [current, musicTracks, loadTracks, playTrack]);

  const next = useCallback(() => {
    if (!musicTracks.length) return;
    const index = musicTracks.findIndex((track) => track.id === current?.id);
    playTrack(musicTracks[(index + 1 + musicTracks.length) % musicTracks.length]);
  }, [musicTracks, current, playTrack]);

  const prev = useCallback(() => {
    if (!musicTracks.length) return;
    const index = musicTracks.findIndex((track) => track.id === current?.id);
    playTrack(musicTracks[(index - 1 + musicTracks.length) % musicTracks.length]);
  }, [musicTracks, current, playTrack]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!current?.mediaUrl) {
      audio.pause();
      return;
    }
    if (audio.dataset.trackId !== current.id) {
      audio.dataset.trackId = current.id;
      audio.src = current.mediaUrl;
      audio.currentTime = 0;
      audio.load();
    }
    audio.volume = volume;
    if (playing) {
      void audio.play().catch(() => setPlaying(false));
    } else {
      audio.pause();
    }
  }, [current, playing, volume]);

  useEffect(() => {
    const audio = audioRef.current;
    if (audio) audio.volume = volume;
  }, [volume]);

  const seek = useCallback((seconds: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = seconds;
    setProgress(seconds);
  }, []);

  const setVolume = useCallback((value: number) => {
    setVolumeState(Math.min(1, Math.max(0, value)));
  }, []);

  const stop = useCallback(() => {
    setPlaying(false);
    const audio = audioRef.current;
    if (audio) audio.pause();
  }, []);

  const music = useMemo<MusicValue>(
    () => ({
      tracks: musicTracks,
      current,
      playing,
      progress,
      duration,
      volume,
      loading: musicLoading,
      loadTracks,
      setQueue,
      playFromQueue,
      playTrack,
      toggle,
      next,
      prev,
      seek,
      setVolume,
      stop,
      openLibrary: () => setLibraryOpen(true),
      closeLibrary: () => setLibraryOpen(false),
      libraryOpen,
    }),
    [musicTracks, current, playing, progress, duration, volume, musicLoading, loadTracks, setQueue, playFromQueue, playTrack, toggle, next, prev, seek, setVolume, stop, libraryOpen]
  );

  const value: AppValue = {
    user,
    theme,
    config,
    notifications,
    unread,
    ready,
    dbConnected,
    mode,
    resolvedMode: resolvePalette(theme, mode).mode,
    setMode,
    refresh,
    setUser,
    setTheme,
    applyPreview: setTheme,
    toast,
    music,
  };

  return (
    <AppContext.Provider value={value}>
      <React.Suspense fallback={null}>
        <SiteChrome toasts={toasts}>{children}</SiteChrome>
      </React.Suspense>
      <audio
        ref={audioRef}
        onTimeUpdate={(event) => setProgress(event.currentTarget.currentTime)}
        onLoadedMetadata={(event) => setDuration(event.currentTarget.duration || current?.duration || 0)}
        onEnded={next}
        preload="none"
      />
    </AppContext.Provider>
  );
}

/* -------------------------------------------------------------------------- */
/* Icons                                                                      */
/* -------------------------------------------------------------------------- */

const ICONS: Record<string, React.ReactNode> = {
  menu: <><path d="M3 6h18M3 12h18M3 18h18" /></>,
  home: <><path d="M3 11l9-8 9 8" /><path d="M5 10v10h5v-6h4v6h5V10" /></>,
  highlights: <><path d="M13 2L4 14h6l-1 8 9-12h-6l1-8z" /></>,
  video: <><rect x="2" y="5" width="14" height="14" rx="3" /><path d="M16 10l6-3v10l-6-3" /></>,
  documentary: <><rect x="2" y="4" width="20" height="16" rx="3" /><path d="M2 9h20M7 4v16M17 4v16" /></>,
  image: <><rect x="3" y="3" width="18" height="18" rx="3" /><circle cx="9" cy="9" r="2" /><path d="M21 15l-5-5L5 21" /></>,
  audio: <><path d="M9 18V6l10-2v12" /><circle cx="6" cy="18" r="3" /><circle cx="16" cy="16" r="3" /></>,
  live: <><circle cx="12" cy="12" r="3" /><path d="M5.6 5.6a9 9 0 000 12.8M18.4 5.6a9 9 0 010 12.8M2.8 2.8a13 13 0 000 18.4M21.2 2.8a13 13 0 010 18.4" /></>,
  portfolio: <><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M8 7V5a2 2 0 012-2h4a2 2 0 012 2v2M3 12h18" /></>,
  library: <><path d="M4 4h4v16H4zM10 4h4v16h-4zM17 5l3 15" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></>,
  plus: <><path d="M12 5v14M5 12h14" /></>,
  bell: <><path d="M18 8a6 6 0 10-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" /><path d="M10 21h4" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0116 0" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 00.3 1.9l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.9-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1-1.5 1.7 1.7 0 00-1.9.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.9 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1 1.7 1.7 0 00-.3-1.9l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.9.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.9-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.9V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z" /></>,
  admin: <><path d="M3 3h8v8H3zM13 3h8v5h-8zM13 10h8v11h-8zM3 13h8v8H3z" /></>,
  download: <><path d="M12 3v12M7 10l5 5 5-5M4 21h16" /></>,
  comment: <><path d="M21 12a8 8 0 01-8 8H7l-4 3V12a8 8 0 018-8h2a8 8 0 018 8z" /></>,
  heart: <><path d="M20.8 4.6a5.5 5.5 0 00-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 00-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 000-7.8z" /></>,
  share: <><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="M8.6 10.6l6.8-4.2M8.6 13.4l6.8 4.2" /></>,
  close: <><path d="M6 6l12 12M18 6L6 18" /></>,
  chevron: <><path d="M9 6l6 6-6 6" /></>,
  play: <><path d="M7 4l13 8-13 8z" fill="currentColor" stroke="none" /></>,
  pause: <><rect x="6" y="4" width="4" height="16" fill="currentColor" stroke="none" /><rect x="14" y="4" width="4" height="16" fill="currentColor" stroke="none" /></>,
  next: <><path d="M5 4l10 8-10 8z" fill="currentColor" stroke="none" /><rect x="17" y="4" width="2" height="16" fill="currentColor" stroke="none" /></>,
  prev: <><path d="M19 4L9 12l10 8z" fill="currentColor" stroke="none" /><rect x="5" y="4" width="2" height="16" fill="currentColor" stroke="none" /></>,
  volume: <><path d="M11 5L6 9H3v6h3l5 4zM16 8a5 5 0 010 8M19 5a9 9 0 010 14" /></>,
  trash: <><path d="M3 6h18M8 6V4h8v2M6 6l1 15h10l1-15" /></>,
  edit: <><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z" /></>,
  eye: <><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>,
  check: <><path d="M20 6L9 17l-5-5" /></>,
  upload: <><path d="M12 21V9M7 14l5-5 5 5M4 3h16" /></>,
  logout: <><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9" /></>,
  music: <><path d="M9 18V6l10-2v12" /><circle cx="6" cy="18" r="3" /><circle cx="16" cy="16" r="3" /></>,
  star: <><path d="M12 3l2.9 5.9 6.1.9-4.5 4.3 1.1 6.1L12 17.8 6.4 20.2l1.1-6.1L3 9.8l6.1-.9z" /></>,
  mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></>,
  phone: <><path d="M21 16.9v2.8a2 2 0 01-2.2 2 19.7 19.7 0 01-8.6-3.1 19.4 19.4 0 01-6-6A19.7 19.7 0 011.3 4.2 2 2 0 013.3 2h2.8a2 2 0 012 1.7c.1 1 .3 1.9.6 2.8a2 2 0 01-.4 2.1L7.2 9.7a16 16 0 007.1 7.1l1.1-1.1a2 2 0 012.1-.4c.9.3 1.8.5 2.8.6a2 2 0 012 2z" /></>,
  instagram: <><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.4" cy="6.6" r="1.1" fill="currentColor" stroke="none" /></>,
  folder: <><path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z" /></>,
  live2: <><circle cx="12" cy="12" r="3" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4" /></>,
  moon: <><path d="M20.5 14.5A8.5 8.5 0 019.5 3.5 7 7 0 1020.5 14.5z" /></>,
};

export function Icon({ name, size = 20, className }: { name: keyof typeof ICONS | string; size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      {ICONS[name] || ICONS.home}
    </svg>
  );
}

/* -------------------------------------------------------------------------- */
/* Chrome                                                                     */
/* -------------------------------------------------------------------------- */

const NAV = [
  { href: "/", label: "Portfolio", icon: "portfolio" },
  { href: "/home", label: "Productions", icon: "home" },
  { href: "/shorts", label: "Event Highlight", icon: "highlights" },
  { href: "/videos", label: "Creative videos", icon: "video" },
  { href: "/images", label: "The Visual Experience", icon: "image" },
  { href: "/documentaries", label: "Documentary videos", icon: "documentary" },
  { href: "/library", label: "Library", icon: "library" },
];

const PHOTO_NAV = [
  { href: "/images?collection=Fashion", label: "Fashion", collection: "Fashion" },
  { href: "/images?collection=Commercial", label: "Commercial", collection: "Commercial" },
  { href: "/images?collection=Sports", label: "Sports", collection: "Sports" },
];

const OWNER_NAV = [
  { href: "/studio/upload", label: "Create +", icon: "plus" },
  { href: "/studio", label: "Creator Studio", icon: "video" },
  { href: "/studio/portfolio", label: "Portfolio Editor", icon: "portfolio" },
  { href: "/studio/requests", label: "Download Requests", icon: "download" },
  { href: "/studio/comments", label: "Comments", icon: "comment" },
  { href: "/studio/messages", label: "Messages", icon: "comment" },
  { href: "/settings", label: "Settings", icon: "settings" },
  { href: "/admin", label: "Administration", icon: "admin" },
];

function SiteChrome({ toasts, children }: { toasts: Toast[]; children: React.ReactNode }) {
  const app = useApp();
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const activeCollection = searchParams.get("collection");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [search, setSearch] = useState("");
  const [profileOpen, setProfileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>(app.notifications);
  const [unread, setUnread] = useState(app.unread);

  useEffect(() => {
    setCollapsed(localStorage.getItem("gad_sidebar") === "collapsed");
  }, []);
  useEffect(() => setMobileOpen(false), [pathname]);
  useEffect(() => {
    setNotifications(app.notifications);
    setUnread(app.unread);
  }, [app.notifications, app.unread]);

  const toggleSidebar = () => {
    if (window.matchMedia("(max-width: 980px)").matches) {
      setMobileOpen((value) => !value);
    } else {
      setCollapsed((value) => {
        localStorage.setItem("gad_sidebar", value ? "expanded" : "collapsed");
        return !value;
      });
    }
  };

  const submitSearch = (event: React.FormEvent) => {
    event.preventDefault();
    const q = search.trim();
    router.push(q ? `/search?q=${encodeURIComponent(q)}` : "/search");
  };

  const logout = async () => {
    try {
      await api("/api/auth/logout", { method: "POST" });
      app.setUser(null);
      setProfileOpen(false);
      app.toast("Signed out.", "success");
      router.push("/");
      router.refresh();
    } catch {
      app.toast("Could not sign out.", "error");
    }
  };

  const openNotifications = async () => {
    setNotifOpen((value) => !value);
    setProfileOpen(false);
    if (!notifOpen) {
      try {
        const data = await api<{ items: NotificationItem[]; unread: number }>("/api/notifications");
        setNotifications(data.items);
        setUnread(data.unread);
      } catch {
        app.toast("Could not load notifications.", "error");
      }
    }
  };

  const markAll = async () => {
    try {
      await api("/api/notifications/read", { method: "POST", body: JSON.stringify({ all: true }) });
      setNotifications((items) => items.map((item) => ({ ...item, read: true })));
      setUnread(0);
    } catch {
      app.toast("Could not update notifications.", "error");
    }
  };

  const isOwner = app.user?.role === "OWNER";
  const isPortfolio = pathname === "/" || pathname.startsWith("/portfolio");
  const immersive = pathname === "/shorts" || pathname === "/highlights";
  const marqueeText = app.theme.marqueeText.replace(/\s+/g, " ").trim();
  const marqueeImage = app.theme.marqueeImage.trim();
  const marqueeReady = Boolean(marqueeText || marqueeImage);
  const showMarquee = app.theme.marqueeEnabled && marqueeReady && pathname !== "/" && !isPortfolio && !immersive && !pathname.startsWith("/watch/") && !pathname.startsWith("/studio") && pathname !== "/login" && pathname !== "/settings" && pathname !== "/admin";

  useEffect(() => {
    const key = `gad-scroll:${pathname}`;
    const save = () => {
      try {
        window.sessionStorage.setItem(key, String(window.scrollY));
      } catch {
        // Ignore storage failures.
      }
    };
    window.addEventListener("scroll", save, { passive: true });
    return () => window.removeEventListener("scroll", save);
  }, [pathname]);

  useEffect(() => {
    const restore = () => {
      try {
        const raw = window.sessionStorage.getItem(`gad-scroll:${window.location.pathname}`);
        if (!raw) return;
        const top = Number(raw) || 0;
        requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, top)));
      } catch {
        // Ignore storage failures.
      }
    };
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);

  if (isPortfolio) {
    return (
      <>
        <div className="portfolio-landing">
          <header className="portfolio-topbar" data-pf-button-style={app.theme.buttonStyle}>
            <Link href="/" className="brand portfolio-brand" aria-label="Gad Shingiro Portfolio home">
              {app.theme.navLogo ? (
                <img className="nav-brand-logo" src={app.theme.navLogo} alt="Gad Shingiro Portfolio" style={{ width: app.theme.navLogoWidth, height: app.theme.navLogoHeight }} />
              ) : (
                <><span className="brand-mark">G</span><span className="brand-text"><strong>Gad Shingiro Portfolio</strong></span></>
              )}
            </Link>
            <div className="portfolio-topbar-actions">
              <button
                type="button"
                className="icon-btn"
                onClick={() => app.setMode(app.resolvedMode === "dark" ? "light" : "dark")}
                aria-label={`Switch to ${app.resolvedMode === "dark" ? "light" : "dark"} theme`}
                title={app.resolvedMode === "dark" ? "Light theme" : "Dark theme"}
              >
                <Icon name={app.resolvedMode === "dark" ? "sun" : "moon"} size={18} />
              </button>
              {app.user ? (
                <>
                  <Link href="/home" className="btn">Home</Link>
                  <Link href="/library" className="btn">Library</Link>
                  {isOwner && (
                    <>
                      <Link href="/studio" className="btn btn-neon">Studio</Link>
                      <Link href="/studio/portfolio" className="btn">Portfolio Editor</Link>
                      <Link href="/settings" className="btn">Settings</Link>
                    </>
                  )}
                  <button type="button" className="btn" onClick={() => void logout()}>Sign out</button>
                </>
              ) : (
                <Link href="/login" className="btn btn-neon">Sign in</Link>
              )}
            </div>
          </header>
          {!app.dbConnected && app.ready && (
            <div className="db-banner" role="alert">
              <span><strong>Reconnecting…</strong></span>
              <button type="button" className="btn small" onClick={() => void app.refresh()}>Retry</button>
            </div>
          )}
          <main className="portfolio-main">{children}</main>
        </div>
        <MouseTrail />
        <div className="toast-stack" aria-live="polite">
          {toasts.map((item) => (
            <div key={item.id} className={cx("toast", item.tone)}>{item.message}</div>
          ))}
        </div>
      </>
    );
  }

  return (
    <>
      <div className={cx("app", collapsed && "sidebar-collapsed")}>
        <aside className={cx("sidebar", mobileOpen && "sidebar-open")} aria-label="Main navigation">
          <div className="sidebar-brand">
            <Link href="/" className="brand" aria-label="Gad Shingiro Portfolio home">
              {app.theme.navLogo ? (
                <img className="nav-brand-logo" src={app.theme.navLogo} alt="Gad Shingiro Portfolio" style={{ width: app.theme.navLogoWidth, height: app.theme.navLogoHeight }} />
              ) : (
                <><span className="brand-mark">G</span><span className="brand-text"><strong>Gad Shingiro Portfolio</strong></span></>
              )}
            </Link>
            <button type="button" className="icon-btn sidebar-close" onClick={() => setMobileOpen(false)} aria-label="Close menu">
              <Icon name="close" />
            </button>
          </div>
          <nav className="sidebar-nav">
            {NAV.map((item) => {
              const active = item.href === "/"
                ? pathname === "/"
                : item.href === "/images" && activeCollection
                  ? false
                  : pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link key={item.href} href={item.href} className={cx("nav-item", active && "active")} title={item.label}>
                  <Icon name={item.icon} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
          <div className="sidebar-divider"><span>Collections</span></div>
          <nav className="sidebar-nav">
            {PHOTO_NAV.map((item) => {
              const active = pathname === "/images" && activeCollection === item.collection;
              return (
                <Link key={item.href} href={item.href} className={cx("nav-item", active && "active")} title={item.label}>
                  <Icon name="image" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
          {isOwner && (
            <>
              <div className="sidebar-divider"><span>Owner</span></div>
              <nav className="sidebar-nav">
                {OWNER_NAV.map((item) => {
                  const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                  return (
                    <Link key={item.href} href={item.href} className={cx("nav-item", active && "active")} title={item.label}>
                      <Icon name={item.icon} />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </nav>
            </>
          )}
          <div className="sidebar-foot">
            <div className="owner-chip">
              <span className="owner-dot" />
              <div>
                <strong>{app.config.site.ownerName || "Gad Shingiro"}</strong>
                <small>Owner</small>
              </div>
            </div>
            <p className="credit">Made by Programmer Ishimwe Fabrice</p>
          </div>
        </aside>

        {mobileOpen && <button type="button" className="sidebar-scrim" aria-label="Close menu" onClick={() => setMobileOpen(false)} />}

        <div className="app-body">
          <header className="topbar">
            <div className="topbar-left">
              <button type="button" className="icon-btn" onClick={toggleSidebar} aria-label="Toggle sidebar">
                <Icon name="menu" />
              </button>
              <Link href="/" className="topbar-logo">
                {app.theme.navLogo ? <img className="nav-brand-logo" src={app.theme.navLogo} alt="Gad Shingiro Portfolio" style={{ width: app.theme.navLogoWidth, height: app.theme.navLogoHeight }} /> : "Gad Shingiro Portfolio"}
              </Link>
            </div>
            <form className="search" onSubmit={submitSearch} role="search">
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search cinema titles, creators, tags…"
                aria-label="Search Gad Shingiro Portfolio"
              />
              <button type="submit" aria-label="Search"><Icon name="search" size={18} /></button>
            </form>
            <div className="topbar-actions">
              <button
                type="button"
                className="icon-btn"
                onClick={() => app.setMode(app.resolvedMode === "dark" ? "light" : "dark")}
                aria-label={`Switch to ${app.resolvedMode === "dark" ? "light" : "dark"} theme`}
                title={app.resolvedMode === "dark" ? "Light theme" : "Dark theme"}
              >
                <Icon name={app.resolvedMode === "dark" ? "sun" : "moon"} size={18} />
              </button>
              {isOwner && (
                <Link href="/studio/upload" className="btn btn-neon create-btn" title="Create a production">
                  <Icon name="plus" size={18} /><span>Create +</span>
                </Link>
              )}
              {isOwner && (
                <div className="popover-wrap">
                  <button type="button" className="icon-btn" onClick={openNotifications} aria-label="Notifications">
                    <Icon name="bell" />
                    {unread > 0 && <span className="badge-dot">{unread > 9 ? "9+" : unread}</span>}
                  </button>
                  {notifOpen && (
                    <div className="popover notifications-pop">
                      <div className="popover-head">
                        <strong>Notifications</strong>
                        <button type="button" className="link-btn" onClick={markAll}>Mark all read</button>
                      </div>
                      <div className="notif-list">
                        {notifications.length === 0 && <p className="empty">No notifications yet.</p>}
                        {notifications.map((item) => (
                          <Link key={item.id} href={item.link || "/admin"} className={cx("notif", !item.read && "unread")} onClick={() => setNotifOpen(false)}>
                            <span className="notif-type">{item.type.replaceAll("_", " ")}</span>
                            <strong>{item.title}</strong>
                            <p>{item.body}</p>
                            <small>{fmtDate(item.createdAt)}</small>
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
              <div className="popover-wrap">
                <button type="button" className="avatar-btn" onClick={() => { setProfileOpen((value) => !value); setNotifOpen(false); }} aria-label="Account menu">
                  {app.user?.name ? app.user.name.slice(0, 1).toUpperCase() : <Icon name="user" size={18} />}
                </button>
                {profileOpen && (
                  <div className="popover profile-pop">
                    {app.user ? (
                      <>
                        <div className="profile-id">
                          <div className="avatar-btn large">{app.user.name ? app.user.name.slice(0, 1).toUpperCase() : <Icon name="user" />}</div>
                          <div>
                            <strong>{app.user.name || app.user.email.split("@")[0]}</strong>
                            <small>{isOwner ? "Owner / Administrator" : "Viewer"}</small>
                          </div>
                        </div>
                        <Link href="/library" onClick={() => setProfileOpen(false)}><Icon name="library" size={18} /> My Library</Link>
                        {!isOwner && <Link href="/personalize" onClick={() => setProfileOpen(false)}><Icon name="star" size={18} /> Personalization</Link>}
                        {isOwner && <Link href="/studio" onClick={() => setProfileOpen(false)}><Icon name="video" size={18} /> Creator Studio</Link>}
                        {isOwner && <Link href="/settings" onClick={() => setProfileOpen(false)}><Icon name="settings" size={18} /> Settings</Link>}
                        {isOwner && <Link href="/admin" onClick={() => setProfileOpen(false)}><Icon name="admin" size={18} /> Administration</Link>}
                        <button type="button" onClick={logout}><Icon name="logout" size={18} /> Sign out</button>
                      </>
                    ) : (
                      <>
                        <p className="popover-note">Sign in to like, comment and request downloads.</p>
                        <Link href="/login" className="btn btn-neon wide" onClick={() => setProfileOpen(false)}>Sign in</Link>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
          </header>

          {!app.dbConnected && app.ready && (
            <div className="db-banner" role="alert">
              <span><strong>Reconnecting…</strong></span>
              <button type="button" className="btn small" onClick={() => void app.refresh()}>Retry</button>
            </div>
          )}

          {showMarquee && (
            <div
              className={cx("marquee", app.theme.marqueeDirection === "right" && "reverse")}
              style={{
                background: app.theme.marqueeBg,
                color: app.theme.marqueeTextColor,
                fontFamily: app.theme.marqueeFont || undefined,
                ["--mq-speed" as string]: `${Math.min(90, Math.max(4, 360 / Math.max(6, app.theme.marqueeSpeed)))}s`,
              }}
              aria-hidden="true"
            >
              <div className="marquee-track">
                <span className="marquee-item">
                  {marqueeImage && <img src={marqueeImage} alt="" loading="lazy" />}
                  {marqueeText && <span>{marqueeText}</span>}
                </span>
              </div>
            </div>
          )}

          <main className={cx("app-main", immersive && "app-main-immersive")}>{children}</main>
          {!immersive && (
            <footer className="site-footer">
              <span>© {new Date().getFullYear()} Gad Shingiro Portfolio</span>
              <span>Made by Programmer Ishimwe Fabrice</span>
            </footer>
          )}
        </div>

        <MusicDock />
        <MusicLibraryModal />
        <MouseTrail />
        <div className="toast-stack" aria-live="polite">
          {toasts.map((item) => (
            <div key={item.id} className={cx("toast", item.tone)}>{item.message}</div>
          ))}
        </div>
      </div>
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* Music dock + library                                                       */
/* -------------------------------------------------------------------------- */

function MusicDock() {
  const { music, theme } = useApp();
  const pathname = usePathname();
  const visible = Boolean(music.current) && music.playing;
  if (!visible) return null;
  return (
    <div className="music-dock" role="region" aria-label="Music player">
      <div className="music-cover">
        {music.current?.thumbnailUrl ? <img src={music.current.thumbnailUrl} alt="" /> : <Icon name="music" />}
      </div>
      <div className="music-info">
        <strong>{music.current?.title || "Select a track"}</strong>
        <small>{music.current?.artist || "Gad Shingiro Portfolio"}</small>
      </div>
      <div className="music-controls">
        <button type="button" className="icon-btn" onClick={music.prev} aria-label="Previous track"><Icon name="prev" size={18} /></button>
        <button type="button" className="icon-btn neon" onClick={music.toggle} aria-label={music.playing ? "Pause" : "Play"}>
          <Icon name={music.playing ? "pause" : "play"} size={18} />
        </button>
        <button type="button" className="icon-btn" onClick={music.next} aria-label="Next track"><Icon name="next" size={18} /></button>
      </div>
      <div className="music-progress">
        <input
          type="range"
          min={0}
          max={Math.max(1, music.duration)}
          step={0.5}
          value={Math.min(music.progress, music.duration || 1)}
          onChange={(event) => music.seek(Number(event.target.value))}
          aria-label="Seek"
        />
        <span>{formatTime(music.progress)} / {formatTime(music.duration || music.current?.duration || 0)}</span>
      </div>
      <div className="music-volume">
        <Icon name="volume" size={16} />
        <input type="range" min={0} max={1} step={0.05} value={music.volume} onChange={(event) => music.setVolume(Number(event.target.value))} aria-label="Volume" />
      </div>
      <button type="button" className="icon-btn" onClick={music.openLibrary} aria-label="Open music library" title="Music library"><Icon name="folder" size={18} /></button>
      <button type="button" className="icon-btn" onClick={music.stop} aria-label="Stop music" title="Stop"><Icon name="close" size={16} /></button>
      <span className="music-accent" style={{ background: theme.accent }} />
    </div>
  );
}

export function MusicLibraryModal() {
  const { music } = useApp();
  useEffect(() => {
    if (music.libraryOpen) void music.loadTracks();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [music.libraryOpen]);
  if (!music.libraryOpen) return null;
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Music library" onClick={music.closeLibrary}>
      <div className="modal music-modal" onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <div>
            <h2>Portfolio soundtrack</h2>
          </div>
          <button type="button" className="icon-btn" onClick={music.closeLibrary} aria-label="Close"><Icon name="close" /></button>
        </div>
        <div className="music-list">
          {music.loading && <p className="empty">Loading tracks…</p>}
          {!music.loading && music.tracks.length === 0 && <p className="empty">No audio has been added to the portfolio music library yet.</p>}
          {music.tracks.map((track) => (
            <button
              key={track.id}
              type="button"
              className={cx("music-row", music.current?.id === track.id && "active")}
              onClick={() => music.playTrack(track)}
            >
              <span className="music-row-cover">{track.thumbnailUrl ? <img src={track.thumbnailUrl} alt="" /> : <Icon name="music" size={18} />}</span>
              <span className="music-row-text">
                <strong>{track.title}</strong>
                <small>{track.artist || "Gad Shingiro Portfolio"} {track.duration ? `· ${formatTime(track.duration)}` : ""}</small>
              </span>
              {track.isDefaultTrack && <span className="badge">Default</span>}
              <Icon name={music.current?.id === track.id && music.playing ? "pause" : "play"} size={18} />
            </button>
          ))}
        </div>
        <div className="modal-foot">
          <button type="button" className="btn" onClick={music.closeLibrary}>Close</button>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Mouse trail                                                                */
/* -------------------------------------------------------------------------- */

function MouseTrail() {
  const { theme } = useApp();
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!theme.trailEnabled) return;
    if (window.matchMedia("(pointer: coarse)").matches) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const resize = () => {
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    type Point = { x: number; y: number; life: number };
    const points: Point[] = [];
    const max = theme.trailLength;
    const decay = 0.012 + theme.trailSpeed * 0.06;
    let frame = 0;
    let last = performance.now();

    const onMove = (event: PointerEvent) => {
      points.push({ x: event.clientX, y: event.clientY, life: 1 });
      if (points.length > max) points.splice(0, points.length - max);
    };
    window.addEventListener("pointermove", onMove, { passive: true });

    const draw = (time: number) => {
      const delta = Math.min(48, time - last);
      last = time;
      context.clearRect(0, 0, window.innerWidth, window.innerHeight);
      context.fillStyle = theme.trailColor;
      for (let index = points.length - 1; index >= 0; index -= 1) {
        const point = points[index];
        point.life -= decay * (delta / 16);
        if (point.life <= 0) {
          points.splice(index, 1);
          continue;
        }
        context.globalAlpha = point.life * theme.trailOpacity;
        context.beginPath();
        context.arc(point.x, point.y, 2 + point.life * 5, 0, Math.PI * 2);
        context.fill();
      }
      context.globalAlpha = 1;
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onMove);
      context.clearRect(0, 0, window.innerWidth, window.innerHeight);
    };
  }, [theme.trailEnabled, theme.trailColor, theme.trailLength, theme.trailSpeed, theme.trailOpacity]);

  if (!theme.trailEnabled) return null;
  return <canvas ref={canvasRef} className="mouse-trail" aria-hidden="true" />;
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}
