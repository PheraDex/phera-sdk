/**
 * @phera/sdk — build a launchpad on PHERA.
 *
 * PHERA is a CLMM DEX and launchpad on Robinhood Chain. Every token launches on a bonding curve and graduates
 * into PHERA's own concentrated-liquidity DEX, with its liquidity permanently locked.
 *
 * WHAT NEEDS NOBODY'S PERMISSION: trading, quoting, swapping, providing liquidity and reading markets. Those
 * call the contracts directly — no key, no registration, no PHERA server in the path. They keep working
 * whatever happens to phera.pro.
 *
 * WHAT THE CHAIN GATES: creating a launch. `LaunchFactory` requires an EIP-712 media attestation signed by
 * PHERA's attestor, checked on-chain. The SDK obtains it for you — there is still no registration and no key,
 * but the request does travel through PHERA's signer.
 *
 * YOU OWN YOUR LAUNCHPAD'S POLICY. PHERA does not moderate, rate-limit, host images or cap anything on your
 * behalf. Whether to screen an image, where to pin it, how much of the supply a creator may buy, and who may
 * launch at all are yours to decide and to pay for.
 */

export { Phera, robinhoodChain } from "./client.ts";
export {
  DEPLOYMENTS, PHERA_API, PHERA_ATTESTOR, ROBINHOOD, ROBINHOOD_CHAIN_ID, deploymentFor,
  type PheraDeployment,
} from "./chains.ts";
export {
  CURVE_PRICE_MULTIPLE, CURVE_SUPPLY_SOLD_PCT, DEFAULT_DEADLINE_SECONDS, DEFAULT_SLIPPAGE_BPS,
  FEE_STEP_PPM, LAUNCH_FEE_WEI, LAUNCH_TOKEN_DECIMALS, LAUNCH_TOKEN_SUPPLY, LAUNCH_TOKEN_SUPPLY_RAW,
  LaunchState, isLaunchState, MAX_TOTAL_FEE_PPM, MIN_TOTAL_FEE_PPM, PPM, TREASURY_FEE_PPM,
} from "./constants.ts";
export {
  bondingCurveAbi, createLaunchAbi, creatorRevenueDistributorAbi, erc20Abi, launchFactoryAbi, launchTokenAbi,
  nativeExitAbi, nativeZapAbi, routerAbi,
} from "./abi/index.ts";
export { feeConfig, feeConfigProblem, isValidFeeConfig } from "./fees.ts";
export type {
  CreateLaunchParams, CreateLaunchResult, FeeConfig, Market, PheraClientOptions,
  Quote, QuoteAsset, TradeParams,
} from "./types.ts";
