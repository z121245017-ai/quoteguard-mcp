export interface SwapQuote {
  inputMint: string;
  outputMint: string;
  inAmount: string;
  outAmount: string;
  expectedOutAmount?: string;
  quotedAt: string;
  inputDecimals?: number;
  outputDecimals?: number;
  poolAddress?: string;
}
export interface Policy {
  maxDeviationBps?: number;
  minLiquidityUsd?: string;
  maxAgeSeconds?: number;
}
export interface Citation {
  citation_id: string;
  endpoint: string;
  fetched_at_utc: string;
  raw_json_path: string;
  response_sha256: string;
  source_kind: string;
  record_key: string;
}
export interface GuardResult {
  decision: 'ALLOW' | 'WARN' | 'BLOCK';
  mode: 'snapshot' | 'live';
  as_of_utc: string;
  valid_until_utc: string | null;
  reasons: string[];
  deviation_bps: string | null;
  exact: {numerator: string; denominator: string} | null;
  derivations: {metric: string; expression: string; exact: NonNullable<GuardResult['exact']>; operands: string[]; displayed_bps?: string}[];
  evidence_ids: string[];
  source_index: Record<string, Citation>;
  local_evidence: Record<string, string>;
  raw_responses?: Record<string, string>;
  reference_assets?: {mint: string; coin_id: string | null; pool: string | null}[];
}
export interface Config {
  mode?: 'snapshot' | 'live';
  policy?: Policy;
  callTool?: (tool: 'solana_guard_swap_quote', args: {quote: SwapQuote; policy?: Policy}) => Promise<GuardResult>;
}
export class QuoteGuardStop extends Error {
  constructor(result: GuardResult, code?: string);
  readonly code: string;
  readonly result: Pick<GuardResult, 'decision' | 'reasons'> & Partial<GuardResult>;
}
export function createQuoteGuardMiddleware(config?: Config): {
  evaluate(quote: SwapQuote): Promise<GuardResult>;
  assertAllowed(quote: SwapQuote): Promise<GuardResult>;
};
export interface JupiterExactIn {
  swapMode: 'ExactIn';
  inputMint: string;
  outputMint: string;
  inAmount: string;
  outAmount: string;
  otherAmountThreshold: string;
  slippageBps: number;
  routePlan: {
    percent?: number | null;
    bps?: number | null;
    swapInfo: {ammKey: string; inputMint: string; outputMint: string; inAmount: string; outAmount: string};
  }[];
}
export function fromJupiterExactIn(quote: JupiterExactIn, receivedAt: string): SwapQuote;
