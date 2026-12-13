import type { Metadata } from "next";
import Link from "next/link";
import { getCategories, SOURCES } from "@/lib/kvs";
import type { SourceId } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "edge";
export const metadata: Metadata = { title: "Categories" };

async function CategorySection({ source }: { source: SourceId }) {
  const cats = await getCategories(source);
  return (
    <>
      <div className="section-head">
        <h2 className="section-title">{SOURCES[source].name}</h2>
      </div>
      {cats.length ? (
        <div className="name-grid">
          {cats.map((c) => (
            <Link key={c.slug} href={`/category/${source}/${c.slug}`} className="name-card">
              <span className="name-card-name">{c.name}</span>
            </Link>
          ))}
        </div>
      ) : (
        <p className="empty">Categories are unreachable right now.</p>
      )}
    </>
  );
}

export default function CategoriesPage() {
  return (
    <>
      <h1 className="page-title">Categories</h1>
      <CategorySection source="fresh" />
      <CategorySection source="gg" />
      <CategorySection source="xhamster" />
      <CategorySection source="watchporn" />
    </>
  );
}
