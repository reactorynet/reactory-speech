# Language-aware speech bridge (Phase 2)

Companion: reactory-reactor PR #95 (merged) and its follow-up #99. No Python changes
are required: the service exposes voices, per-engine health, capabilities and JSON
synthesis with actual engine metadata.

**Minimum speech service:** reactory-speech-service with per-engine `engines` in
`/health`, `GET /api/tts/capabilities` and `languages_pending` (master from 2026-11-12;
the service has no release tags yet). Against an older service the bridge fails with
an error naming the missing endpoint instead of routing; confirm every deployed image
meets this before rollout.

## Routing

- `TTSOptions` and GraphQL accept additive `providerId`, `engine`, `language`.
- `SpeechSynthesizeInput.personaId` opts into ReactorVoiceService (same resolver
  used by Reactor voice-session responses). Without it the speech module remains
  independently usable with explicit voice/engine/language.
- REST `/api/speech/v1/tts` accepts the same parameters and uses the same routing
  entry point as GraphQL. Response includes `X-Speech-*` identity headers.
- `getVoiceCatalogue()` projects canonical Python catalogue identities to
  providerId/engine/voiceId/language/locale/available/allowed for Reactor.
- Currently `local` is the only installed Node provider. It can route any engine
  exposed by that deployment's catalogue. Unknown Node provider IDs fail explicitly;
  this change does not add cloud credentials or arbitrary endpoints.

## Capability and access rules

The old English allow-list, unsupported GET synthesis catalogue lookup, and
fabricated English fallback list are removed. The bridge reads the canonical
`/api/tts/voices`, `/health`, and `/api/tts/capabilities` contracts as one snapshot,
reused for `REACTORY_SPEECH_CATALOGUE_TTL_MS` (default 5000; `0` disables). Every
decision derived from it is global, not per principal, so sharing it is safe; a
failed fetch is never reused.

A voice is available when its engine is registered with the service (present in
`/health` `engines`) and advertises the voice's language. The service loads engines
on first use and unloads idle ones (`SPEECH_ENGINE_IDLE_TIMEOUT_SECONDS`, keeping one
resident), and only a synthesis request reloads them, so "not loaded right now" is
not "unavailable". `/health` does not expose load failures; a genuine one surfaces as
the service's 503 at synthesis time. Languages listed in `languages_pending` (a cold
process probes its text front end in the background) count as supported; only
measured `unsupported_languages` are refused. Catalogue/capability failures propagate
rather than inventing voices. Unknown voices/engines and incompatible languages fail.
Regional accent fallback is permitted, incompatible scripts are not.

Only public, active pack/designed voices are admitted. Cloned voices (`clone` marker
or reserved `clone_` ID) are denied pending a principal-scoped consent/scope broker;
the Python service explicitly does not enforce recorded clone scope. No clone
metadata becomes a claim of authorization. SpeechService stays a singleton: one
provider and catalogue snapshot per process. ServiceManager hands each caller a
context-bound facade, so `this.context` is the calling user without constructing a
service per call.

Caller mistakes are 4xx through the REST error handler: malformed input (speed out
of range, unsupported provider, engine without voice, invalid language tag, ambiguous
voice) is 400; well-formed input that matches no usable voice is 422. Upstream
failures stay 5xx. GraphQL/JSON `null` for an optional field means "not set".

## Synthesis

POST `/api/tts/synthesize/json` carries the exact catalogue voice and engine.
Base64 WAV is decoded into a Buffer; actual engine, duration, sample rate and format
are validated. Provider/engine/voice/language metadata is returned through GraphQL,
REST and service APIs. An unexpected engine is rejected, not mislabeled as the
requested engine. Voice ID/language come from the validated catalogue because the
current Python synthesis response reports engine but not a separate voice ID.

Legacy voice-only callers remain supported for valid catalogue voices. Without an
explicit voice, candidates are ranked: an exact locale only when the request names a
region or script (`es-MX`, not `es`); then the service's engine routing order (the
order of `/api/tts/capabilities`, primary engine first); then the engine's
`default_voice`; then voices tagged `recommended`; then identity order for stability.
A request with neither voice nor language therefore gets the primary engine's default
voice (Kokoro's `KOKORO_DEFAULT_VOICE`, `af_heart` by default), and an engine that labels voices
with bare tags cannot win bare-language requests. The catalogue projection exposes
`engineOrder`, `defaultVoice` and `recommended` for callers that rank voices
themselves. Client defaults/cache and response language prompt
policy remain Phase 3/4 work. Direct clients should pass language explicitly;
agent-aware requests use Reactor's account-language fallback until Phase 3.

## Validation

```sh
REACTORY_SERVER=/path/to/server npx jest -c jest.speech.config.cjs --runInBand
# Optional paired-worktree contract test, HTTP mocked (not a live audio test):
REACTORY_SERVER=/path/to/server REACTORY_REACTOR_WORKTREE=/path/to/reactor-worktree \
  npx jest -c jest.speech.config.cjs --runInBand
```

Coverage includes locale/script matching, no English substitution, registered but
unloaded engines, pending languages, ranking (engine order, default/recommended voices,
regional exact match), snapshot caching, old-service errors, 400/422 mapping,
provider/engine overrides, malformed catalogue, denied/inactive voices, JSON decoding,
actual engine validation, GraphQL/REST metadata, and a paired Reactor → speech → HTTP
mocked contract. Live service synthesis and listening quality remain unverified.
No provider endpoints, processes, model loading or deployment settings are changed.
