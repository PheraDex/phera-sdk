/**
 * The protocol's economic constants.
 *
 * These are properties of the DEPLOYED contracts, restated here so a caller can size a trade without a chain
 * read. Anything that could drift is read from the chain instead — the fee bounds below are asserted by
 * `LaunchFactory._validFeeConfig`, so a config outside them reverts rather than being silently accepted.
 */

/** Every PHERA launch mints exactly this, once, in its constructor. No mint, no burn, no owner. */
export const LAUNCH_TOKEN_SUPPLY = 10_000;
export const LAUNCH_TOKEN_SUPPLY_RAW = 10_000n * 10n ** 18n;
export const LAUNCH_TOKEN_DECIMALS = 18;

/** Flat protocol fee at creation, in native ETH, whatever the pair. Forwarded to the treasury in the same tx. */
export const LAUNCH_FEE_WEI = 500_000_000_000_000n; // 0.0005 ETH

/**
 * Trading fee bounds, enforced on-chain by `LaunchFactory._validFeeConfig`.
 *
 * A launch picks its total once, at creation, and it is immutable afterwards. The treasury share is a flat
 * 0.10% that neither the caller nor PHERA can change — it is an `immutable` on the fee vault. Everything else
 * (total − treasury) splits freely between the creator share and the LP share; either may be 0% so the other
 * takes the whole remainder.
 */
export const MIN_TOTAL_FEE_PPM = 5_000;    // 0.50%
export const MAX_TOTAL_FEE_PPM = 20_000;   // 2.00%
export const FEE_STEP_PPM = 500;           // 0.05%
export const TREASURY_FEE_PPM = 1_000;     // 0.10%, immutable

/** Parts per million: 10_000 ppm = 1.00%. */
export const PPM = 1_000_000;

/**
 * The curve's shape, and why it is the same for every quote asset.
 *
 * A launch graduates when its REAL quote reserve reaches the target, and its starting virtual reserve is
 * always `target / 3`. That single rule produces the two figures the interface publishes: 75% of the supply
 * sells on the curve, and the price climbs exactly 16x from launch to graduation — independent of which asset
 * the launch is paired against.
 */
export const CURVE_SUPPLY_SOLD_PCT = 75;
export const CURVE_PRICE_MULTIPLE = 16;

/** Launch lifecycle, as `BondingCurve.state()` reports it. Only `CurveActive` accepts curve trades. */
export const LaunchState = {
  Draft: 0,
  CurveActive: 1,
  Graduating: 2,
  AmmActive: 3,
} as const;
export type LaunchState = (typeof LaunchState)[keyof typeof LaunchState];

/** True when the value is a lifecycle state this SDK knows. */
export function isLaunchState(value: number): value is LaunchState {
  return Object.values(LaunchState).includes(value as LaunchState);
}

/** How long a signed transaction stays valid by default. */
export const DEFAULT_DEADLINE_SECONDS = 1_200;

/** Default slippage tolerance, in basis points. 50 = 0.50%. */
export const DEFAULT_SLIPPAGE_BPS = 50;
