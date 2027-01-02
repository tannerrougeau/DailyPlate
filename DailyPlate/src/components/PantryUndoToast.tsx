import { useEffect, useState } from "react";
import { useAppStore } from "@/store/useAppStore";
import type { PantryEntries } from "@/utils/pantry";

/** G8: removing something from the pantry, with Undo. */
export function usePantryRemoval() {
  const removePantryEntries = useAppStore((s) => s.removePantryEntries);
  const [removed, setRemoved] = useState<{ label: string; undo: () => void } | null>(null);
  useEffect(() => {
    if (!removed) return;
    const t = window.setTimeout(() => setRemoved(null), 8000);
    return () => window.clearTimeout(t);
  }, [removed]);
  return {
    remove: (label: string, entries: PantryEntries) => setRemoved({ label, undo: removePantryEntries(entries) }),
    toast: removed && (
      <div className="fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom))] left-0 right-0 z-[97] px-4 lg:bottom-6" role="status">
        <div className="mx-auto flex max-w-lg items-center gap-2 rounded-2xl bg-slate-900 px-4 py-3 text-sm text-white shadow-lg">
          <p className="min-w-0 flex-1 font-medium">Removed from your pantry: {removed.label}</p>
          <button
            type="button"
            onClick={() => {
              removed.undo();
              setRemoved(null);
            }}
            className="min-h-[36px] rounded-xl bg-white px-3 font-semibold text-slate-900"
          >
            Undo
          </button>
        </div>
      </div>
    ),
  };
}
