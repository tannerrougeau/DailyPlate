import type { ReactNode } from "react";
import {
  ArrowLeftRight,
  CalendarDays,
  ChefHat,
  Heart,
  Lock,
  MessageSquarePlus,
  Plus,
  Shuffle,
  SkipForward,
  Check,
  ThumbsDown,
  Trash2,
  Utensils,
  X,
} from "lucide-react";
import type { DaySize, PlannedMeal } from "@/types";
import { DaySizeRow } from "@/components/DaySizeRow";
import { mealDisplayName } from "@/utils/recipeDisplay";
import { useOverlayBack } from "@/hooks/useOverlayBack";

type MealActionsMenuProps = {
  meal: PlannedMeal;
  dateKey: string;
  favorite: boolean;
  mealLocked: boolean;
  dayLocked: boolean;
  actionsDisabled: boolean;
  onClose: () => void;
  /** Omitted when there's nothing to swap (a logged or past meal). */
  onSwap?: () => void;
  swapHint?: string;
  onRegenerate: () => void;
  onRemove: () => void;
  onAddNote?: () => void;
  /** Omitted for a snack made from picked foods (F7), which isn't a recipe. */
  onToggleFavorite?: () => void;
  onToggleLock: () => void;
  onMealPrep?: () => void;
  onDetails?: () => void;
  /** S9: "Add to this meal"; omitted for past or locked meals. */
  onAddToMeal?: () => void;
  /** "Size today" for this day only; omitted when the meal is eaten, kept or locked. */
  onDaySize?: (size: DaySize | null) => void;
  /** S10: a leftover can move to these days (same meal, within 4 days of cooking). */
  moveTargets?: { dateKey: string; label: string }[];
  onMoveLeftover?: (toDateKey: string) => void;
  /** Today only: log 1 serving (L1). */
  onAteIt?: () => void;
  /** D10, today only: skip this meal, or undo it. */
  onSkip?: () => void;
  skipped?: boolean;
  /** Q3: dislike this recipe (or undo it); omitted for a one-off "eaten instead" meal. */
  onDislike?: () => void;
  disliked?: boolean;
};

export function MealActionsMenu({
  meal,
  favorite,
  mealLocked,
  dayLocked,
  actionsDisabled,
  onClose,
  onSwap,
  swapHint,
  onRegenerate,
  onRemove,
  onAddNote,
  onToggleFavorite,
  onToggleLock,
  onMealPrep,
  onDetails,
  onAddToMeal,
  onDaySize,
  moveTargets,
  onMoveLeftover,
  onAteIt,
  onSkip,
  skipped = false,
  onDislike,
  disliked = false,
}: MealActionsMenuProps) {
  useOverlayBack(true, onClose);
  function run(action: () => void) {
    action();
    onClose();
  }

  return (
    <div className="fixed inset-0 z-[88] flex items-end justify-center sm:items-center">
      <button
        type="button"
        aria-label="Close menu"
        className="absolute inset-0 bg-slate-900/40 backdrop-blur-[1px]"
        onClick={onClose}
      />
      <section
        role="dialog"
        aria-labelledby="meal-actions-title"
        className="relative z-[89] w-full max-w-lg rounded-t-3xl border border-slate-200 bg-white p-2 shadow-2xl sm:rounded-3xl sm:p-3"
      >
        <div className="flex items-start justify-between gap-3 px-3 pb-2 pt-2">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Meal actions
            </p>
            <h2 id="meal-actions-title" className="mt-0.5 truncate text-base font-bold text-slate-900">
              {mealDisplayName(meal)}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-1">
          {onAteIt && (
            <MenuAction
              icon={<Check className="h-5 w-5" />}
              label="Ate it"
              hint="Log 1 serving"
              onClick={() => run(onAteIt)}
            />
          )}
          {onSkip && (
            <MenuAction
              icon={<SkipForward className="h-5 w-5" />}
              label={skipped ? "Undo skip" : "Skip"}
              hint="Just for today"
              onClick={() => run(onSkip)}
            />
          )}
          {onSwap && (
            <MenuAction
              icon={<ArrowLeftRight className="h-5 w-5" />}
              label="Swap"
              hint={swapHint ?? "Pick another recipe"}
              onClick={() => run(onSwap)}
            />
          )}
          {onDislike && (
            <MenuAction
              icon={<ThumbsDown className={`h-5 w-5 ${disliked ? "fill-current" : ""}`} />}
              label={disliked ? "Undo dislike" : "Dislike"}
              hint="This recipe only"
              onClick={() => run(onDislike)}
            />
          )}
          <MenuAction
            icon={<Shuffle className="h-5 w-5" />}
            label="Regenerate meal"
            hint="New random pick for this slot"
            disabled={actionsDisabled}
            onClick={() => run(onRegenerate)}
          />
          <MenuAction
            icon={<Trash2 className="h-5 w-5" />}
            label="Remove meal"
            hint="Remove from today and your plan"
            disabled={actionsDisabled}
            destructive
            onClick={() => run(onRemove)}
          />
          {onAddNote && (
            <MenuAction
              icon={<MessageSquarePlus className="h-5 w-5" />}
              label="Add note"
              hint="Log what you ate or add a note"
              onClick={() => run(onAddNote)}
            />
          )}
          {onToggleFavorite && (
            <MenuAction
              icon={<Heart className={`h-5 w-5 ${favorite ? "fill-current text-red-500" : ""}`} />}
              label={favorite ? "Remove favorite" : "Favorite"}
              hint="Save to your favorites"
              onClick={() => run(onToggleFavorite)}
            />
          )}

          <div className="my-2 border-t border-slate-100" />

          <MenuAction
            icon={<Lock className="h-5 w-5" />}
            label={mealLocked ? "Unlock meal" : "Lock meal"}
            hint={mealLocked ? "Allow edits again" : "Keep when regenerating"}
            disabled={dayLocked}
            onClick={() => run(onToggleLock)}
          />
          {onMealPrep && (
            <MenuAction
              icon={<ChefHat className="h-5 w-5" />}
              label="Meal prep"
              hint="Batch cook this recipe"
              disabled={actionsDisabled}
              onClick={() => run(onMealPrep)}
            />
          )}
          {onAddToMeal && (
            <MenuAction
              icon={<Plus className="h-5 w-5" />}
              label="Add to this meal"
              hint="Extra vegetables, fruit, sauce"
              onClick={() => run(onAddToMeal)}
            />
          )}
          {onDetails && (
            <MenuAction
              icon={<Utensils className="h-5 w-5" />}
              label="Recipe/Prep details"
              hint="Ingredients, macros, and variations"
              onClick={() => run(onDetails)}
            />
          )}
          {onMoveLeftover && moveTargets && moveTargets.length > 0 && (
            <div className="flex items-center gap-3 rounded-2xl px-3 py-2">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
                <CalendarDays className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-slate-900">Move leftover to</p>
                <div className="mt-1 flex flex-wrap gap-2">
                  {moveTargets.map((t) => (
                    <button
                      key={t.dateKey}
                      type="button"
                      onClick={() => run(() => onMoveLeftover(t.dateKey))}
                      className="min-h-[36px] rounded-xl border border-slate-200 px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
          {onDaySize && <DaySizeRow value={meal.daySize} onChoose={(size) => run(() => onDaySize(size))} />}
        </div>

        <button
          type="button"
          onClick={onClose}
          className="mt-2 w-full rounded-2xl py-3 text-center text-sm font-semibold text-slate-500 hover:bg-slate-50"
        >
          Cancel
        </button>
      </section>
    </div>
  );
}

function MenuAction({
  icon,
  label,
  hint,
  onClick,
  disabled,
  destructive,
}: {
  icon: ReactNode;
  label: string;
  hint: string;
  onClick: () => void;
  disabled?: boolean;
  destructive?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left transition-colors disabled:opacity-40 ${
        destructive ? "hover:bg-red-50" : "hover:bg-slate-50"
      }`}
    >
      <span
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
          destructive ? "bg-red-50 text-red-600" : "bg-slate-100 text-slate-600"
        }`}
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span
          className={`block text-sm font-semibold ${destructive ? "text-red-700" : "text-slate-900"}`}
        >
          {label}
        </span>
        <span className="block truncate text-xs text-slate-400">{hint}</span>
      </span>
    </button>
  );
}
