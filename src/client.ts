import {
  createPublicClient, decodeEventLog, defineChain, encodeFunctionData, http,
  type Address, type Hash, type PublicClient, type WalletClient,
} from "viem";
import {
  bondingCurveAbi, createLaunchAbi, erc20Abi, launchFactoryAbi, launchTokenAbi,
  nativeExitAbi, nativeZapAbi,
} from "./abi/index.ts";
import { deploymentFor, PHERA_API, PHERA_ATTESTOR, ROBINHOOD_CHAIN_ID, type PheraDeployment } from "./chains.ts";
import {
  DEFAULT_DEADLINE_SECONDS, DEFAULT_SLIPPAGE_BPS, LaunchState,
} from "./constants.ts";
import { LAUNCH_FEE_WEI, LAUNCH_TOKEN_SUPPLY_RAW } from "./constants.ts";
import { feeConfigProblem } from "./fees.ts";
import type {
  CreateLaunchParams, CreateLaunchResult, Market, PheraClientOptions, Quote, QuoteAsset, TradeParams,
} from "./types.ts";

/** Robinhood Chain, as viem describes a chain. */
export const robinhoodChain = defineChain({
  id: ROBINHOOD_CHAIN_ID,
  name: "Robinhood Chain",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc.mainnet.chain.robinhood.com"] } },
  blockExplorers: { default: { name: "Blockscout", url: "https://robinhoodchain.blockscout.com" } },
});

/**
 * The PHERA client.
 *
 * Reads need nothing but an RPC. Writes need a `walletClient`. Only `createLaunch` contacts PHERA at all —
 * every other call goes straight to the chain, so trading keeps working whatever happens to our servers.
 */
/*
 * The public Robinhood Chain endpoint rate-limits per IP in 60-second windows, and answers a throttled call
 * with HTTP 429 plus `Retry-After: 48`. viem does NOT wait for that header here: measured against viem 2.56.0,
 * a defaulted transport gave up after 1.3 SECONDS against a server asking for 48 -- so the SDK was turning a
 * throttle that resolves itself into a hard failure for every caller.
 *
 * viem backs off as `retryDelay * 2^attempt`, so 4s over four attempts spans 4 + 8 + 16 + 32 = 60 seconds,
 * which is exactly the window the endpoint documents. A call that still fails after that is a real failure
 * and is thrown, because a read that silently returns nothing is worse than one that says it could not run.
 *
 * Pass your own `publicClient` to choose different behaviour.
 */
const RPC_RETRY_COUNT = 4;
const RPC_RETRY_DELAY_MS = 4_000;

export class Phera {
  readonly deployment: PheraDeployment;
  readonly publicClient: PublicClient;
  readonly walletClient?: WalletClient;
  readonly apiUrl: string;
  readonly attestorUrl: string;
  readonly slippageBps: number;

  constructor(options: PheraClientOptions = {}) {
    const chainId = options.chainId ?? ROBINHOOD_CHAIN_ID;
    this.deployment = deploymentFor(chainId);
    this.publicClient = options.publicClient
      ?? createPublicClient({
        chain: robinhoodChain,
        transport: http(options.rpcUrl, { retryCount: RPC_RETRY_COUNT, retryDelay: RPC_RETRY_DELAY_MS }),
      });
    this.walletClient = options.walletClient;
    this.apiUrl = (options.apiUrl ?? PHERA_API).replace(/\/+$/, "");
    this.attestorUrl = (options.attestorUrl ?? PHERA_ATTESTOR).replace(/\/+$/, "");
    this.slippageBps = options.slippageBps ?? DEFAULT_SLIPPAGE_BPS;
  }

  // ── Reads ─────────────────────────────────────────────────────────────────────────────────────────────

  /** Every market the indexer knows, newest first. No key, no auth. */
  async markets(): Promise<Market[]> {
    const response = await fetch(`${this.apiUrl}/api/indexer/markets?chainId=${this.deployment.chainId}`);
    if (!response.ok) throw new Error(`PHERA API returned ${response.status}`);
    const payload = await response.json() as { markets?: Market[] };
    return payload.markets ?? [];
  }

  /**
   * The quote asset's ticker, read from the token and cached for the client's life.
   *
   * The markets payload carries the quote's ADDRESS, not its symbol — so anything that wants to print
   * "0.0012 WETH" has to ask the token. An ERC-20's symbol is immutable, so one read answers forever.
   */
  private readonly symbolCache = new Map<string, string>();
  async quoteSymbol(quote: Address): Promise<string> {
    const key = quote.toLowerCase();
    const hit = this.symbolCache.get(key);
    if (hit !== undefined) return hit;
    const symbol = await this.publicClient.readContract({
      address: quote, abi: erc20Abi, functionName: "symbol",
    }) as string;
    this.symbolCache.set(key, symbol);
    return symbol;
  }

  /** One market by token address, or null when the indexer has not seen it yet. */
  async market(token: Address): Promise<Market | null> {
    const all = await this.markets();
    return all.find((entry) => entry.token.toLowerCase() === token.toLowerCase()) ?? null;
  }

  /** The quote assets a launch may be paired against, read from the factory itself. */
  async quotes(): Promise<QuoteAsset[]> {
    const response = await fetch(`${this.apiUrl}/api/prices/quotes?chainId=${this.deployment.chainId}`);
    if (!response.ok) throw new Error(`PHERA API returned ${response.status}`);
    const payload = await response.json() as { prices?: Array<{ address: string; symbol: string }> };
    const entries = payload.prices ?? [];
    return Promise.all(entries.map(async (entry) => {
      const config = await this.publicClient.readContract({
        address: this.deployment.launchFactory, abi: launchFactoryAbi,
        functionName: "quoteConfig", args: [entry.address as Address],
      }) as readonly [boolean, boolean, Address, bigint, bigint, bigint];
      const decimals = await this.publicClient.readContract({
        address: entry.address as Address, abi: erc20Abi, functionName: "decimals",
      }) as number;
      return {
        address: entry.address as Address, symbol: entry.symbol, decimals, kind: "",
        minGraduationTarget: config[3], maxGraduationTarget: config[4], initialVirtualQuoteReserve: config[5],
      };
    }));
  }

  /** The curve address for a launch token. Throws when the token is not a PHERA launch. */
  async curveFor(token: Address): Promise<Address> {
    const curve = await this.publicClient.readContract({
      address: this.deployment.launchFactory, abi: launchFactoryAbi,
      functionName: "launchForToken", args: [token],
    }) as Address;
    if (!curve || /^0x0+$/.test(curve)) throw new Error(`${token} is not a PHERA launch on chain ${this.deployment.chainId}`);
    return curve;
  }

  /** `CurveActive`, `Graduating` or `AmmActive`. Curve trades only work in the first. */
  async stateOf(token: Address): Promise<LaunchState> {
    const curve = await this.curveFor(token);
    return Number(await this.publicClient.readContract({
      address: curve, abi: bondingCurveAbi, functionName: "state",
    })) as LaunchState;
  }

  /**
   * What a trade returns, and what fee it actually pays.
   *
   * A BUY reads `currentBuyFeePpm`, not the base: during a protected launch's first six seconds the curve
   * charges a decaying surcharge, and quoting the base there advertises a fee the chain will not honour.
   * Sells always pay the base.
   */
  async quote(params: { token: Address; side: "buy" | "sell"; amountIn: bigint; slippageBps?: number }): Promise<Quote> {
    const curve = await this.curveFor(params.token);
    const [amountOut, feePpm] = await Promise.all([
      this.publicClient.readContract({
        address: curve, abi: bondingCurveAbi,
        functionName: params.side === "buy" ? "quoteBuy" : "quoteSell", args: [params.amountIn],
      }) as Promise<bigint>,
      (this.publicClient.readContract({
        address: curve, abi: bondingCurveAbi,
        functionName: params.side === "buy" ? "currentBuyFeePpm" : "totalFeePpm",
      }) as Promise<bigint>).catch(() => this.publicClient.readContract({
        address: curve, abi: bondingCurveAbi, functionName: "totalFeePpm",
      }) as Promise<bigint>),
    ]);
    const bps = BigInt(params.slippageBps ?? this.slippageBps);
    return {
      amountIn: params.amountIn,
      amountOut,
      feePpm: Number(feePpm),
      minimumOut: amountOut * (10_000n - bps) / 10_000n,
    };
  }

  // ── Writes ────────────────────────────────────────────────────────────────────────────────────────────

  /** Buy with the market's quote asset. Approves only what the trade needs. */
  async buy(params: TradeParams): Promise<Hash> {
    const { account, curve } = await this.prepare(params.token);
    const quoteToken = await this.publicClient.readContract({
      address: curve, abi: bondingCurveAbi, functionName: "quoteToken",
    }) as Address;
    const quote = await this.quote({ token: params.token, side: "buy", amountIn: params.amountIn, slippageBps: params.slippageBps });
    await this.approveIfNeeded(quoteToken, curve, params.amountIn, account);
    return this.send(curve, encodeFunctionData({
      abi: bondingCurveAbi, functionName: "buyExactQuote",
      args: [params.amountIn, quote.minimumOut, params.recipient ?? account, this.deadline(params.deadline)],
    }));
  }

  /** Sell for the market's quote asset. */
  async sell(params: TradeParams): Promise<Hash> {
    const { account, curve } = await this.prepare(params.token);
    const quote = await this.quote({ token: params.token, side: "sell", amountIn: params.amountIn, slippageBps: params.slippageBps });
    await this.approveIfNeeded(params.token, curve, params.amountIn, account);
    return this.send(curve, encodeFunctionData({
      abi: bondingCurveAbi, functionName: "sellExactToken",
      args: [params.amountIn, quote.minimumOut, params.recipient ?? account, this.deadline(params.deadline)],
    }));
  }

  /**
   * Buy with native ETH in one signature.
   *
   * Only for markets quoted in wrapped native — there is no wrapping a stock or a meme. The zap attaches
   * value rather than pulling an allowance, so it never becomes a standing permission.
   */
  async buyWithETH(params: TradeParams): Promise<Hash> {
    const { account, curve } = await this.prepare(params.token);
    const quoteToken = await this.publicClient.readContract({
      address: curve, abi: bondingCurveAbi, functionName: "quoteToken",
    }) as Address;
    if (quoteToken.toLowerCase() !== this.deployment.wrappedNative.toLowerCase()) {
      throw new Error(`buyWithETH only works on markets quoted in wrapped native; this one is quoted in ${quoteToken}`);
    }
    const quote = await this.quote({ token: params.token, side: "buy", amountIn: params.amountIn, slippageBps: params.slippageBps });
    return this.send(this.deployment.nativeZap, encodeFunctionData({
      abi: nativeZapAbi, functionName: "buyCurveWithNative",
      args: [curve, quote.minimumOut, this.deadline(params.deadline)],
    }), params.amountIn, account);
  }

  /** Sell and receive native ETH. Needs an allowance on the launch token. */
  async sellToETH(params: TradeParams): Promise<Hash> {
    const { account, curve } = await this.prepare(params.token);
    const quote = await this.quote({ token: params.token, side: "sell", amountIn: params.amountIn, slippageBps: params.slippageBps });
    await this.approveIfNeeded(params.token, this.deployment.nativeExit, params.amountIn, account);
    return this.send(this.deployment.nativeExit, encodeFunctionData({
      abi: nativeExitAbi, functionName: "sellCurveForNative",
      args: [curve, params.amountIn, quote.minimumOut, this.deadline(params.deadline)],
    }));
  }

  // ── Internals ─────────────────────────────────────────────────────────────────────────────────────────

  private async prepare(token: Address): Promise<{ account: Address; curve: Address }> {
    const account = this.requireAccount();
    const curve = await this.curveFor(token);
    const state = Number(await this.publicClient.readContract({
      address: curve, abi: bondingCurveAbi, functionName: "state",
    }));
    if (state !== LaunchState.CurveActive) {
      throw new Error(
        state === LaunchState.AmmActive
          ? `${token} has graduated — use swap() against its pool instead of the curve`
          : `${token} is not tradeable on its curve right now (state ${state})`,
      );
    }
    return { account, curve };
  }

  private requireAccount(): Address {
    const account = this.walletClient?.account?.address;
    if (!account) throw new Error("This call writes to the chain and needs a walletClient with an account");
    return account;
  }

  /** Exact approval, never unbounded — and skipped entirely when the allowance already covers the trade. */
  private async approveIfNeeded(token: Address, spender: Address, amount: bigint, owner: Address): Promise<void> {
    const allowance = await this.publicClient.readContract({
      address: token, abi: erc20Abi, functionName: "allowance", args: [owner, spender],
    }) as bigint;
    if (allowance >= amount) return;
    const hash = await this.send(token, encodeFunctionData({
      abi: erc20Abi, functionName: "approve", args: [spender, amount],
    }));
    await this.publicClient.waitForTransactionReceipt({ hash });
  }

  private async send(to: Address, data: `0x${string}`, value = 0n, account?: Address): Promise<Hash> {
    const wallet = this.walletClient;
    if (!wallet?.account) throw new Error("This call writes to the chain and needs a walletClient with an account");
    return wallet.sendTransaction({
      account: wallet.account, chain: robinhoodChain,
      to, data, value, ...(account ? {} : {}),
    });
  }

  private deadline(explicit?: bigint): bigint {
    return explicit ?? BigInt(Math.floor(Date.now() / 1000) + DEFAULT_DEADLINE_SECONDS);
  }

  /** Name, symbol and metadata pointer straight from the token. */
  async tokenInfo(token: Address): Promise<{ name: string; symbol: string; totalSupply: bigint; metadataURI: string }> {
    const [name, symbol, totalSupply, metadataURI] = await Promise.all([
      this.publicClient.readContract({ address: token, abi: launchTokenAbi, functionName: "name" }) as Promise<string>,
      this.publicClient.readContract({ address: token, abi: launchTokenAbi, functionName: "symbol" }) as Promise<string>,
      this.publicClient.readContract({ address: token, abi: launchTokenAbi, functionName: "totalSupply" }) as Promise<bigint>,
      (this.publicClient.readContract({ address: token, abi: launchTokenAbi, functionName: "metadataURI" }) as Promise<string>).catch(() => ""),
    ]);
    return { name, symbol, totalSupply, metadataURI };
  }

  /**
   * Create a launch.
   *
   * The ONLY call in this SDK that contacts PHERA. `LaunchFactory` requires an EIP-712 attestation signed by
   * an immutable attestor address, checked on-chain, so a launchpad cannot mint without it — there is still
   * no registration and no key, but the request travels through PHERA's signer.
   *
   * YOUR POLICY IS YOURS. PHERA does not screen the image, host the metadata, cap the initial buy or limit
   * who may call. `metadataURI` points wherever you pinned it, and `imageHash` is whatever you hashed. If
   * your launchpad wants moderation or limits, enforce them before calling this.
   *
   * `creator` decides who receives the creator fee share for the life of the token — a wallet, or a splitter
   * contract that divides it between your platform and the user. See `examples/CreatorSplitter.sol`.
   */
  async createLaunch(params: CreateLaunchParams): Promise<CreateLaunchResult> {
    const account = this.requireAccount();
    const problem = feeConfigProblem(params.feeConfig);
    if (problem) throw new Error(problem);

    // The salt the factory hashes into the token's CREATE2 address. Random unless the caller pinned one.
    const userSalt = params.userSalt ?? (`0x${Array.from(
      crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0"),
    ).join("")}` as `0x${string}`);

    /*
     * The first buy's floor, from a FRESH curve rather than a guess: `tokenOut = supply * net / (V + net)`,
     * where V is the quote's own `initialVirtualQuoteReserve`. The factory re-derives this and refuses a
     * mismatch, so computing it here is not a convenience — a wrong value is a rejected launch.
     */
    let minOut = params.initialPurchaseMinOut;
    if (minOut === undefined) {
      if (params.initialPurchase === 0n) {
        minOut = 0n;
      } else {
        const config = await this.publicClient.readContract({
          address: this.deployment.launchFactory, abi: launchFactoryAbi,
          functionName: "quoteConfig", args: [params.quoteToken],
        }) as readonly [boolean, boolean, Address, bigint, bigint, bigint];
        const fee = params.initialPurchase * BigInt(params.feeConfig.totalFeePpm) / 1_000_000n;
        const net = params.initialPurchase - fee;
        minOut = net === 0n ? 0n : LAUNCH_TOKEN_SUPPLY_RAW * net / (config[5] + net);
      }
    }

    const attestation = await this.attest({ ...params, userSalt, initialPurchaseMinOut: minOut });

    const data = encodeFunctionData({
      abi: createLaunchAbi, functionName: "createLaunch",
      args: [
        {
          name: params.name, symbol: params.symbol,
          metadataHash: params.metadataHash, metadataURI: params.metadataURI,
          creator: params.creator, quoteToken: params.quoteToken,
          graduationTarget: params.graduationTarget,
          feeConfig: {
            totalFeePpm: params.feeConfig.totalFeePpm, lpSharePpm: params.feeConfig.lpSharePpm,
            creatorSharePpm: params.feeConfig.creatorSharePpm,
            treasurySharePpm: params.feeConfig.treasurySharePpm,
            insuranceSharePpm: params.feeConfig.insuranceSharePpm,
          },
          initialPurchase: params.initialPurchase, initialPurchaseMinOut: minOut,
          creatorBuybackBurn: params.creatorBuybackBurn,
          launchProtectionEnabled: params.launchProtection,
        },
        userSalt,
        {
          imageHash: attestation.imageHash, validUntil: BigInt(attestation.validUntil),
          nonce: attestation.nonce, signature: attestation.signature,
        },
      ],
    });

    // The initial buy is pulled as an ERC-20; the flat creation fee is attached as native value.
    if (params.initialPurchase > 0n) {
      await this.approveIfNeeded(params.quoteToken, this.deployment.launchFactory, params.initialPurchase, account);
    }
    const hash = await this.send(this.deployment.launchFactory, data, LAUNCH_FEE_WEI);
    const receipt = await this.publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error("The launch transaction reverted");

    const created = receipt.logs
      .map((log) => { try { return decodeEventLog({ abi: createLaunchAbi, data: log.data, topics: log.topics }); } catch { return null; } })
      .find((event) => event?.eventName === "LaunchCreated") as { args: { launch: Address; token: Address } } | undefined;
    if (!created) throw new Error("The launch succeeded but no LaunchCreated event was found");
    return { hash, token: created.args.token, launch: created.args.launch };
  }

  /** Ask PHERA's signer for the attestation the factory demands. No key, no registration. */
  private async attest(params: CreateLaunchParams & { userSalt: `0x${string}`; initialPurchaseMinOut: bigint }): Promise<{
    imageHash: `0x${string}`; validUntil: string; nonce: `0x${string}`; signature: `0x${string}`;
  }> {
    const response = await fetch(`${this.attestorUrl}/`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: params.name, symbol: params.symbol,
        metadataURI: params.metadataURI, metadataHash: params.metadataHash, imageHash: params.imageHash,
        creator: params.creator, quoteToken: params.quoteToken,
        graduationTarget: params.graduationTarget.toString(),
        feeConfig: params.feeConfig,
        initialPurchase: params.initialPurchase.toString(),
        initialPurchaseMinOut: params.initialPurchaseMinOut.toString(),
        creatorBuybackBurn: params.creatorBuybackBurn,
        launchProtectionEnabled: params.launchProtection,
        userSalt: params.userSalt,
      }),
    });
    const payload = await response.json() as { attestation?: { imageHash: `0x${string}`; validUntil: string; nonce: `0x${string}`; signature: `0x${string}` }; error?: string };
    if (!response.ok || !payload.attestation) {
      throw new Error(payload.error ?? `The attestor returned ${response.status}; nothing was signed and nothing was sent`);
    }
    return payload.attestation;
  }
}
