import {createQuoteGuardMiddleware, fromJupiterExactIn, type JupiterExactIn} from 'quoteguard-mcp';

const guard = createQuoteGuardMiddleware({policy:{maxDeviationBps:150}});
// Capture receivedAt at intake. Before signing, the host must decode the actual
// instructions and verify the same route, amounts and an on-chain minimum at least
// as high as the guard floor. V1 /swap does not consume otherAmountThreshold.
export async function beforeAgentKitSwap(quote:JupiterExactIn, receivedAt:string) {
  await guard.assertAllowed(fromJupiterExactIn(quote, receivedAt));
}
