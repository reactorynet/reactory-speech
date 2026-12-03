import axios from 'axios';
import { LocalSpeechProvider } from '../../services/providers/LocalSpeechProvider';
jest.mock('axios');
const http = axios as jest.Mocked<typeof axios>;
const mockFormDataInstance = { append: jest.fn(), getHeaders: jest.fn(() => ({ 'content-type': 'multipart/form-data' })) };
jest.mock('form-data', () => ({ __esModule: true, default: jest.fn(() => mockFormDataInstance) }));
const logger: any = { info: jest.fn(), warn: jest.fn(), debug: jest.fn(), error: jest.fn() };
const voices = [
  { id: 'ef_dora', name: 'Dora', language: 'es', locale: 'es', engine: 'kokoro' },
  { id: 'af_heart', name: 'Heart', language: 'en-US', engine: 'kokoro' },
];
let rows: any[], health: any, capabilities: any;
const mockCatalogue = () => {
  rows = [...voices];
  health = { status: 'ok', engines: { kokoro: { ready: true, loaded: true } } };
  capabilities = { engines: [{ engine: 'kokoro', languages: ['en-US', 'es'] }] };
  http.get.mockImplementation(async url => {
    if (String(url).endsWith('/voices')) return { data: { voices: rows, available: true } };
    if (String(url).endsWith('/capabilities')) return { data: capabilities };
    if (String(url).endsWith('/health')) return { data: health };
    throw new Error('Unexpected catalogue endpoint');
  });
};
describe('LocalSpeechProvider', () => {
  let provider: LocalSpeechProvider;
  beforeEach(() => {
    jest.resetAllMocks();
    provider = new LocalSpeechProvider({} as any, logger);
    mockCatalogue();
  });
  it('initializes from health and fails closed when health is unavailable', async () => {
    await provider.initialize();
    expect(provider.isReady).toBe(true);
    http.get.mockRejectedValue(new Error('offline'));
    await provider.initialize();
    expect(provider.isReady).toBe(false);
  });
  it('uses canonical voice metadata, per-engine health and capabilities, not aggregate availability', async () => {
    rows.push({ id: 'new_voice', name: 'New', language: 'es', engine: 'other' });
    const catalogue = await provider.getVoiceCatalogue();
    expect(catalogue[0]).toEqual({ providerId: 'local', engine: 'kokoro', voiceId: 'ef_dora', language: 'es', locale: 'es', available: true, allowed: true });
    expect(catalogue[2].available).toBe(false);
    expect(http.get).not.toHaveBeenCalledWith(expect.stringContaining('action=voices'), expect.anything());
  });
  it('sends Spanish voice and engine unchanged and decodes JSON audio', async () => {
    http.post.mockResolvedValue({ data: { audio_base64: Buffer.from('wav').toString('base64'), engine: 'kokoro', format: 'wav', duration: 1.5, sample_rate: 24000 } });
    const result = await provider.synthesize('Hola', { language: 'es-MX', voice: 'ef_dora', engine: 'kokoro', providerId: 'local', speed: 0.8 });
    expect(http.post).toHaveBeenCalledWith(expect.stringContaining('/synthesize/json'), { text: 'Hola', voice: 'ef_dora', engine: 'kokoro', speed: 0.8 }, { timeout: 120000 });
    expect(result).toEqual({ audioBuffer: Buffer.from('wav'), duration: 1.5, format: 'wav', sampleRate: 24000, engine: 'kokoro', providerId: 'local', voice: 'ef_dora', language: 'es' });
  });
  it('selects a compatible catalogue voice without an explicit voice ID', async () => {
    http.post.mockResolvedValue({ data: { audio_base64: 'd2F2', engine: 'kokoro', format: 'wav', duration: 1, sample_rate: 24000 } });
    expect(await provider.synthesize('Hola', { language: 'es' })).toMatchObject({ voice: 'ef_dora' });
  });
  it.each([
    { voice: 'missing' }, { voice: 'af_heart', language: 'es' },
    { voice: 'ef_dora', engine: 'unknown' }, { voice: 'ef_dora', providerId: 'https://arbitrary.example' },
    { voice: 'ef_dora', speed: 0 }, { voice: 'ef_dora', speed: 3 }, { language: 'xx_YY' },
  ])('rejects invalid/mismatched requests without silently substituting English (%p)', async options => {
    await expect(provider.synthesize('Hola', options)).rejects.toThrow();
    expect(http.post).not.toHaveBeenCalled();
  });
  it('does not fabricate voices when catalogue or health fails', async () => {
    http.get.mockRejectedValue(new Error('offline'));
    await expect(provider.getVoices()).rejects.toThrow('offline');
    await expect(provider.synthesize('Hola', { language: 'es' })).rejects.toThrow();
    expect(http.post).not.toHaveBeenCalled();
  });
  it.each([
    { ready: false, loaded: true }, { ready: true, loaded: false }, {},
  ])('marks voices unavailable when engine readiness is missing (%p)', async engine => {
    health.engines.kokoro = engine;
    expect((await provider.getVoiceCatalogue()).every(row => !row.available)).toBe(true);
  });
  it('excludes unsupported language capabilities even if the engine is loaded', async () => {
    capabilities.engines[0].languages = ['en-US'];
    expect((await provider.getVoiceCatalogue())[0].available).toBe(false);
  });
  it('blocks inactive and cloned voices until principal-scoped consent is supported', async () => {
    rows = [
      { ...voices[0], active: false },
      { ...voices[0], id: 'clone_test', clone: true, active: true },
    ];
    expect((await provider.getVoiceCatalogue()).every(row => !row.allowed)).toBe(true);
  });
  it('rejects malformed and duplicate catalogue entries', async () => {
    rows = [{ id: 'invalid' }];
    await expect(provider.getVoiceCatalogue()).rejects.toThrow(/descriptor/);
    rows = [voices[0], voices[0]];
    await expect(provider.getVoiceCatalogue()).rejects.toThrow(/Duplicate/);
  });
  it('rejects a response from an unexpected engine or without audio', async () => {
    http.post.mockResolvedValue({ data: { audio_base64: 'd2F2', engine: 'other', format: 'wav' } });
    await expect(provider.synthesize('Hola', { voice: 'ef_dora' })).rejects.toThrow(/unexpected engine/);
    http.post.mockResolvedValue({ data: {} });
    await expect(provider.synthesize('Hola', { voice: 'ef_dora' })).rejects.toThrow(/invalid audio/);
  });
  it('transcribes without changing language hints', async () => {
    http.post.mockResolvedValue({ data: { text: 'Hola', language: 'es' } });
    expect(await provider.transcribe(Buffer.from('audio'), { language: 'es' })).toMatchObject({ text: 'Hola' });
    expect(mockFormDataInstance.append).toHaveBeenCalledWith('language', 'es');
  });
  it('reports no usable TTS when all advertised engines are unloaded', async () => {
    health.engines = {};
    expect(await provider.getCapabilities()).toMatchObject({ tts: false });
  });
});
