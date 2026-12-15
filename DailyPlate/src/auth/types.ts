import type { DailyTargets, PlannedMeal, Recipe } from "@/types";
import type { UserProfile } from "@/types/profile";
import type { TdeeFeedbackEntry } from "@/types/tdeeFeedback";
import type { UsageNoteKey } from "@/store/useAppStore";
import type { HouseholdDayOverride } from "@/utils/household";

/** The signed-in Supabase user. (Before item 48 this held only an email for an on-device account.) */
export interface AuthSession {
  userId: string;
  email: string;
}

/** The data copy kept by the old on-device accounts (read once by sync/legacyAccounts.ts). */
export interface SavedAccountState {
  onboardingComplete: boolean;
  userProfile: UserProfile | null;
  targets: DailyTargets;
  todayDateKey: string;
  plannedMeals: PlannedMeal[];
  dailyPlans: Record<string, PlannedMeal[]>;
  lockedDays: string[];
  lockedMeals: string[];
  selectedPlanDateKey: string | null;
  grocerySelectedDateKeys: string[];
  groceryCheckedKeys: string[];
  groceryOwnedKeys?: string[];
  pantryCheckedKeys?: string[];
  userRecipes?: Recipe[];
  todayHouseholdOverride?: HouseholdDayOverride | null;
  lastBeverageBySlot?: Partial<Record<"breakfast" | "lunch" | "dinner" | "snack", import("@/types").BeverageId>>;
  snackLogs?: Record<string, import("@/types").MealTrackingEntry[]>;
  savedSnacks?: import("@/utils/snackItems").SavedSnack[];
  swapLog?: import("@/utils/personalizationEngine").SwapLogEntry[];
  slotSourceOverrides?: import("@/utils/boughtMeals").SlotSourceOverrides;
  displayPrefs?: Partial<import("@/utils/displayPrefs").DisplayPrefs> | null;
  checkpoints?: import("@/utils/displayPrefs").Checkpoint[];
  myFoods?: import("@/utils/foodTypes").FoodItem[];
  dismissedUsageNotes: Record<UsageNoteKey, boolean>;
  favoriteIds: string[];
  dislikedIds: string[];
  profileAnchoredAt: string | null;
  tdeeFeedbackHistory: TdeeFeedbackEntry[];
  lastFeedbackSubmittedAt: string | null;
  lastFeedbackPromptDismissedAt: string | null;
  adaptiveTdeeEstimate: number | null;
}
