import { FEE_STEP_PPM, MAX_TOTAL_FEE_PPM, MIN_TOTAL_FEE_PPM, TREASURY_FEE_PPM } from "./constants.ts";
import type { FeeConfig } from "./types.ts";

/**
 * Build a launch's immutable fee split, and refuse a configuration the chain would reject.
 *
 * The rules are the contract's, not the SDK's — `LaunchFactory._validFeeConfig` enforces every one of them,
 * so a bad config costs a reverted transaction and its gas. Checking here turns that into an error before
 * anything is signed.
 *
 * WHAT YOU CONTROL: the total (0.50%–2.00% in 0.05% steps) and how the remainder splits between the creator
 * share and the LP share. Either may be zero, so one side can take the whole remainder.
 *
 * WHAT NOBODY CONTROLS: the 0.10% treasury share. It is fixed in the contract and its destination is an
 * `immutable` on the fee vault — PHERA cannot redirect it either, and it is charged identically on launches
 * created from phera.pro and from any launchpad built on this SDK.
 *
 * @example A 1.00% total, split evenly between creator and LP:
 *   feeConfig({ totalPercent: 1.0, creatorPercent: 0.45 })
 */
export function feeConfig(input: {
  /** Total trading fee, as a percentage. 0.50 to 2.00, in steps of 0.05. */
  totalPercent: number;
  /** The creator's share, as a percentage of the trade. The LP share takes whatever remains. */
  creatorPercent: number;
}): FeeConfig {
  const totalFeePpm = Math.round(input.totalPercent * 10_000);
  const creatorSharePpm = Math.round(input.creatorPercent * 10_000);
  const lpSharePpm = totalFeePpm - TREASURY_FEE_PPM - creatorSharePpm;
  const config: FeeConfig = {
    totalFeePpm,
    creatorSharePpm,
    lpSharePpm,
    treasurySharePpm: TREASURY_FEE_PPM,
    insuranceSharePpm: 0,
  };
  const problem = feeConfigProblem(config);
  if (problem) throw new Error(problem);
  return config;
}

/** Null when the chain would accept this config, otherwise the reason it would not. */
export function feeConfigProblem(config: FeeConfig): string | null {
  if (config.totalFeePpm < MIN_TOTAL_FEE_PPM || config.totalFeePpm > MAX_TOTAL_FEE_PPM) {
    return `The total fee must be between ${MIN_TOTAL_FEE_PPM / 10_000}% and ${MAX_TOTAL_FEE_PPM / 10_000}%; got ${config.totalFeePpm / 10_000}%`;
  }
  if (config.totalFeePpm % FEE_STEP_PPM !== 0) {
    return `The total fee must be a multiple of ${FEE_STEP_PPM / 10_000}%; got ${config.totalFeePpm / 10_000}%`;
  }
  if (config.treasurySharePpm !== TREASURY_FEE_PPM) {
    return `The treasury share is fixed at ${TREASURY_FEE_PPM / 10_000}% and cannot be changed by anyone, PHERA included`;
  }
  if (config.insuranceSharePpm !== 0) return "The insurance share must be 0";
  if (config.creatorSharePpm < 0 || config.lpSharePpm < 0) {
    return "Neither the creator share nor the LP share may be negative";
  }
  if (config.creatorSharePpm + config.lpSharePpm + config.treasurySharePpm !== config.totalFeePpm) {
    return "The three shares must sum to exactly the total fee";
  }
  return null;
}

export function isValidFeeConfig(config: FeeConfig): boolean {
  return feeConfigProblem(config) === null;
}
