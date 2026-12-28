import type { Metadata, Viewport } from "next";
import { I18nProvider } from "@/lib/i18n";
import "./globals.css";

const appName = process.env.APP_NAME ?? "NetWorthDeck";

export const metadata: Metadata = {
  title: `${appName} — AI-Native Personal Balance Sheet & Net Worth Tracker`,
  description:
    "India-first Net Worth tracker with exact BigInt paise math, multi-currency holdings, monthly check-ins, asset allocation drift, FIRE projections, and Gemini HITL + MCP.",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    title: appName,
    statusBarStyle: "default",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0f172a" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-dvh">
        <I18nProvider>{children}</I18nProvider>
      </body>
    </html>
  );
}
