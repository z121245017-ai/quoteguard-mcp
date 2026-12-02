# QuoteGuard review record

Reviewed on 2 December 2026. The starting export was local commit `57a1ab1`. The reviewer used the CodexQA symbol index to identify the shared guard, market acquisition, verifier and browser entry points. The signing adapter and release scripts were also tested directly.

| Boundary | Reproduced in the starting version | Acceptance case in this revision |
| --- | --- | --- |
| Signing time | A recent ALLOW receipt admitted an expired caller quote | A complete live receipt passes at the earliest evidence expiry. One millisecond later the SDK stops. A different amount, time, policy, pool, modified body or mid-call mutation also stops. |
| Jupiter route | A single hop carrying half the allocation passed the adapter | Require a fully allocated direct V1 ExactIn hop with matching mints and amounts. Check advertised slippage and the conservative integer floor. Host instruction validation precedes signing. |
| Route liquidity | The first matching list entry could hide a newer reserve. A pool outside the first page had no point lookup. | Fetch the exact pool. Exercise a missing field, wrong pair or address, a thin pool, latest reserve, contradictory ties, a single-endpoint timeout and a rate limit. |
| Research coverage | The BONK honeypot field read “unknown” but the memo reported complete coverage. Quote-side USDC lacked a daily change. | Recover USDC’s mint-specific field. Preserve provider uncertainty. Verify the ledger and short brief, including a changed decimal and an object masquerading as a claim array. |
| Judge interface | The single reserve-buffer preset was WARN while its row in the batch was ALLOW | The batch carries the preset’s policy. All four offline Chromium sizes check the ordered five verdicts, pool reasons and JSON/CSV downloads. |
| Upstream limits | A large body was read before size enforcement. The queue could outlast the tool call. | Limit streamed bytes, cancel oversize reads and bound the whole observation window. A failed point lookup can be retried independently. |
| Distribution | Python optimization could suppress zip and video assertions. The install check used the package’s own source tree. | Explicit failure conditions also run with Python optimization. Pack the SDK and install it in a separate offline npm consumer. Check its exported middleware and CLI executable. |

The signing integration starts an actual MCP child in live mode with explicitly controlled upstream observations. A separate keyless public run captured an HTTP 429 and a blocked quote. The independent live BONK memo returned eighteen verifiable fields, including the provider’s unknown honeypot status. [Live quote](live-stdio.json) · [Live memo](live-memo.json)

The signed corpus and its verification key are unchanged from the initial freeze. Quote inputs in the desk and tests are simulations. The execution example accepts a trusted MCP observation service. The host owns the final transaction, instruction-level minimum, signing and broadcast. [Jupiter V1 quote contract](https://developers.jup.ag/docs/api-reference/swap/v1/quote)

The checksum manifest covers the public payload and internal receipts. The external receipt for the final ZIP binds its actual bytes after the internal receipt is added. [Unpacked suite](unpacked.json) · [Chromium](chromium.json) · [Video](video.json) · [Privacy](privacy.json)
