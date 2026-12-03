import type ReactorySpeech from '../../types';
import { synthesizeRequest } from '../../services/synthesizeRequest';
import { selectCatalogueVoice } from '../../services/providers/voiceCatalogue';
const audio: ReactorySpeech.SpeechSynthesisResult = {
  audioBuffer: Buffer.from('wav'), duration: 1, format: 'wav', sampleRate: 24000,
  providerId: 'local', engine: 'kokoro', voice: 'ef_dora', language: 'es',
};
const voice = (extra = {}): ReactorySpeech.VoiceCatalogueEntry => ({
  providerId: 'local', engine: 'kokoro', voiceId: 'ef_dora', language: 'es', available: true, allowed: true, ...extra,
});
describe('shared standalone synthesis routing', () => {
  it('delegates persona requests to the same Reactor path used by voice conversations', async () => {
    const reactor = { synthesize: jest.fn().mockResolvedValue({ audio }) };
    const context: any = { getService: jest.fn(() => reactor) };
    const input = { text: 'Hola', personaId: 'reactor', language: 'es', engine: 'kokoro' };
    expect(await synthesizeRequest(context, input)).toBe(audio);
    expect(context.getService).toHaveBeenCalledWith('reactor.ReactorVoiceService@1.0.0');
    expect(reactor.synthesize).toHaveBeenCalledWith('Hola', input);
  });
  it('preserves the direct speech API without requiring the optional Reactor module', async () => {
    const speech = { synthesize: jest.fn().mockResolvedValue(audio) };
    const context: any = { getService: jest.fn(() => speech) };
    expect(await synthesizeRequest(context, { text: 'Hola', language: 'es', voice: 'ef_dora', engine: 'kokoro', providerId: 'local' })).toBe(audio);
    expect(context.getService).toHaveBeenCalledWith('speech.SpeechService@1.0.0');
    expect(speech.synthesize).toHaveBeenCalledWith('Hola', expect.objectContaining({ language: 'es', voice: 'ef_dora', engine: 'kokoro', providerId: 'local' }));
  });
  it('does not return fake audio when no language-compatible voice exists', async () => {
    const context: any = { getService: () => ({ synthesize: async (): Promise<{ audio: null }> => ({ audio: null }) }) };
    await expect(synthesizeRequest(context, { text: 'Hola', personaId: 'reactor' })).rejects.toThrow(/No compatible/);
  });
});
describe('direct catalogue selection', () => {
  it('prefers exact locale and is stable across catalogue order', () => {
    const rows = [voice(), voice({ voiceId: 'mexican', language: 'es-MX' })];
    expect(selectCatalogueVoice(rows, { language: 'es-MX' }).voiceId).toBe('mexican');
    expect(selectCatalogueVoice(rows, { language: 'es' })).toEqual(selectCatalogueVoice([...rows].reverse(), { language: 'es' }));
  });
  it('rejects ambiguous engines without an explicit engine', () => {
    const rows = [voice(), voice({ engine: 'other' })];
    expect(() => selectCatalogueVoice(rows, { voice: 'ef_dora' })).toThrow(/Ambiguous/);
    expect(selectCatalogueVoice(rows, { voice: 'ef_dora', engine: 'other' }).engine).toBe('other');
  });
  it('does not cross incompatible writing systems or ignore authorization', () => {
    expect(() => selectCatalogueVoice([voice({ language: 'zh-Hans' })], { language: 'zh-Hant' })).toThrow();
    expect(() => selectCatalogueVoice([voice({ allowed: false })], { language: 'es' })).toThrow();
    expect(() => selectCatalogueVoice([voice({ available: false })], { language: 'es' })).toThrow();
  });
});
