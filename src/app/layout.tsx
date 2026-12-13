import type { Metadata } from "next";
import "./globals.css";
import { SITE_NAME, SITE_URL } from "@/lib/types";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: SITE_NAME, template: `%s | ${SITE_NAME}` },
  description: "Watch free porn videos in HD. An aggregator for SOURCE 01, SOURCE 02, SOURCE 03, SOURCE 04 and SOURCE 05 — latest videos, categories and search, updated live.",
  other: {
    rating: "RTA-5042-1996-1400-1577-RTA",
    "rating-content": "adult",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta name="rating" content="RTA-5042-1996-1400-1577-RTA" />
        <meta name="62d989f82e4adfe64ea92aa416d2ef76e9a31e7b" content="62d989f82e4adfe64ea92aa416d2ef76e9a31e7b" />
        <meta name="d951f8f56b60d26996f158e3c9a2af8f94a017ea" content="d951f8f56b60d26996f158e3c9a2af8f94a017ea" />
      </head>
      <body>{children}</body>
    </html>
  );
}
