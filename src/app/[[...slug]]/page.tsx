"use client";

import { Suspense } from "react";
import { usePathname } from "next/navigation";
import {
  GalleryPage,
  HighlightsPage,
  HomePage,
  LibraryPage,
  NotFound,
  PersonalizePage,
  SearchPage,
  SectionListPage,
  ShortsPage,
  VideosPage,
  WatchPage,
} from "@/components/Public";
import { PortfolioPage, PortfolioSectionPage, PortfolioEditor } from "@/components/Portfolio";
import { useApp } from "@/components/Shell";
import {
  AdminPage,
  AuthPage,
  CommentsAdmin,
  ContentManager,
  MessagesAdmin,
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
  const { user, ready } = useApp();
  const segments = pathname.split("/").filter(Boolean);
  const [first, second] = segments;

  if (!first) return <PortfolioPage />;

  switch (first) {
    case "home":
      // The productions home is private: visitors see the public portfolio instead.
      if (!ready) return <div className="page"><div className="state-box"><span className="spinner" /><p>Loading…</p></div></div>;
      if (!user) return <AuthPage />;
      return <HomePage />;
    case "highlights":
      return <HighlightsPage />;
    case "shorts":
      return <ShortsPage />;
    case "videos":
      return <VideosPage />;
    case "documentaries":
      return <SectionListPage type="DOCUMENTARY" title="Documentary videos" subtitle="Long-form documentary films." documentary />;
    case "images":
      return <GalleryPage />;
    case "following":
    case "audio":
    case "live":
      return <NotFound />;
    case "search":
      return <SearchPage />;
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
        case "messages":
          return <MessagesAdmin />;
        case "live":
          return <NotFound />;
        case "portfolio":
          return <PortfolioEditor />;
        default:
          return <StudioHome />;
      }
    default:
      return <NotFound />;
  }
}
