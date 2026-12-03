import type ReactorySpeech from '../../types';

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

/** No default English substitution. A legacy no-language/no-voice call still
 * chooses a deterministic catalogue voice; language-aware calls never cross languages. */
export function selectCatalogueVoice(catalogue: ReactorySpeech.VoiceCatalogueEntry[], options: ReactorySpeech.TTSOptions = {}): ReactorySpeech.VoiceCatalogueEntry {
  if (options.providerId && options.providerId !== 'local') throw new Error('Unsupported speech provider');
  if (options.engine && !options.voice) throw new Error('An engine override requires a voice ID');
  if (options.speed !== undefined && (!Number.isFinite(options.speed) || options.speed < 0.5 || options.speed > 2)) throw new Error('Speech speed must be between 0.5 and 2');
  const language = options.language ? canonicalLanguage(options.language) : undefined;
  const candidates = catalogue.filter(row => (!options.voice || row.voiceId === options.voice) && (!options.engine || row.engine === options.engine));
  if (options.voice && new Set(candidates.map(row => row.engine)).size > 1 && !options.engine) throw new Error('Ambiguous voice ID: specify engine');
  candidates.sort((a, b) => {
    const exact = Number(b.language === language) - Number(a.language === language);
    const x = `${a.providerId}:${a.engine}:${a.voiceId}`, y = `${b.providerId}:${b.engine}:${b.voiceId}`;
    return exact || (x < y ? -1 : x > y ? 1 : 0);
  });
  const selected = candidates.find(row => row.allowed === true && row.available === true && (!language || compatibleLanguage(language, row.language)));
  if (!selected) throw new Error('No authorized, available speech voice matches the request');
  return selected;
}
