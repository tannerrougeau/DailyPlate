/** "Describe it": the AI splits a typed meal into foods and amounts. Never calories or weights (L4). */
export type DescribedFood = {
  /** Plain, searchable name: "scrambled eggs". */
  name: string;
  brand: string | null;
  /** null when no amount was given. */
  amount: number | null;
  /** "oz", "tbsp", "slice"; null for counted foods ("2 eggs") or when none was given. */
  unit: string | null;
  confidence: number;
};

export type DescribeErrorCode = "bad_request" | "limit_reached" | "describe_failed";
export type DescribeResponse =
  | { foods: DescribedFood[] }
  | { error: DescribeErrorCode; cause?: import("../scan/providers/claude").ProviderFailure };

export type DescribeOptions = { signal?: AbortSignal; timeLeftMs?: () => number };
export interface DescribeProvider {
  name: string;
  model: string;
  split(text: string, options?: DescribeOptions): Promise<DescribedFood[]>;
}

export const DESCRIBE_MAX_CHARS = 300;
export const DESCRIBE_MAX_FOODS = 15;
