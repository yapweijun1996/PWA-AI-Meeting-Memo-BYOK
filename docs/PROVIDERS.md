# Provider support matrix

Model choices are submitted through the Pomelo AI Gateway. See [Pomelo integration](POMELO-INTEGRATION.md) for authentication, endpoints, account setup and replacement. The table describes application request shapes and validation. Live model access, CORS, billing, diarization and semantic quality remain acceptance questions.

| Role | Fresh-settings default | Application behavior |
| --- | --- | --- |
| Speech | OpenRouter model family, `elevenlabs/scribe-v2` | Requests speaker labels and word timestamps with Scribe. Text-only output from models such as `gpt-transcribe` retains unknown timing and attribution. Long supported recordings are sent as separately accounted parts. |
| Memo | OpenAI model family, `gpt-6-luna` | Uses the gateway Responses endpoint for standard notes. Validates structured output and source references. Long plans use bounded extraction and synthesis with saved checkpoints. |
| Pi and meeting chat | Route profiles in [memo-agent-route.ts](../src/domain/memo-agent-route.ts) | Persisted Pi review route and parameters use the corresponding browser adapter through Pomelo. Selective review and gap-fill have meeting-scoped tools. Chat has its own persisted context and accounting. |
| Local review | Text or structured transcript | Can review imported or saved evidence, including supported older backup records, without a network connection once the shell is cached. |

The model picker preserves saved selections and accepts custom model IDs within the app's validation. It does not establish their access or capabilities. Missing time or identity stays unknown. Equal start/end times on provider fragments retain their content without an invented playback interval. See [normalization and request checks](../src/providers/api.ts) and the [release acceptance pack](RELEASE-ACCEPTANCE.md).

Requests can time out or be interrupted after submission. Keep successful local checkpoints, keep missing usage/cost unknown, and require billing review before retrying an uncertain paid outcome. Show estimates and reported costs as distinct from the invoice. Never automatically resubmit an uncertain paid request.

### Planned preset and usage evidence — 2026-11-05

The historical preset design used the same Scribe and Luna model choices with direct BYOK access. The preset now selects models for the gateway. Test and billing evidence from earlier builds is scoped to the adapters and builds recorded in [validation](VALIDATION.md).
