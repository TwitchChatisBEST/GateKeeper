// Kraken <-> CoinGecko asset mapping.
// Kraken uses XBT for Bitcoin and Z-prefixed fiat symbols; CoinGecko uses lowercase slugs.
// Confidence: 'high' = manually verified, 'medium' = auto-resolved but plausible, 'low' = uncertain.
// If a mapping is missing, the resolver falls back to a symbol->id guess with 'low' confidence
// and the UI must display a warning.

export const KRAKEN_TO_COINGECKO = {
  // Majors (verified against CoinGecko coin IDs).
  BTC:  { id: 'bitcoin',            name: 'Bitcoin',       confidence: 'high' },
  XBT:  { id: 'bitcoin',            name: 'Bitcoin',       confidence: 'high' },
  ETH:  { id: 'ethereum',           name: 'Ethereum',      confidence: 'high' },
  XRP:  { id: 'ripple',             name: 'XRP',           confidence: 'high' },
  SOL:  { id: 'solana',             name: 'Solana',        confidence: 'high' },
  ADA:  { id: 'cardano',            name: 'Cardano',       confidence: 'high' },
  DOGE: { id: 'dogecoin',           name: 'Dogecoin',      confidence: 'high' },
  AVAX: { id: 'avalanche-2',        name: 'Avalanche',     confidence: 'high' },
  DOT:  { id: 'polkadot',           name: 'Polkadot',      confidence: 'high' },
  LINK: { id: 'chainlink',          name: 'Chainlink',     confidence: 'high' },
  LTC:  { id: 'litecoin',           name: 'Litecoin',      confidence: 'high' },
  BCH:  { id: 'bitcoin-cash',       name: 'Bitcoin Cash',  confidence: 'high' },
  XLM:  { id: 'stellar',            name: 'Stellar',       confidence: 'high' },
  ATOM: { id: 'cosmos',             name: 'Cosmos',        confidence: 'high' },
  TRX:  { id: 'tron',               name: 'TRON',          confidence: 'high' },
  MATIC:{ id: 'matic-network',      name: 'Polygon',       confidence: 'high' },
  POL:  { id: 'polygon-ecosystem-token', name: 'Polygon',  confidence: 'high' },
  UNI:  { id: 'uniswap',            name: 'Uniswap',       confidence: 'high' },
  AAVE: { id: 'aave',               name: 'Aave',          confidence: 'high' },
  ALGO: { id: 'algorand',           name: 'Algorand',      confidence: 'high' },
  NEAR: { id: 'near',               name: 'NEAR Protocol', confidence: 'high' },
  FIL:  { id: 'filecoin',           name: 'Filecoin',      confidence: 'high' },
  XTZ:  { id: 'tezos',              name: 'Tezos',         confidence: 'high' },
  ICP:  { id: 'internet-computer',  name: 'Internet Computer', confidence: 'high' },
  APT:  { id: 'aptos',              name: 'Aptos',         confidence: 'high' },
  SUI:  { id: 'sui',                name: 'Sui',           confidence: 'high' },
  ARB:  { id: 'arbitrum',           name: 'Arbitrum',      confidence: 'high' },
  OP:   { id: 'optimism',           name: 'Optimism',      confidence: 'high' },
  INJ:  { id: 'injective-protocol', name: 'Injective',     confidence: 'high' },
  SEI:  { id: 'sei-network',        name: 'Sei',           confidence: 'high' },
  TIA:  { id: 'celestia',           name: 'Celestia',      confidence: 'high' },
  RENDER:{ id: 'render-token',      name: 'Render',        confidence: 'high' },
  RNDR: { id: 'render-token',       name: 'Render',        confidence: 'high' },
  FET:  { id: 'fetch-ai',           name: 'Fetch.ai',      confidence: 'high' },
  IMX:  { id: 'immutable-x',        name: 'Immutable',     confidence: 'high' },
  HBAR: { id: 'hedera-hashgraph',   name: 'Hedera',        confidence: 'high' },
  VET:  { id: 'vechain',            name: 'VeChain',       confidence: 'high' },
  SAND: { id: 'the-sandbox',        name: 'The Sandbox',   confidence: 'high' },
  MANA: { id: 'decentraland',       name: 'Decentraland',  confidence: 'high' },
  APE:  { id: 'apecoin',            name: 'ApeCoin',       confidence: 'high' },
  GRT:  { id: 'the-graph',          name: 'The Graph',     confidence: 'high' },
  LDO:  { id: 'lido-dao',           name: 'Lido DAO',      confidence: 'high' },
  MKR:  { id: 'maker',              name: 'Maker',         confidence: 'high' },
  SNX:  { id: 'havven',             name: 'Synthetix',     confidence: 'high' },
  CRV:  { id: 'curve-dao-token',    name: 'Curve DAO',     confidence: 'high' },
  COMP: { id: 'compound-governance-token', name: 'Compound', confidence: 'high' },
  YFI:  { id: 'yearn-finance',      name: 'yearn.finance', confidence: 'high' },
  SUSHI:{ id: 'sushi',              name: 'SushiSwap',     confidence: 'high' },
  '1INCH':{ id: '1inch',            name: '1inch',         confidence: 'high' },
  ENS:  { id: 'ethereum-name-service', name: 'Ethereum Name Service', confidence: 'high' },
  ETC:  { id: 'ethereum-classic',   name: 'Ethereum Classic', confidence: 'high' },
  EOS:  { id: 'eos',                name: 'EOS',           confidence: 'high' },
  ZEC:  { id: 'zcash',              name: 'Zcash',         confidence: 'high' },
  DASH: { id: 'dash',               name: 'Dash',          confidence: 'high' },
  KSM:  { id: 'kusama',             name: 'Kusama',        confidence: 'high' },
  FLOW: { id: 'flow',               name: 'Flow',          confidence: 'high' },
  RUNE: { id: 'thorchain',          name: 'THORChain',     confidence: 'high' },
  KAS:  { id: 'kaspa',              name: 'Kaspa',         confidence: 'high' },
  PEPE: { id: 'pepe',               name: 'Pepe',          confidence: 'high' },
  SHIB: { id: 'shiba-inu',          name: 'Shiba Inu',     confidence: 'high' },
  WIF:  { id: 'dogwifcoin',         name: 'dogwifhat',     confidence: 'high' },
  BONK: { id: 'bonk',               name: 'Bonk',          confidence: 'high' },
  FLOKI:{ id: 'floki',              name: 'FLOKI',         confidence: 'high' },
  BNB:  { id: 'binancecoin',        name: 'BNB',           confidence: 'high' },
  TON:  { id: 'the-open-network',   name: 'Toncoin',       confidence: 'high' },
  ONDO: { id: 'ondo-finance',       name: 'Ondo',          confidence: 'high' },
  JUP:  { id: 'jupiter-exchange-solana', name: 'Jupiter',  confidence: 'high' },
  PYTH: { id: 'pyth-network',       name: 'Pyth Network',  confidence: 'high' },
  JTO:  { id: 'jito-governance-token', name: 'Jito',       confidence: 'high' },
  STRK: { id: 'starknet',           name: 'Starknet',      confidence: 'high' },
  BLUR: { id: 'blur',               name: 'Blur',          confidence: 'high' },
  MINA: { id: 'mina-protocol',      name: 'Mina',          confidence: 'high' },
  ROSE: { id: 'oasis-network',      name: 'Oasis Network', confidence: 'high' },
  KAVA: { id: 'kava',               name: 'Kava',          confidence: 'high' },
  ZRX:  { id: '0x',                 name: '0x',            confidence: 'high' },
  BAT:  { id: 'basic-attention-token', name: 'Basic Attention Token', confidence: 'high' },
  QNT:  { id: 'quant-network',      name: 'Quant',         confidence: 'high' },
  XMR:  { id: 'monero',             name: 'Monero',        confidence: 'high' },
  CRO:  { id: 'crypto-com-chain',   name: 'Cronos',        confidence: 'high' },
  // Kraken listed but ambiguous - keep low confidence so the UI warns.
  ESPORTS: { id: null, name: 'Esports Token', confidence: 'low', note: 'No clean CoinGecko mapping - verify manually.' }
};

// Preferred CoinGecko vs_currency order when the Kraken quote is a fiat or stable.
export const QUOTE_PREFERENCE = ['usd', 'cad', 'eur', 'gbp'];

// Fiat and crypto quotes that CoinGecko supports directly as vs_currency.
// NOTE (V10.4/F-004): stablecoins usdt/usdc/dai/pyusd/tusd/busd are intentionally
// NOT listed here. CoinGecko does accept them, but their long-range history is
// thin/uneven and they should be presented as a USD proxy with an explicit note.
export const COINGECKO_QUOTES = new Set([
  'usd','cad','eur','gbp','jpy','aud','chf','cny','hkd','sgd','krw','inr','brl','mxn','nzd','zar','try',
  'btc','eth','xrp','ltc','bch','bnb','xlm','link','dot','yfi',
  'bits','sats'
]);

// Stablecoin quotes we route through USD instead of trusting a stable-denominated feed.
export const STABLECOIN_PROXY_QUOTES = new Set(['usdt', 'usdc', 'dai', 'pyusd', 'tusd', 'busd']);

/**
 * Resolve a Kraken base symbol (e.g. XBT, XRP, ETH) to a CoinGecko coin id.
 */
export function resolveCoingeckoId(krakenSymbol = '') {
  const upper = String(krakenSymbol).toUpperCase().trim();
  if (!upper) return { id: null, name: null, confidence: 'low', note: 'Empty symbol.' };
  const mapping = KRAKEN_TO_COINGECKO[upper];
  if (mapping) return { ...mapping, symbol: upper };
  // Fallback: try lowercase symbol as CoinGecko id (works for e.g. "sol" -> not "solana" so this is low confidence).
  return { id: null, name: upper, confidence: 'low', symbol: upper, note: 'No verified CoinGecko mapping for this Kraken asset. Long-range historical data may be unavailable.' };
}

/**
 * Choose the best CoinGecko vs_currency for a Kraken quote.
 * Returns { vsCurrency, normalizePct } where normalizePct=true means the caller
 * should present the analysis using percentage-normalized returns (not raw price).
 */
export function resolveQuoteCurrency(krakenQuote = '') {
  const upper = String(krakenQuote).toUpperCase().trim();
  if (!upper) return { vsCurrency: 'usd', normalizePct: false, note: 'No quote provided; defaulting to USD.' };
  const lower = upper.toLowerCase();
  // Stablecoin quotes -> USD proxy (F-004). Checked BEFORE COINGECKO_QUOTES because
  // stables can appear supported but their long-range history is unreliable.
  if (STABLECOIN_PROXY_QUOTES.has(lower)) {
    return { vsCurrency: 'usd', normalizePct: false, note: `Using USD as proxy for ${upper} stablecoin quote (long-range stable data is not reliable).` };
  }
  if (COINGECKO_QUOTES.has(lower)) return { vsCurrency: lower, normalizePct: false };
  return { vsCurrency: 'usd', normalizePct: true, note: `Quote ${upper} not supported by long-range provider; showing percentage-normalized returns.` };
}
