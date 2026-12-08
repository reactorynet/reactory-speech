import type ReactorySpeech from '../../types';
import { SpeechRequestError } from '../speechErrors';

export const canonicalLanguage = (language: string): string => {
  const tag = Intl.getCanonicalLocales(language)[0];
  if (!tag || tag === 'und' || tag.startsWith('und-')) throw new Error('Speech language must be defined');
  return tag;
};
export const compatibleLanguage = (left: string, right: string): boolean => {
  const a = new Intl.Locale(canonicalLanguage(left)).maximize();
  const b = new Intl.Locale(canonicalLanguage(right)).maximize();
  return a.language === b.language && a.script === b.script;
};

/** A caller's language is input, so a malformed tag is a 400, not a server error. */
const requestLanguage = (language: string): string => {
  try {
    return canonicalLanguage(language);
  } catch {
    throw new SpeechRequestError(`Invalid speech language: ${language}`);
  }
};

const rank = (value: number | undefined) => (Number.isFinite(value) ? (value as number) : Number.MAX_SAFE_INTEGER);

/** No default English substitution. A legacy no-language/no-voice call chooses
 * the primary engine's default voice; language-aware calls never cross languages.
 *
 * Ranking: an exact locale only counts when the request names a region or script
 * (`es-MX`, not `es`), so an engine that labels voices with bare tags cannot win
 * every bare request. Then the service's engine routing order, the engine's
 * default voice, `recommended` voices, and finally identity order for stability. */
export function selectCatalogueVoice(catalogue: ReactorySpeech.VoiceCatalogueEntry[], options: ReactorySpeech.TTSOptions = {}): ReactorySpeech.VoiceCatalogueEntry {
  if (options.providerId && options.providerId !== 'local') throw new SpeechRequestError('Unsupported speech provider');
  if (options.engine && !options.voice) throw new SpeechRequestError('An engine override requires a voice ID');
  // GraphQL and JSON clients send null for an unset optional field.
  const speed = options.speed ?? undefined;
  if (speed !== undefined && (!Number.isFinite(speed) || speed < 0.5 || speed > 2)) throw new SpeechRequestError('Speech speed must be between 0.5 and 2');
  const language = options.language ? requestLanguage(options.language) : undefined;
  const regional = !!language && language !== language.split('-')[0];
  const candidates = catalogue.filter(row => (!options.voice || row.voiceId === options.voice) && (!options.engine || row.engine === options.engine));
  if (options.voice && new Set(candidates.map(row => row.engine)).size > 1 && !options.engine) throw new SpeechRequestError('Ambiguous voice ID: specify engine');
  candidates.sort((a, b) => {
    const exact = regional ? Number(b.language === language) - Number(a.language === language) : 0;
    const x = `${a.providerId}:${a.engine}:${a.voiceId}`, y = `${b.providerId}:${b.engine}:${b.voiceId}`;
    return exact
      || rank(a.engineOrder) - rank(b.engineOrder)
      || Number(b.defaultVoice === true) - Number(a.defaultVoice === true)
      || Number(b.recommended === true) - Number(a.recommended === true)
      || (x < y ? -1 : x > y ? 1 : 0);
  });
  const selected = candidates.find(row => row.allowed === true && row.available === true && (!language || compatibleLanguage(language, row.language)));
  if (!selected) throw new SpeechRequestError('No authorized, available speech voice matches the request', 422);
  return selected;
}
