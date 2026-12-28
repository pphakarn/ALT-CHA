import { AppShell } from "@/components/AppShell";

export default function Loading() {
  return (
    <AppShell>
      <div className="animate-pulse space-y-6">
        <div className="space-y-2">
          <div className="h-7 w-64 rounded-lg bg-stone-200" />
          <div className="h-4 w-96 max-w-full rounded bg-stone-200/80" />
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="h-28 rounded-xl border border-stone-200 bg-white p-5"
            >
              <div className="h-9 w-9 rounded-lg bg-stone-200" />
              <div className="mt-4 h-4 w-28 rounded bg-stone-200" />
              <div className="mt-2 h-3 w-20 rounded bg-stone-100" />
            </div>
          ))}
        </div>

        <div className="rounded-xl border border-stone-200 bg-white p-5">
          <div className="h-5 w-44 rounded bg-stone-200" />
          <div className="mt-4 space-y-3">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-10 w-full rounded-lg bg-stone-100" />
            ))}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
