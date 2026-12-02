# QuoteGuard MCP · AI Agents

**Project title**

QuoteGuard MCP — Grounded Solana Agent Trade-Quote Guard & Citation-Backed Due-Diligence Agent

**Submission copy**

QuoteGuard gives Solana agents a pre-signing check and a verifiable research memo. It values both sides of a proposed swap using exact integer arithmetic and CoinGecko market and onchain observations. At the signing boundary the adapter rechecks the quote, policy, declared pool and earliest source expiry against the returned raw observations. A policy breach produces a block with the input, calculation and evidence. The companion memo binds each observed figure to its endpoint, retrieval time, raw JSON Pointer and original response hash. Changing one digit produces a claim-level error. Judges can use the signed offline desk, start the live MCP server, or plug a single assertion into a TypeScript agent’s swap path.

**Track fit**

The price-check tool implements the suggested trade-quote guard. The diligence tool gathers price history, observed pool reserve, holder concentration, token authority flags and priced category peers. Solana mint identities, token decimal scales and direct pool relationships drive the result. [Official AI Agents listing](https://superteam.fun/earn/listing/long-tail-ai-agents-with-coingecko-data/)

| Form field | Published submission value |
| --- | --- |
| Track | Long Tail · AI Agents |
| App/demo | Publish the standalone [offline desk](../dist/offline.html) or provide a downloadable version |
| Public GitHub repository | Supply the public URL after publication of the included MIT source |
| Public video | Upload the [84-second H.264 demo](demo_quoteguard_1080p.mp4) and supply a publicly viewable URL |
| Technical details | [Setup, Solana and CoinGecko usage, screenshots](../README.md) |
| Deadline | 15 December 2026 at 23:59 UTC. The listing metadata gives 23:59:59 UTC. |

**Judge walkthrough**

1. Open the desk, select Wide spread and inspect the exact deviation operands. Then switch to Tight spread.
2. Select Thin pool to see reserve and price-freshness reasons together. Narrow reserve buffer exercises the warning path.
3. Open the BONK diligence memo. Inspect the top-ten share, then change a reserve digit and read the verifier’s expected and actual values.
4. Compare the JSON-RPC trace with the tested stdio contract. Reproduce the build and tests from the archive.

**Verification material**

The frozen release records seven mints and thirty-seven public responses. A keyless live stdio quote and an independent live BONK memo have dated receipts. The memo receipt records which fields were available. The submitted examples use explicit simulated quote inputs; the project did not execute a swap. [Snapshot](../data/snapshot.seal.json) · [Live quote](receipts/live-stdio.json) · [Live memo](receipts/live-memo.json) · [Archive acceptance](receipts/unpacked.json)

**Attribution**

Data provided by CoinGecko. On-chain data provided by GeckoTerminal. [CoinGecko](https://www.coingecko.com/) · [GeckoTerminal](https://www.geckoterminal.com/)

**Handoff status**

Public repository: https://github.com/z121245017-ai/quoteguard-mcp · Live interactive signed replay: https://z121245017-ai.github.io/quoteguard-mcp/ · 84s 1080p demo video: https://github.com/z121245017-ai/quoteguard-mcp/releases/download/v1.0.0/demo_quoteguard_1080p.mp4
