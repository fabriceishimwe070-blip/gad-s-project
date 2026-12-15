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
    default: "GAD'S PORTFOLIO — Stories, documentary videos, photography and sound",
    template: "%s · GAD'S PORTFOLIO",
  },
  description:
    "GAD'S PORTFOLIO is the creative media and professional portfolio platform of Ishimwe Fabrice: creative videos, documentary videos, highlights videos, photography and a professional portfolio.",
  applicationName: "GAD'S PORTFOLIO",
  authors: [{ name: "Ishimwe Fabrice" }],
  creator: "Ishimwe Fabrice",
  keywords: ["GAD'S PORTFOLIO", "Ishimwe Fabrice", "creative videos", "documentary videos", "highlights videos", "photography", "portfolio", "filmmaking"],
  openGraph: {
    title: "GAD'S PORTFOLIO",
    description: "Creative videos, documentary videos, highlights videos, photography and a professional portfolio.",
    type: "website",
    siteName: "GAD'S PORTFOLIO",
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
