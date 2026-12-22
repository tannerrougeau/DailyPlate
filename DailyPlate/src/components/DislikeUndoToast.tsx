import { useEffect } from "react";
import { useAppStore } from "@/store/useAppStore";

/** Q3: after a dislike took a recipe off the plan, say where and offer Undo. */
export function DislikeUndoToast() {
  const undo = useAppStore((s) => s.dislikeUndo);
  const undoDislike = useAppStore((s) => s.undoDislike);
  const clearDislikeUndo = useAppStore((s) => s.clearDislikeUndo);

  useEffect(() => {
    if (!undo) return;
    const t = window.setTimeout(clearDislikeUndo, 8000);
    return () => window.clearTimeout(t);
  }, [undo, clearDislikeUndo]);

  if (!undo) return null;
  return (
    <div
      className="fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom))] left-0 right-0 z-50 px-4 lg:bottom-6 lg:pl-60"
      role="status"
    >
      <div className="mx-auto flex max-w-lg items-center gap-2 rounded-2xl bg-slate-900 px-4 py-3 text-sm text-white shadow-lg">
        <p className="min-w-0 flex-1 font-medium">
          {undo.recipeName} {(undo.recipeCount ?? 1) > 1 ? "are" : "is"} off your plan on {undo.days}{" "}
          {undo.days === 1 ? "day" : "days"}.
        </p>
        <button
          type="button"
          onClick={undoDislike}
          className="min-h-[36px] rounded-xl bg-white px-3 font-semibold text-slate-900"
        >
          Undo
        </button>
      </div>
    </div>
  );
}
