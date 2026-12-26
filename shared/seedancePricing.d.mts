export function seedancePricing(
  model: { supported_resolutions: string[]; supported_sizes: string[]; supported_durations: number[] },
  form: { mode: string; resolution: string; aspectRatio: string; size: string; duration: string; generateAudio: boolean },
  rates: Record<string, number>
): {
  reason: string;
  sku?: string;
  unitPrice?: number;
  multiplier?: number;
  cost?: number;
  minCost?: number;
  minTokens?: number;
};
