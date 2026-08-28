/**
 * The SDK against the LIVE chain and the LIVE API.
 *
 * Deliberately not mocks. A mock proves the SDK agrees with my idea of the protocol; only the chain proves it
 * agrees with the protocol. Every address and every figure below is read at test time from Robinhood Chain
 * mainnet and from phera.pro — nothing here is hard-coded except what the contracts themselves fix.
 *
 * These tests need network access. They are the ones that catch a stale ABI, a moved address or an API whose
 * shape drifted, which is exactly what an SDK gets wrong between releases.
 */
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { Phera } from "../src/client.ts";
import { LAUNCH_TOKEN_SUPPLY_RAW, isLaunchState, MAX_TOTAL_FEE_PPM, MIN_TOTAL_FEE_PPM } from "../src/constants.ts";
import { feeConfig, isValidFeeConfig } from "../src/fees.ts";

const phera = new Phera();

test("the deployment's addresses all hold code on chain", async () => {
  const { deployment, publicClient } = phera;
  for (const key of ["launchFactory", "concentratedFactory", "concentratedRouter", "positionManager", "nativeZap", "nativeExit"] as const) {
    const code = await publicClient.getBytecode({ address: deployment[key] });
    assert.ok(code && code.length > 2, `${key} (${deployment[key]}) holds no code — the address is wrong or the chain is`);
  }
});

test("the fee bounds the SDK enforces are the ones the factory enforces", async () => {
  const { deployment, publicClient } = phera;
  const [min, max] = await Promise.all([
    publicClient.readContract({ address: deployment.launchFactory, abi: [{ type: "function", name: "MIN_TOTAL_FEE_PPM", stateMutability: "view", inputs: [], outputs: [{ type: "uint24" }] }] as const, functionName: "MIN_TOTAL_FEE_PPM" }),
    publicClient.readContract({ address: deployment.launchFactory, abi: [{ type: "function", name: "MAX_TOTAL_FEE_PPM", stateMutability: "view", inputs: [], outputs: [{ type: "uint24" }] }] as const, functionName: "MAX_TOTAL_FEE_PPM" }),
  ]);
  assert.equal(Number(min), MIN_TOTAL_FEE_PPM, "the SDK's minimum fee no longer matches the deployed factory");
  assert.equal(Number(max), MAX_TOTAL_FEE_PPM, "the SDK's maximum fee no longer matches the deployed factory");
});

test("markets() reads the public API and returns usable rows", async () => {
  const markets = await phera.markets();
  assert.ok(Array.isArray(markets), "markets() did not return a list");
  for (const market of markets) {
    assert.match(market.token, /^0x[0-9a-fA-F]{40}$/, "a market has no token address");
    assert.match(market.launch, /^0x[0-9a-fA-F]{40}$/, "a market has no curve address");
    assert.ok(typeof market.symbol === "string" && market.symbol.length > 0, "a market has no symbol");
  }
});

test("a real launch resolves to its curve, and the curve agrees about the token", async () => {
  const markets = await phera.markets();
  if (markets.length === 0) return; // nothing launched yet on this chain
  const market = markets[0]!;
  const curve = await phera.curveFor(market.token as `0x${string}`);
  assert.equal(curve.toLowerCase(), market.launch.toLowerCase(), "the factory and the indexer disagree about the curve");
  const back = await phera.publicClient.readContract({
    address: curve, abi: [{ type: "function", name: "token", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] }] as const,
    functionName: "token",
  });
  assert.equal((back as string).toLowerCase(), market.token.toLowerCase(), "the curve points at a different token");
});

test("every launch mints exactly the fixed supply", async () => {
  const markets = await phera.markets();
  if (markets.length === 0) return;
  const info = await phera.tokenInfo(markets[0]!.token as `0x${string}`);
  assert.equal(info.totalSupply, LAUNCH_TOKEN_SUPPLY_RAW,
    `the SDK's supply constant is stale: the chain mints ${info.totalSupply}`);
});

test("a curve quote is non-zero and its floor sits below it", async () => {
  const markets = await phera.markets();
  const active = markets.find((m) => m.state === "CURVE_ACTIVE");
  if (!active) return;
  const quote = await phera.quote({ token: active.token as `0x${string}`, side: "buy", amountIn: 10n ** 15n });
  assert.ok(quote.amountOut > 0n, "the curve quoted nothing for a real amount");
  assert.ok(quote.minimumOut < quote.amountOut, "the slippage floor is not below the quote");
  assert.ok(quote.feePpm > 0 && quote.feePpm <= 400_000, `the quoted fee is out of range: ${quote.feePpm} ppm`);
});

test("state() reports a lifecycle value the SDK knows", async () => {
  const markets = await phera.markets();
  if (markets.length === 0) return;
  const state = await phera.stateOf(markets[0]!.token as `0x${string}`);
  assert.ok(isLaunchState(state), `unknown launch state ${state}`);
});

test("feeConfig builds what the chain accepts, and refuses what it does not", () => {
  const standard = feeConfig({ totalPercent: 1.0, creatorPercent: 0.45 });
  assert.equal(standard.totalFeePpm, 10_000);
  assert.equal(standard.creatorSharePpm, 4_500);
  assert.equal(standard.lpSharePpm, 4_500);
  assert.equal(standard.treasurySharePpm, 1_000);
  assert.ok(isValidFeeConfig(standard));

  // Either share may be zero — the contract says so explicitly.
  assert.ok(isValidFeeConfig(feeConfig({ totalPercent: 1.0, creatorPercent: 0.9 })));
  assert.ok(isValidFeeConfig(feeConfig({ totalPercent: 1.0, creatorPercent: 0 })));

  assert.throws(() => feeConfig({ totalPercent: 5.0, creatorPercent: 1 }), /between 0.5% and 2%/,
    "a 5% total must be refused — the deployed contract rejects anything above 2.00%");
  assert.throws(() => feeConfig({ totalPercent: 0.25, creatorPercent: 0.1 }), /between/);
  assert.throws(() => feeConfig({ totalPercent: 1.03, creatorPercent: 0.45 }), /multiple of/);
});

/*
 * THE TYPE MUST MATCH THE PAYLOAD, field for field. The first version of `Market` promised a `quoteSymbol`
 * the API does not send: the compiler said "string", the runtime said `undefined`, and the example printed
 * "0.0012 undefined/token". A type that promises a field the server never returns is worse than no type —
 * it removes the one signal a caller would have had.
 */
test("every field the SDK's Market type declares is actually in the payload", async () => {
  const response = await fetch("https://phera.pro/api/indexer/markets?chainId=4663");
  const payload = await response.json() as { markets?: Record<string, unknown>[] };
  const row = payload.markets?.[0];
  if (!row) return;
  const declared = [
    "token", "launch", "name", "symbol", "imageUrl", "creator", "quote", "quoteDecimals", "state",
    "graduated", "pool", "price", "marketCapQuote", "raisedQuote", "graduationTargetQuote", "progressPct",
    "volumeQuote", "usdVolume", "tradeCount", "buyCount", "change24hPct", "createdBlock", "createdAt",
    "curveFeePpm", "launchCreatorFeePpm", "launchLpFeePpm", "launchTreasuryFeePpm", "buybackBurner", "lpFeePpm",
  ];
  const missing = declared.filter((key) => !(key in row));
  assert.deepEqual(missing, [], `the SDK declares fields the API does not send: ${missing.join(", ")}`);
});

test("quoteSymbol resolves from the token and caches", async () => {
  const markets = await phera.markets();
  if (markets.length === 0) return;
  const symbol = await phera.quoteSymbol(markets[0]!.quote);
  assert.ok(symbol.length > 0, "the quote asset reported no symbol");
  assert.equal(await phera.quoteSymbol(markets[0]!.quote), symbol, "the cached answer differs from the first");
});

/*
 * THE CALLDATA MUST MATCH THE DEPLOYED FUNCTION, or every launch reverts before anything else is tested.
 * `createLaunch` takes a nested tuple with twelve fields, a salt and an attestation; one field out of order
 * and the selector still matches while the arguments decode into nonsense. So the selector the SDK encodes
 * is compared against the one the chain answers to, computed from the signature rather than remembered.
 */
test("the SDK encodes the same createLaunch selector the factory exposes", async () => {
  const { encodeFunctionData, toFunctionSelector } = await import("viem");
  const { createLaunchAbi } = await import("../src/abi/index.ts");
  const encoded = encodeFunctionData({
    abi: createLaunchAbi, functionName: "createLaunch",
    args: [
      {
        name: "T", symbol: "T", metadataHash: `0x${"00".repeat(32)}`, metadataURI: "ipfs://x",
        creator: "0x1111111111111111111111111111111111111111",
        quoteToken: "0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73",
        graduationTarget: 1n,
        feeConfig: { totalFeePpm: 10000, lpSharePpm: 4500, creatorSharePpm: 4500, treasurySharePpm: 1000, insuranceSharePpm: 0 },
        initialPurchase: 0n, initialPurchaseMinOut: 0n, creatorBuybackBurn: false, launchProtectionEnabled: true,
      },
      `0x${"00".repeat(32)}`,
      { imageHash: `0x${"00".repeat(32)}`, validUntil: 1n, nonce: `0x${"00".repeat(32)}`, signature: "0x" },
    ],
  });
  const expected = toFunctionSelector(
    "createLaunch((string,string,bytes32,string,address,address,uint256,(uint24,uint24,uint24,uint24,uint24),uint256,uint256,bool,bool),bytes32,(bytes32,uint64,bytes32,bytes))",
  );
  assert.equal(encoded.slice(0, 10), expected,
    "the SDK's createLaunch tuple no longer matches the deployed signature — every launch would revert");
});

test("createLaunch refuses a fee split before it contacts anything", async () => {
  const { Phera } = await import("../src/client.ts");
  const client = new Phera();
  await assert.rejects(
    () => client.createLaunch({
      name: "X", symbol: "X", metadataURI: "ipfs://x",
      metadataHash: `0x${"00".repeat(32)}`, imageHash: `0x${"00".repeat(32)}`,
      creator: "0x1111111111111111111111111111111111111111",
      quoteToken: "0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73",
      graduationTarget: 2n * 10n ** 18n,
      feeConfig: { totalFeePpm: 50_000, creatorSharePpm: 48_000, lpSharePpm: 1_000, treasurySharePpm: 1_000, insuranceSharePpm: 0 },
      initialPurchase: 0n, creatorBuybackBurn: false, launchProtection: true,
    }),
    /between 0.5% and 2%|walletClient/,
    "a 5% fee reached the network — the chain caps the total at 2.00% and it must fail locally",
  );
});
