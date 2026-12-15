import type { Metadata } from "next";

export const SITE_NAME = "StreamETH";

export const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : process.env.VERCEL_URL
      ? `https://${process.env.VERCEL_URL}`
      : "http://localhost:3000");

/** The site-wide share card, app/opengraph-image.tsx (1200x630). */
const DEFAULT_IMAGE = "/opengraph-image";

// Builds a page's `openGraph`/`twitter` metadata. Next.js doesn't deep-merge
// `openGraph`/`twitter` objects between a layout and a page — a page that
// sets either one replaces the parent's wholesale — so every generateMetadata
// that wants social cards needs to set title/description/images itself
// rather than relying on inheriting them from app/layout.tsx. A page with no
// image of its own gets the site card (app/opengraph-image.tsx), so every
// share shows a large image.
export function buildMetadata({
  title,
  description,
  image,
  path,
  type = "website",
  alternateMarkdown,
  fileImage = false,
}: {
  title: string;
  description?: string;
  image?: string;
  /** The page's own path — becomes its canonical URL and og:url, so query
   * string variants (filters, pagination, ?v=) don't compete as duplicates. */
  path?: string;
  type?: "website" | "video.other" | "profile" | "article";
  /** A plain-markdown copy of the page for AI crawlers (see /watch/[id].md). */
  alternateMarkdown?: string;
  /** The route has its own opengraph-image and twitter-image files, which
   * Next adds to the page itself. */
  fileImage?: boolean;
}): Metadata {
  const shareImage = fileImage ? undefined : (image ?? DEFAULT_IMAGE);
  return {
    title,
    description,
    ...(path
      ? {
          alternates: {
            canonical: path,
            ...(alternateMarkdown ? { types: { "text/markdown": alternateMarkdown } } : {}),
          },
        }
      : {}),
    openGraph: {
      title,
      description,
      siteName: SITE_NAME,
      type,
      ...(path ? { url: path } : {}),
      ...(shareImage
        ? { images: [shareImage === DEFAULT_IMAGE ? { url: shareImage, width: 1200, height: 630 } : { url: shareImage }] }
        : {}),
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      ...(shareImage ? { images: [shareImage] } : {}),
    },
  };
}
