import type { Metadata } from "next";
import { createClient } from "@supabase/supabase-js";
import { sampleDrop } from "@/lib/repo/sampleField";

/** Link previews (chat apps) show only public Drop fields. Never private data. */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const fallback: Metadata = { title: "A sound left on Soundscape", description: "Open this Drop to listen and pick up the songs." };
  try {
    if (id.startsWith("sample-drop-")) {
      const d = sampleDrop(id);
      return d ? { title: `${d.title} · Sample Drop · Soundscape`, description: `Fictional sample left at ${d.place.name}.` } : fallback;
    }
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (process.env.NEXT_PUBLIC_APP_MODE !== "live" || !url || !key || !/^[0-9a-f-]{36}$/i.test(id)) return fallback;
    const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data } = await sb.rpc("get_drop", { p_id: id });
    const d = data as { title?: string; place?: { name?: string }; message?: string | null; items?: unknown[] } | null;
    if (!d?.title) return fallback;
    const songs = d.items?.length ?? 0;
    return {
      title: `${d.title} · Soundscape`,
      description: `${songs ? `${songs} ${songs === 1 ? "song" : "songs"}` : "A moment"} left at ${d.place?.name ?? "a shared place"}.${d.message ? ` “${d.message.slice(0, 120)}”` : ""}`,
    };
  } catch {
    return fallback;
  }
}

export default function DropLayout({ children }: { children: React.ReactNode }) {
  return children;
}
