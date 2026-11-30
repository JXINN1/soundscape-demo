"use client";

import { AppShell, Ready } from "@/components/AppShell";
import { useApp } from "@/components/AppProvider";
import { PageIntro, Spinner } from "@/components/ui";
import { formatDate } from "@/lib/domain/time";

/** Deliberately plain "conventional song list" for the study's comparison task (Test 2). */
export default function SongListPage() {
  return (
    <AppShell>
      <Ready>
        <SongList />
      </Ready>
    </AppShell>
  );
}

function SongList() {
  const { data, dataLoading } = useApp();
  if (!data && dataLoading) return <div className="py-16 text-center"><Spinner /></div>;
  if (!data) return null;
  return (
    <div className="pb-10">
      <PageIntro title="Saved songs" subtitle="A plain list of the same collection, newest first." />
      {data.soundmarks.length === 0 ? (
        <p className="text-muted">No songs saved yet.</p>
      ) : (
        <ol className="divide-y divide-line rounded-2xl border border-line bg-surface">
          {data.soundmarks.map((m, i) => (
            <li key={m.id} className="flex items-baseline gap-3 px-4 py-3 text-[15px]">
              <span className="w-6 shrink-0 text-right tabular-nums text-muted">{i + 1}</span>
              <span className="min-w-0 flex-1">
                {m.track ? (<><span className="font-medium">{m.track.title}</span> <span className="text-muted">— {m.track.artist}</span></>) : <span className="text-muted">Unidentified moment{m.memoryTitle ? ` · ${m.memoryTitle}` : ""}</span>}
              </span>
              <span className="shrink-0 text-[13px] text-muted">{formatDate(m.capturedAt)}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
