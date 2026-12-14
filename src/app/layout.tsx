import type { Metadata, Viewport } from "next";
import "./globals.css";
import { AppProvider } from "@/components/Shell";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.startsWith("http")
  ? process.env.NEXT_PUBLIC_SITE_URL
  : process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : process.env.VERCEL_URL
      ? `https://${process.env.VERCEL_URL}`
      : "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "GAD'S PROJECT — Stories, documentaries, photography and sound",
    template: "%s · GAD'S PROJECT",
  },
  description:
    "GAD'S PROJECT is the creative media and professional portfolio platform of Ishimwe Fabrice: films, documentaries, highlights, photography, audio, livestreams and a professional portfolio.",
  applicationName: "GAD'S PROJECT",
  authors: [{ name: "Ishimwe Fabrice" }],
  creator: "Ishimwe Fabrice",
  keywords: ["GAD'S PROJECT", "Ishimwe Fabrice", "documentaries", "photography", "portfolio", "filmmaking"],
  openGraph: {
    title: "GAD'S PROJECT",
    description: "Films, documentaries, highlights, photography, audio and a professional portfolio.",
    type: "website",
    siteName: "GAD'S PROJECT",
  },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  themeColor: "#000000",
  colorScheme: "dark",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AppProvider>{children}</AppProvider>
      </body>
    </html>
  );
}
