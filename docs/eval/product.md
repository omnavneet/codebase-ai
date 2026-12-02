# Product evaluation

Run `python -m eval.run --suite product` from the repository root with the app, MailHog, and a working model provider. The suite uploads a two-file synthetic repository, waits for indexing, and makes six requests. It exercises the synchronous endpoints and removes its temporary project. It requires neither benchmark repository downloads nor a second model to judge each answer.

`product_results.json` records each answer, latency, optional token usage and cost, evaluation pass flags, and request failures. Chat and Deep answer the same receipt-format and missing-provider questions. Compare their rows for `shared_cases` directly. A separate chat turn asks about a negative number without repeating the symbol and reuses the first conversation. Debug receives a traceback and is checked for the exception and source span. Mode aggregates include unpaired cases and measure successful-request latency. A grounded answer must contain the expected facts, cite an overlapping, in-bounds range in the expected file, and include a matching source ID and range in the API response. Abstention requires the explicit response requested by the fixture. The rubric is deterministic and deliberately limited to these cases.

The cost estimate uses the Deep model and stored price table in `eval/config.json`. Match the config to the served model before comparing costs. Chat and Debug currently omit usage, which is reported as unavailable. Model-quality floors require repeated live runs. The existing MiniLM retrieval gate has independent floors derived from the measured 36-question baseline.

## Live baseline

On 2026-12-02, two six-request runs exercised application commit `304608e003aa3ce446044dce6d5b03b5e7ef4f62` from a clean tracked tree. The runs used Groq `openai/gpt-oss-20b`, host PostgreSQL 16.2 with pgvector 0.6.2, local MiniLM embeddings, and a local SMTP inbox compatible with the harness. Each run uploaded the same fixture revision (version 1 of [product_fixture.json](../../eval/product_fixture.json) at that commit) as a 483-byte ZIP and created a fresh project. Both projects were removed.

| Run | Mode | Grounded answers on supported cases | Exact abstentions | Request failures | Mean successful latency |
| --- | --- | ---: | ---: | ---: | ---: |
| 1 | Chat | 0/2 | 1/1 | 0/3 | 0.928 s |
| 1 | Deep Investigate | 0/1 | 0/1 | 0/2 | 5.495 s |
| 1 | Debug | 1/1 | — | 0/1 | 5.720 s |
| 2 | Chat | 0/2 | 1/1 | 0/3 | 2.923 s |
| 2 | Deep Investigate | 0/1 | 0/1 | 2/2 | — |
| 2 | Debug | 1/1 | — | 0/1 | 1.373 s |

Each run grounded 1 of 4 supported answers (25%). All successful supported Chat and Deep Investigate responses passed the fact checks. They gave file and line references in prose, which the citation parser recognized only as file paths and scored as ungrounded. Deep Investigate's first missing-provider answer reached the expected conclusion with extra prose and missed the fixture's exact abstention requirement. Both Debug answers passed the exception and citation checks.

In run 2, Deep Investigate returned HTTP 502 for the receipt-format and missing-provider cases after 3.441 s and 7.881 s. The AI service logged upstream HTTP 429 rate-limit errors for both. The harness exited successfully on run 1 and with status 1 on run 2. Model-quality thresholds remain open.

## Verification after the fixes

On 2026-12-02, all six requests completed with Groq `openai/gpt-oss-20b`. All four supported answers passed the fact and citation checks. Chat and Deep Investigate each returned exactly `NOT IN REPOSITORY` for the missing provider. The run opened the returned file IDs through the authenticated file-content endpoint and matched the contents against the uploaded fixture. [Six-request results](product_results.json)

The run paused for 65 seconds before starting the missing-provider conversation to allow the provider's token window to reset. An earlier unpaced run returned HTTP 429 through the public Deep Investigate endpoint. Regression tests cover numeric and HTTP-date `Retry-After` values and a 429 without the header.
