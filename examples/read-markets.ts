/**
 * Read every PHERA market. No wallet, no key, no signup.
 *
 *   npx tsx examples/read-markets.ts
 */
import { Phera, LAUNCH_TOKEN_SUPPLY } from "../src/index.ts";

const phera = new Phera();
const markets = await phera.markets();

console.log(`${markets.length} market(s) on Robinhood Chain\n`);

for (const market of markets) {
  const progress = market.progressPct.toFixed(1).padStart(5);
  console.log(
    `${market.symbol.padEnd(12)} ${market.name.slice(0, 24).padEnd(26)}` +
    `${progress}% to graduation   ${market.price} ${await phera.quoteSymbol(market.quote)}/token`,
  );
}

if (markets[0]) {
  // A quote is the curve's own arithmetic — this is the number the chain will honour.
  const quote = await phera.quote({ token: markets[0].token, side: "buy", amountIn: 10n ** 15n });
  console.log(
    `\nBuying with 0.001 ${await phera.quoteSymbol(markets[0].quote)} returns ${quote.amountOut} base units ` +
    `(${(Number(quote.amountOut) / 1e18).toFixed(6)} of ${LAUNCH_TOKEN_SUPPLY} total), ` +
    `fee ${(quote.feePpm / 10_000).toFixed(2)}%`,
  );
}
