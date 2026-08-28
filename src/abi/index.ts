/**
 * The ABI fragments the SDK calls.
 *
 * Hand-written rather than dumped from the compiler: an SDK should ship the functions a caller actually uses,
 * with their real parameter names, not four hundred entries of internal surface. Every signature here was read
 * from the deployed, explorer-verified source.
 */

/** ERC-20, the subset a trade needs. */
export const erc20Abi = [
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "account", type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "allowance", stateMutability: "view", inputs: [{ name: "owner", type: "address" }, { name: "spender", type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "approve", stateMutability: "nonpayable", inputs: [{ name: "spender", type: "address" }, { name: "amount", type: "uint256" }], outputs: [{ type: "bool" }] },
  { type: "function", name: "decimals", stateMutability: "view", inputs: [], outputs: [{ type: "uint8" }] },
  { type: "function", name: "symbol", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] },
  { type: "function", name: "name", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] },
  { type: "function", name: "totalSupply", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
] as const;

/** A launch token adds the metadata pointer its creator pinned. */
export const launchTokenAbi = [
  ...erc20Abi,
  { type: "function", name: "metadataURI", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] },
] as const;

/**
 * The bonding curve.
 *
 * `buyExactQuote` and `sellExactToken` are PERMISSIONLESS — no attestation, no allowlist, no role. Anyone may
 * call them on any launch that is `CurveActive`. Only the launch's CREATION is gated.
 */
export const bondingCurveAbi = [
  {
    type: "function", name: "buyExactQuote", stateMutability: "nonpayable",
    inputs: [
      { name: "quoteIn", type: "uint256" }, { name: "minTokenOut", type: "uint256" },
      { name: "recipient", type: "address" }, { name: "deadline", type: "uint256" },
    ],
    outputs: [{ name: "tokenOut", type: "uint256" }],
  },
  {
    type: "function", name: "sellExactToken", stateMutability: "nonpayable",
    inputs: [
      { name: "tokenIn", type: "uint256" }, { name: "minQuoteOut", type: "uint256" },
      { name: "recipient", type: "address" }, { name: "deadline", type: "uint256" },
    ],
    outputs: [{ name: "quoteOut", type: "uint256" }],
  },
  { type: "function", name: "quoteBuy", stateMutability: "view", inputs: [{ name: "quoteIn", type: "uint256" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "quoteSell", stateMutability: "view", inputs: [{ name: "tokenIn", type: "uint256" }], outputs: [{ type: "uint256" }] },
  /** 0 Draft · 1 CurveActive · 2 Graduating · 3 AmmActive. Only 1 accepts curve trades. */
  { type: "function", name: "state", stateMutability: "view", inputs: [], outputs: [{ type: "uint8" }] },
  { type: "function", name: "tokenReserve", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "realQuoteReserve", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "virtualQuoteReserve", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "graduationTarget", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "quoteToken", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] },
  { type: "function", name: "token", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] },
  { type: "function", name: "totalFeePpm", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  /**
   * A BUY during the anti-sniper window pays this, not the base fee — up to 40% decaying over six seconds
   * when the launch opted into protection. Reading `totalFeePpm` for a buy quotes a fee the curve will not
   * charge; the SDK reads this one and falls back only if the launch predates it.
   */
  { type: "function", name: "currentBuyFeePpm", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
] as const;

/** Resolves a token to its curve, and holds the per-quote configuration a launch must respect. */
export const launchFactoryAbi = [
  { type: "function", name: "launchForToken", stateMutability: "view", inputs: [{ name: "token", type: "address" }], outputs: [{ type: "address" }] },
  { type: "function", name: "isLaunch", stateMutability: "view", inputs: [{ name: "launch", type: "address" }], outputs: [{ type: "bool" }] },
  {
    type: "function", name: "quoteConfig", stateMutability: "view",
    inputs: [{ name: "quoteAsset", type: "address" }],
    outputs: [
      { name: "allowed", type: "bool" }, { name: "altPayoutEligible", type: "bool" },
      { name: "priceFeed", type: "address" }, { name: "minGraduationTarget", type: "uint256" },
      { name: "maxGraduationTarget", type: "uint256" }, { name: "initialVirtualQuoteReserve", type: "uint256" },
    ],
  },
  { type: "function", name: "LAUNCH_FEE", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "MIN_TOTAL_FEE_PPM", stateMutability: "view", inputs: [], outputs: [{ type: "uint24" }] },
  { type: "function", name: "MAX_TOTAL_FEE_PPM", stateMutability: "view", inputs: [], outputs: [{ type: "uint24" }] },
] as const;

/** Buy a launch with native ETH in one signature — the zap wraps and buys. Buy-only by design. */
export const nativeZapAbi = [
  {
    type: "function", name: "buyCurveWithNative", stateMutability: "payable",
    inputs: [
      { name: "launch", type: "address" }, { name: "minTokenOut", type: "uint256" }, { name: "deadline", type: "uint256" },
    ],
    outputs: [{ name: "tokenOut", type: "uint256" }],
  },
  { type: "function", name: "wrappedNative", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] },
] as const;

/** Sell a launch and receive native ETH. Needs an ERC-20 allowance on the launch token. */
export const nativeExitAbi = [
  {
    type: "function", name: "sellCurveForNative", stateMutability: "nonpayable",
    inputs: [
      { name: "launch", type: "address" }, { name: "tokenIn", type: "uint256" },
      { name: "minNativeOut", type: "uint256" }, { name: "deadline", type: "uint256" },
    ],
    outputs: [{ name: "nativeOut", type: "uint256" }],
  },
  { type: "function", name: "wrappedNative", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] },
] as const;

/**
 * The swap router for graduated markets.
 *
 * `exactInputSingle` carries the SAME selector as Uniswap V3's: the tuple is
 * `(address,address,uint24,address,uint256,uint256,uint256,uint160)` in the same order. The field is named
 * `feePpm` rather than `fee` — a field name is not part of an ABI — and PHERA's unit is parts per million,
 * so 10000 is 1.00%. An existing V3 integration reaches PHERA by changing two addresses.
 */
export const routerAbi = [
  {
    type: "function", name: "exactInputSingle", stateMutability: "payable",
    inputs: [{
      name: "params", type: "tuple",
      components: [
        { name: "tokenIn", type: "address" }, { name: "tokenOut", type: "address" },
        { name: "feePpm", type: "uint24" }, { name: "recipient", type: "address" },
        { name: "deadline", type: "uint256" }, { name: "amountIn", type: "uint256" },
        { name: "amountOutMinimum", type: "uint256" }, { name: "sqrtPriceLimitX96", type: "uint160" },
      ],
    }],
    outputs: [{ name: "amountOut", type: "uint256" }],
  },
] as const;

/** Where the creator fee share accrues. `claim` pays MSG.SENDER's balance, so a contract can be the creator. */
export const creatorRevenueDistributorAbi = [
  {
    type: "function", name: "claim", stateMutability: "nonpayable",
    inputs: [{ name: "token", type: "address" }, { name: "recipient", type: "address" }],
    outputs: [{ name: "amount", type: "uint256" }],
  },
  {
    type: "function", name: "claimable", stateMutability: "view",
    inputs: [{ name: "creator", type: "address" }, { name: "token", type: "address" }],
    outputs: [{ type: "uint256" }],
  },
] as const;

/**
 * `createLaunch`, and the event it emits.
 *
 * The attestation is the third argument and the factory verifies it on-chain against an immutable attestor
 * address — this is the one call in the protocol that PHERA gates. The flat creation fee is attached as
 * native value; the optional first buy is pulled as an ERC-20, so it needs an allowance on the factory.
 */
export const createLaunchAbi = [
  {
    type: "function", name: "createLaunch", stateMutability: "payable",
    inputs: [
      {
        name: "config", type: "tuple",
        components: [
          { name: "name", type: "string" }, { name: "symbol", type: "string" },
          { name: "metadataHash", type: "bytes32" }, { name: "metadataURI", type: "string" },
          { name: "creator", type: "address" }, { name: "quoteToken", type: "address" },
          { name: "graduationTarget", type: "uint256" },
          {
            name: "feeConfig", type: "tuple",
            components: [
              { name: "totalFeePpm", type: "uint24" }, { name: "lpSharePpm", type: "uint24" },
              { name: "creatorSharePpm", type: "uint24" }, { name: "treasurySharePpm", type: "uint24" },
              { name: "insuranceSharePpm", type: "uint24" },
            ],
          },
          { name: "initialPurchase", type: "uint256" }, { name: "initialPurchaseMinOut", type: "uint256" },
          { name: "creatorBuybackBurn", type: "bool" }, { name: "launchProtectionEnabled", type: "bool" },
        ],
      },
      { name: "userSalt", type: "bytes32" },
      {
        name: "attestation", type: "tuple",
        components: [
          { name: "imageHash", type: "bytes32" }, { name: "validUntil", type: "uint64" },
          { name: "nonce", type: "bytes32" }, { name: "signature", type: "bytes" },
        ],
      },
    ],
    outputs: [{ name: "launch", type: "address" }, { name: "token", type: "address" }],
  },
  {
    type: "event", name: "LaunchCreated",
    inputs: [
      { name: "launch", type: "address", indexed: true }, { name: "token", type: "address", indexed: true },
      { name: "creator", type: "address", indexed: true }, { name: "quoteToken", type: "address", indexed: false },
      { name: "graduationTarget", type: "uint256", indexed: false },
    ],
  },
] as const;
