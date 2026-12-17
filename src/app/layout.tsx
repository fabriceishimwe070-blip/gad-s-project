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
    default: "Gad Shingiro Portfolio — Stories, documentary videos, The Visual Experience and sound",
    template: "%s · Gad Shingiro Portfolio",
  },
  description:
    "Gad Shingiro Portfolio is the creative media and professional portfolio of Gad Shingiro: creative videos, documentary videos, Event Highlight, The Visual Experience and a professional portfolio.",
  applicationName: "Gad Shingiro Portfolio",
  authors: [{ name: "Ishimwe Fabrice" }],
  creator: "Ishimwe Fabrice",
  keywords: ["Gad Shingiro Portfolio", "Gad Shingiro", "Ishimwe Fabrice", "creative videos", "documentary videos", "Event Highlight", "The Visual Experience", "photography", "portfolio", "filmmaking"],
  openGraph: {
    title: "Gad Shingiro Portfolio",
    description: "Creative videos, documentary videos, Event Highlight, The Visual Experience and a professional portfolio.",
    type: "website",
    siteName: "Gad Shingiro Portfolio",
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
