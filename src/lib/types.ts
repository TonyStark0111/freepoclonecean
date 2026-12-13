export type SourceId = "gg" | "fresh" | "xvid" | "xhamster" | "watchporn";

export interface AggVideo {
  source: SourceId;
  id: string;
  slug: string;
  title: string;
  thumb: string;
  duration?: string;
  views?: string;
}

export interface NamedLink {
  name: string;
  slug: string;
}

export interface StreamOption {
  label: string;
  url: string;
}

export interface AggDetail extends AggVideo {
  description?: string;
  categories: NamedLink[];
  tags: NamedLink[];
  sites: NamedLink[];
  models: NamedLink[];
  embedUrl: string;
  streams?: StreamOption[];
  sourceUrl: string;
  related: AggVideo[];
}

export interface Category {
  name: string;
  slug: string;
}

export const SITE_NAME = process.env.NEXT_PUBLIC_SITE_NAME || "FREEPORN-OCEAN";
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/$/, "");
export const PAGE_SIZE = 24;

export function watchHref(v: AggVideo): string {
  return `/watch/${v.source}/${encodeURIComponent(v.slug)}`;
}
