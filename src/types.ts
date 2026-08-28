import type { Address, Hash, PublicClient, WalletClient } from "viem";

/** What the SDK needs to read the chain, and to sign when a call writes. */
export interface PheraClientOptions {
  /** Defaults to Robinhood Chain (4663). */
  chainId?: number;
  /** A viem public client. One is created from `rpcUrl` when omitted. */
  publicClient?: PublicClient;
  /** Required for anything that writes. Reads work without it. */
  walletClient?: WalletClient;
  /** Overrides the default RPC. Only used when `publicClient` is omitted. */
  rpcUrl?: string;
  /** Overrides the read API. Point it at your own mirror if you run one. */
  apiUrl?: string;
  /** Overrides the attestation signer. Only `createLaunch` uses it. */
  attestorUrl?: string;
  /** Slippage tolerance in basis points, applied when a call gives no explicit minimum. Default 50 (0.50%). */
  slippageBps?: number;
}

/**
 * A market, EXACTLY as the indexer returns it.
 *
 * Every field here was read from a live response rather than assumed — an SDK type that promises a field the
 * API does not send hands the caller `undefined` at runtime with the compiler saying it is a string. Note
 * what is NOT here: the quote's SYMBOL. The payload carries the quote's address and decimals only, so the
 * symbol is resolved from the token itself; `Phera.quoteSymbol()` does that and caches it, because an ERC-20
 * symbol never changes.
 */
export interface Market {
  token: Address;
  launch: Address;
  name: string;
  symbol: string;
  imageUrl: string | null;
  creator: Address | null;
  /** The quote asset's ADDRESS. Its symbol is not in the payload — resolve it from the token. */
  quote: Address;
  quoteDecimals: number;
  /** `CURVE_ACTIVE` while bonding, `AMM_ACTIVE` once graduated. */
  state: string;
  graduated: boolean;
  /** The graduated pool, or null while the launch is still on its curve. */
  pool: Address | null;
  /** Quote asset per whole launch token. */
  price: number;
  marketCapQuote: number;
  raisedQuote: number;
  graduationTargetQuote: number;
  progressPct: number;
  volumeQuote: number;
  usdVolume: number;
  tradeCount: number;
  buyCount: number;
  change24hPct: number | null;
  createdBlock: number;
  createdAt: number;
  /** The launch's immutable fee split, in ppm. Null until the scanner has read all three components. */
  curveFeePpm: number | null;
  launchCreatorFeePpm: number | null;
  launchLpFeePpm: number | null;
  launchTreasuryFeePpm: number | null;
  /** The BuyBack+Burn contract, when the creator opted in at launch. */
  buybackBurner: Address | null;
  /** The graduated pool's LP fee share, in ppm. Null while the launch is on its curve. */
  lpFeePpm: number | null;
}

/** A quote, before slippage is applied. */
export interface Quote {
  /** What you put in, in the input asset's own units. */
  amountIn: bigint;
  /** What the curve or pool returns, before your minimum is enforced. */
  amountOut: bigint;
  /** The fee this trade actually pays, in ppm. A protected buy pays more than the base. */
  feePpm: number;
  /** `amountOut` less the slippage tolerance — what the SDK sends as the on-chain floor. */
  minimumOut: bigint;
}

export interface TradeParams {
  /** The launch token. The SDK resolves its curve or pool. */
  token: Address;
  /** Input amount, in the input asset's own units. */
  amountIn: bigint;
  /** Overrides the client's slippage for this trade. */
  slippageBps?: number;
  /** Defaults to the wallet's own address. */
  recipient?: Address;
  /** Unix seconds. Defaults to twenty minutes out. */
  deadline?: bigint;
}

/**
 * The immutable fee split a launch is created with.
 *
 * `totalFeePpm` must be between 5,000 and 20,000 in steps of 500, and `treasurySharePpm` must be exactly
 * 1,000 — the contract rejects anything else. The remainder splits freely: either share may be zero.
 */
export interface FeeConfig {
  totalFeePpm: number;
  creatorSharePpm: number;
  lpSharePpm: number;
  treasurySharePpm: number;
  insuranceSharePpm: number;
}

export interface CreateLaunchParams {
  name: string;
  symbol: string;
  /** Where the token's metadata JSON lives. YOU pin this — PHERA does not host it. */
  metadataURI: string;
  /** keccak256 of the metadata document. */
  metadataHash: `0x${string}`;
  /** keccak256 of the image bytes. YOU host and moderate the image. */
  imageHash: `0x${string}`;
  /**
   * WHO RECEIVES THE CREATOR FEE SHARE, for the life of the token.
   *
   * A wallet, or a contract — `CreatorRevenueDistributor.claim` pays whoever calls it, so a splitter contract
   * can sit here and divide the share between your platform and the user who created the token. That is how a
   * launchpad built on PHERA earns from every token it mints; see `examples/creator-splitter`.
   */
  creator: Address;
  /** One of the registered quote assets. `phera.quotes()` lists them. */
  quoteToken: Address;
  /** In the quote's own units, inside the band `quoteConfig` reports for that asset. */
  graduationTarget: bigint;
  feeConfig: FeeConfig;
  /** Optional first buy, executed atomically with creation. Zero for none. */
  initialPurchase: bigint;
  /** Floor for that first buy. The SDK computes it from a fresh-curve quote when omitted. */
  initialPurchaseMinOut?: bigint;
  /** Immutable: routes the creator share to the BuyBack+Burn contract instead of a claimant. */
  creatorBuybackBurn: boolean;
  /** Immutable: charges a decaying anti-sniper surcharge for the first six seconds. */
  launchProtection: boolean;
  /**
   * The salt the factory hashes into the token's CREATE2 address. Random when omitted.
   *
   * Pin it to mine a vanity address: the factory derives the token from
   * `keccak256(chainId, creator, userSalt)`, so searching salts searches addresses.
   */
  userSalt?: `0x${string}`;
}

export interface CreateLaunchResult {
  hash: Hash;
  token: Address;
  launch: Address;
}

/** A registered quote asset a launch may be paired against. */
export interface QuoteAsset {
  address: Address;
  symbol: string;
  decimals: number;
  /** `native` (WETH), `stable` (USDG), `stock`, or `meme`. */
  kind: string;
  minGraduationTarget: bigint;
  maxGraduationTarget: bigint;
  initialVirtualQuoteReserve: bigint;
}
