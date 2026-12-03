# Language-aware speech bridge (Phase 2)

Companion: reactory-reactor PR #95. Deploy this speech contract first, then the
Reactor PR. No Python changes are required: the existing service exposes voices,
per-engine health, capabilities and JSON synthesis with actual engine metadata.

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
fabricated English fallback list are removed. Each request fetches the canonical
`/api/tts/voices`, `/health`, and `/api/tts/capabilities` contracts. An engine must be
ready AND loaded, and must advertise the voice's language. Aggregate catalogue
availability is not enough in a multi-engine deployment. Unloaded engines are not
automatically warmed by this bridge. Catalogue/capability failures propagate rather
than inventing voices. Unknown voices/engines and incompatible languages fail.
Regional accent fallback is permitted, incompatible scripts are not.

Only public, active pack/designed voices are admitted. Cloned voices (`clone` marker
or reserved `clone_` ID) are denied pending a principal-scoped consent/scope broker;
the Python service explicitly does not enforce recorded clone scope. No clone
metadata becomes a claim of authorization. SpeechService now has instance lifecycle
so future principal access decisions cannot inherit a singleton's creator context.

## Synthesis

POST `/api/tts/synthesize/json` carries the exact catalogue voice and engine.
Base64 WAV is decoded into a Buffer; actual engine, duration, sample rate and format
are validated. Provider/engine/voice/language metadata is returned through GraphQL,
REST and service APIs. An unexpected engine is rejected, not mislabeled as the
requested engine. Voice ID/language come from the validated catalogue because the
current Python synthesis response reports engine but not a separate voice ID.

Legacy voice-only callers remain supported for valid catalogue voices. With neither
voice nor language, selection is deterministic from the usable catalogue, not an
implicit English preference. Client defaults/cache and response language prompt
policy remain Phase 3/4 work. Direct clients should pass language explicitly;
agent-aware requests use Reactor's account-language fallback until Phase 3.

## Validation

```sh
REACTORY_SERVER=/path/to/server npx jest -c jest.speech.config.cjs --runInBand
# Optional paired-worktree contract test, HTTP mocked (not a live audio test):
REACTORY_SERVER=/path/to/server REACTORY_REACTOR_WORKTREE=/path/to/reactor-worktree \
  npx jest -c jest.speech.config.cjs --runInBand
```

Coverage includes locale/script matching, no English substitution, unloaded engines,
provider/engine overrides, malformed catalogue, denied/inactive voices, JSON decoding,
actual engine validation, GraphQL/REST metadata, and a paired Reactor → speech → HTTP
mocked contract. Live service synthesis and listening quality remain unverified.
No provider endpoints, processes, model loading or deployment settings are changed.
