"use client";

import { Suspense } from "react";
import { usePathname } from "next/navigation";
import {
  AudioPage,
  GalleryPage,
  HomePage,
  HighlightsPage,
  LibraryPage,
  LivePage,
  NotFound,
  FollowingPage,
  PersonalizePage,
  SearchPage,
  SectionListPage,
  ShortsPage,
  VideosPage,
  WatchPage,
} from "@/components/Public";
import { PortfolioPage, PortfolioSectionPage, PortfolioEditor } from "@/components/Portfolio";
import {
  AdminPage,
  AuthPage,
  CommentsAdmin,
  ContentManager,
  LiveStudioPage,
  RequestsPage,
  SettingsPage,
  StudioHome,
  UploadPage,
} from "@/components/Studio";

export default function Page() {
  return (
    <Suspense fallback={<div className="page"><div className="state-box"><span className="spinner" /><p>Loading…</p></div></div>}>
      <RouteView />
    </Suspense>
  );
}

function RouteView() {
  const pathname = usePathname();
  const segments = pathname.split("/").filter(Boolean);
  const [first, second] = segments;

  if (!first) return <HomePage />;

  switch (first) {
    case "highlights":
      return <HighlightsPage />;
    case "shorts":
      return <ShortsPage />;
    case "videos":
      return <VideosPage />;
    case "documentaries":
      return <SectionListPage type="DOCUMENTARY" title="Documentaries" subtitle="Long-form documentary films." documentary />;
    case "images":
      return <GalleryPage />;
    case "following":
      return <FollowingPage />;
    case "audio":
      return <AudioPage />;
    case "search":
      return <SearchPage />;
    case "live":
      return <LivePage />;
    case "portfolio":
      return second ? <PortfolioSectionPage slug={decodeURIComponent(second)} /> : <PortfolioPage />;
    case "watch":
      return second ? <WatchPage id={decodeURIComponent(second)} /> : <NotFound />;
    case "library":
      return <LibraryPage />;
    case "personalize":
      return <PersonalizePage />;
    case "login":
      return <AuthPage />;
    case "settings":
      return <SettingsPage />;
    case "admin":
      return <AdminPage />;
    case "studio":
      switch (second) {
        case undefined:
          return <StudioHome />;
        case "upload":
          return <UploadPage />;
        case "content":
          return <ContentManager />;
        case "requests":
          return <RequestsPage />;
        case "comments":
          return <CommentsAdmin />;
        case "live":
          return <LiveStudioPage />;
        case "portfolio":
          return <PortfolioEditor />;
        default:
          return <StudioHome />;
      }
    default:
      return <NotFound />;
  }
}
