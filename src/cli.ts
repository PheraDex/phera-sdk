#!/usr/bin/env node
/**
 * The PHERA command line.
 *
 * Read-only by design: it lists markets, quotes trades and describes tokens, and it never asks for a key, a
 * wallet or a signature. Someone evaluating the SDK should be able to see it work against the live chain in
 * one command, before writing any code and without trusting the tool with anything.
 *
 * Anything that spends money stays in the library, where the caller supplies their own wallet client.
 */
import { formatUnits, parseUnits, type Address } from "viem";
import { Phera } from "./client.ts";
import { CURVE_PRICE_MULTIPLE, CURVE_SUPPLY_SOLD_PCT, LAUNCH_TOKEN_SUPPLY, MAX_TOTAL_FEE_PPM, MIN_TOTAL_FEE_PPM, TREASURY_FEE_PPM } from "./constants.ts";

const VERSION = "1.1.0";

const HELP = `
  PHERA — the native CLMM DEX and launchpad on Robinhood Chain

  Usage
    npx @phera/sdk <command> [options]

  Commands
    markets                     Every launch the indexer knows
    info <token>                One token: identity, curve, state, fees
    quote <token> <amount>      What a buy returns, priced by the curve itself
    quotes                      The quote assets a launch can be paired against
    protocol                    The constants every PHERA launch is built on

  Options
    --sell                      Quote a sell instead of a buy
    --json                      Machine-readable output
    --rpc <url>                 Use a different RPC endpoint
    -h, --help                  This text
    -v, --version               The installed version

  Examples
    npx @phera/sdk markets
    npx @phera/sdk quote 0x7350083ce23ff79f272afff7e5ba9aea2ac2beef 0.001
    npx @phera/sdk quote HOOD 5 --sell
    npx @phera/sdk info HOOD

  A token can be named by its address or by its symbol when the symbol is
  unambiguous. Reading needs no wallet and no key.

  Docs   https://github.com/PheraDex/phera-sdk
`;

interface Options {
  sell: boolean;
  json: boolean;
  rpc?: string;
}

function parse(argv: string[]): { command: string; args: string[]; options: Options } {
  const args: string[] = [];
  const options: Options = { sell: false, json: false };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index]!;
    if (value === "--sell") options.sell = true;
    else if (value === "--json") options.json = true;
    else if (value === "--rpc") { options.rpc = argv[index + 1]; index += 1; }
    else args.push(value);
  }
  return { command: args[0] ?? "", args: args.slice(1), options };
}

/** Accepts an address or a symbol, so `quote HOOD 1` works as well as the full address. */
async function resolveToken(phera: Phera, input: string): Promise<{ token: Address; symbol: string }> {
  if (/^0x[0-9a-fA-F]{40}$/.test(input)) {
    const market = await phera.market(input as Address);
    return { token: input as Address, symbol: market?.symbol ?? "" };
  }
  const markets = await phera.markets();
  const matches = markets.filter((market) => market.symbol.toLowerCase() === input.toLowerCase());
  if (matches.length === 0) throw new Error(`No launch named "${input}". Run "markets" to see what exists.`);
  if (matches.length > 1) {
    throw new Error(
      `"${input}" matches ${matches.length} launches. Name one by address:\n`
      + matches.map((market) => `    ${market.token}`).join("\n"),
    );
  }
  return { token: matches[0]!.token, symbol: matches[0]!.symbol };
}

function compact(value: number): string {
  if (value === 0) return "0";
  if (Math.abs(value) >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (Math.abs(value) >= 1_000) return `${(value / 1_000).toFixed(2)}K`;
  if (Math.abs(value) < 0.000001) return value.toExponential(4);
  return value.toFixed(6).replace(/\.?0+$/, "");
}

async function markets(phera: Phera, options: Options): Promise<void> {
  const rows = await phera.markets();
  if (options.json) { console.log(JSON.stringify(rows, null, 2)); return; }
  if (rows.length === 0) { console.log("\n  No launches yet.\n"); return; }

  console.log(`\n  ${rows.length} launch${rows.length === 1 ? "" : "es"} on Robinhood Chain\n`);
  console.log(`  ${"SYMBOL".padEnd(12)}${"PRICE".padEnd(22)}${"PAIR".padEnd(10)}${"PROGRESS".padEnd(11)}ADDRESS`);
  console.log(`  ${"-".repeat(76)}`);
  for (const market of rows) {
    const quoteSymbol = await phera.quoteSymbol(market.quote);
    const progress = `${market.progressPct.toFixed(1)}%`.padStart(7);
    console.log(
      `  ${market.symbol.slice(0, 11).padEnd(12)}`
      + `${compact(market.price).padEnd(22)}`
      + `${quoteSymbol.slice(0, 9).padEnd(10)}`
      + `${progress}    `
      + `${market.token}`,
    );
  }
  console.log("");
}

async function info(phera: Phera, args: string[], options: Options): Promise<void> {
  const input = args[0];
  if (!input) throw new Error("Which token? Try: info HOOD");
  const { token } = await resolveToken(phera, input);
  const [market, chain, state] = await Promise.all([
    phera.market(token), phera.tokenInfo(token), phera.stateOf(token),
  ]);
  const stateName = ["Draft", "CurveActive", "Graduating", "AmmActive"][state] ?? String(state);

  if (options.json) {
    console.log(JSON.stringify({ token, market, chain: { ...chain, totalSupply: chain.totalSupply.toString() }, state: stateName }, null, 2));
    return;
  }

  console.log(`\n  ${chain.name}  (${chain.symbol})\n`);
  const line = (label: string, value: string) => console.log(`  ${label.padEnd(20)}${value}`);
  line("Token", token);
  line("Curve", market?.launch ?? await phera.curveFor(token));
  line("State", stateName);
  line("Supply", `${formatUnits(chain.totalSupply, 18)} (fixed at creation)`);
  if (market) {
    const quoteSymbol = await phera.quoteSymbol(market.quote);
    line("Pair", quoteSymbol);
    line("Price", `${compact(market.price)} ${quoteSymbol}`);
    line("Market cap", `${compact(market.marketCapQuote)} ${quoteSymbol}`);
    line("Raised", `${compact(market.raisedQuote)} / ${compact(market.graduationTargetQuote)} ${quoteSymbol}`);
    line("Progress", `${market.progressPct.toFixed(2)}% to graduation`);
    line("Trades", `${market.tradeCount} (${market.buyCount} buys)`);
    if (market.curveFeePpm !== null) {
      line("Trading fee", `${(market.curveFeePpm / 10_000).toFixed(2)}%`);
      if (market.launchCreatorFeePpm !== null && market.launchLpFeePpm !== null) {
        line("  creator", `${(market.launchCreatorFeePpm / 10_000).toFixed(2)}%`);
        line("  liquidity", `${(market.launchLpFeePpm / 10_000).toFixed(2)}%`);
        line("  treasury", `${(market.launchTreasuryFeePpm ?? TREASURY_FEE_PPM) / 10_000}%`);
      }
    }
    if (market.buybackBurner) line("BuyBack + Burn", market.buybackBurner);
  }
  if (chain.metadataURI) line("Metadata", chain.metadataURI);
  console.log("");
}

async function quote(phera: Phera, args: string[], options: Options): Promise<void> {
  const [input, amount] = args;
  if (!input || !amount) throw new Error("Try: quote HOOD 0.001   (add --sell to quote a sell)");
  const { token, symbol } = await resolveToken(phera, input);
  const market = await phera.market(token);
  if (!market) throw new Error(`${token} is not indexed yet`);
  const quoteSymbol = await phera.quoteSymbol(market.quote);

  const side = options.sell ? "sell" : "buy";
  const decimals = side === "buy" ? market.quoteDecimals : 18;
  let amountIn: bigint;
  try { amountIn = parseUnits(amount, decimals); } catch { throw new Error(`"${amount}" is not a number`); }
  if (amountIn <= 0n) throw new Error("The amount must be greater than zero");

  const result = await phera.quote({ token, side, amountIn });
  const outDecimals = side === "buy" ? 18 : market.quoteDecimals;
  const inSymbol = side === "buy" ? quoteSymbol : (symbol || market.symbol);
  const outSymbol = side === "buy" ? (symbol || market.symbol) : quoteSymbol;

  if (options.json) {
    console.log(JSON.stringify({
      side, amountIn: result.amountIn.toString(), amountOut: result.amountOut.toString(),
      minimumOut: result.minimumOut.toString(), feePpm: result.feePpm,
    }, null, 2));
    return;
  }

  console.log(`\n  ${side === "buy" ? "Buying" : "Selling"} with ${amount} ${inSymbol}\n`);
  console.log(`  You receive        ${formatUnits(result.amountOut, outDecimals)} ${outSymbol}`);
  console.log(`  Minimum received   ${formatUnits(result.minimumOut, outDecimals)} ${outSymbol}   (0.50% slippage)`);
  console.log(`  Fee                ${(result.feePpm / 10_000).toFixed(2)}%`);
  console.log(`  Route              PHERA curve\n`);
  if (result.feePpm > 20_000) {
    console.log(`  This launch is inside its anti-sniper window, so the fee is above the base and decaying.\n`);
  }
}

async function quotes(phera: Phera, options: Options): Promise<void> {
  const assets = await phera.quotes();
  if (options.json) {
    console.log(JSON.stringify(assets.map((asset) => ({
      ...asset,
      minGraduationTarget: asset.minGraduationTarget.toString(),
      maxGraduationTarget: asset.maxGraduationTarget.toString(),
      initialVirtualQuoteReserve: asset.initialVirtualQuoteReserve.toString(),
    })), null, 2));
    return;
  }
  console.log(`\n  ${assets.length} quote assets a launch can be paired against\n`);
  console.log(`  ${"SYMBOL".padEnd(14)}${"GRADUATION TARGET".padEnd(24)}ADDRESS`);
  console.log(`  ${"-".repeat(76)}`);
  for (const asset of assets) {
    const target = formatUnits(asset.minGraduationTarget, asset.decimals);
    console.log(`  ${asset.symbol.slice(0, 13).padEnd(14)}${`${Number(target).toLocaleString("en-US", { maximumFractionDigits: 4 })} ${asset.symbol}`.slice(0, 23).padEnd(24)}${asset.address}`);
  }
  console.log(`\n  Choosing the pair chooses the threshold: each asset carries one target the`);
  console.log(`  factory enforces exactly. All of them are worth the same at registration time.\n`);
}

function protocol(options: Options): void {
  const facts = {
    supply: LAUNCH_TOKEN_SUPPLY,
    supplySoldOnCurve: `${CURVE_SUPPLY_SOLD_PCT}%`,
    priceMultipleToGraduation: `${CURVE_PRICE_MULTIPLE}x`,
    tradingFeeRange: `${MIN_TOTAL_FEE_PPM / 10_000}% – ${MAX_TOTAL_FEE_PPM / 10_000}%`,
    treasuryShare: `${TREASURY_FEE_PPM / 10_000}% (fixed, cannot be changed by anyone)`,
  };
  if (options.json) { console.log(JSON.stringify(facts, null, 2)); return; }
  console.log(`
  Every PHERA launch is built on the same constants

  Fixed supply         ${facts.supply} tokens, minted once, no owner and no mint function
  Sold on the curve    ${facts.supplySoldOnCurve} of the supply before graduation
  Price climb          ${facts.priceMultipleToGraduation} from launch to graduation, whatever the pair
  Trading fee          ${facts.tradingFeeRange}, chosen at creation and immutable after
  Treasury share       ${facts.treasuryShare}

  The rest of the fee splits freely between the creator and liquidity providers.
  Either side may be zero, so the other takes the whole remainder.
`);
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv.includes("-h") || argv.includes("--help")) { console.log(HELP); return; }
  if (argv.includes("-v") || argv.includes("--version")) { console.log(VERSION); return; }

  const { command, args, options } = parse(argv);
  const phera = new Phera(options.rpc ? { rpcUrl: options.rpc } : {});

  switch (command) {
    case "markets": await markets(phera, options); break;
    case "info": await info(phera, args, options); break;
    case "quote": await quote(phera, args, options); break;
    case "quotes": await quotes(phera, options); break;
    case "protocol": protocol(options); break;
    default:
      console.error(`\n  Unknown command "${command}". Run with --help to see what exists.\n`);
      process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error(`\n  ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
