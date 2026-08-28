/**
 * Deployed PHERA contracts, per chain.
 *
 * Every address here is public: each one is published at https://phera.pro/developers/contracts and verified
 * on the Robinhood Chain explorer. They are pinned in the SDK rather than fetched so that a call cannot be
 * redirected by a compromised endpoint — an address that arrives over the network is an address an attacker
 * can change, and these receive tokens.
 */

/** Robinhood Chain mainnet. The only chain PHERA is deployed on. */
export const ROBINHOOD_CHAIN_ID = 4663 as const;

export interface PheraDeployment {
  chainId: number;
  /** Mints launches and enforces the media attestation. */
  launchFactory: `0x${string}`;
  /** CREATE2 deployer for launch tokens. */
  tokenFactory: `0x${string}`;
  /** Concentrated-liquidity factory for graduated markets. */
  concentratedFactory: `0x${string}`;
  /** Swap router. ABI-identical to Uniswap V3's `SwapRouter`, with the fee field named `feePpm`. */
  concentratedRouter: `0x${string}`;
  concentratedQuoter: `0x${string}`;
  positionManager: `0x${string}`;
  concentratedFeeVault: `0x${string}`;
  /** Where the creator fee share accrues. `claim(token, recipient)` pays the caller's balance. */
  creatorRevenueDistributor: `0x${string}`;
  graduationManager: `0x${string}`;
  liquidityLock: `0x${string}`;
  /** Buy a launch with native ETH in one signature. */
  nativeZap: `0x${string}`;
  /** Sell a launch and receive native ETH. */
  nativeExit: `0x${string}`;
  /** Canonical wrapped native on this chain. */
  wrappedNative: `0x${string}`;
  /** First block of this deployment — nothing before it belongs to it. */
  deploymentBlock: number;
}

export const ROBINHOOD: PheraDeployment = {
  chainId: ROBINHOOD_CHAIN_ID,
  launchFactory: "0xD3504c3A32467e5e3c988AaF500Dd689285c587E",
  tokenFactory: "0xdc4f5aFDd39EE727043d8E66180280f0255b0e83",
  concentratedFactory: "0x185f43b9E3e956798b7b9CF0a4FE00463aEe064B",
  concentratedRouter: "0xD388c5d255E43C5C9467790Fc1b30Eb107990D4C",
  concentratedQuoter: "0x787FaAC9bd318af27D560e6dAbD513B00fF5d79B",
  positionManager: "0x6F0F0eEf6BFa2f8DF7C3429cBc91ad09E4E127Dc",
  concentratedFeeVault: "0x0DeDE499262eb34C94812dA864788eFA95Dd2B4f",
  creatorRevenueDistributor: "0xc55bCF6CaAD81581899aa4A850bb8CbfcB9280C5",
  graduationManager: "0xeFfe7475535Cc67BAD03E5e186ab17Dcc989DDa7",
  liquidityLock: "0x2b1c7245D48AC04D548A6EE3316d06F13ff38E92",
  nativeZap: "0xeb1467a800dd88446ca8f6e461af740e91874954",
  nativeExit: "0x9619fb61c3acefd8ee821ad0f4750f98e206aa60",
  wrappedNative: "0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73",
  deploymentBlock: 45_979_598,
};

export const DEPLOYMENTS: Record<number, PheraDeployment> = { [ROBINHOOD_CHAIN_ID]: ROBINHOOD };

export function deploymentFor(chainId: number): PheraDeployment {
  const deployment = DEPLOYMENTS[chainId];
  if (!deployment) {
    throw new Error(`PHERA is not deployed on chain ${chainId}. Deployed chains: ${Object.keys(DEPLOYMENTS).join(", ")}`);
  }
  return deployment;
}

/** The public read API. Serves the indexer; no key, no CORS restriction. */
export const PHERA_API = "https://phera.pro" as const;

/** The attestation signer. Only `createLaunch` needs it; every other call goes straight to the chain. */
export const PHERA_ATTESTOR = "https://attest.phera.pro" as const;
