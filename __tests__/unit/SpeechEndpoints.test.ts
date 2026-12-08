import express from 'express';
import request from 'supertest';
import createTtsRoutes from '../../routes/tts.routes';
import SpeechResolver from '../../graph/resolvers/SpeechResolver';
import speechRoutes from '../../routes';
import { selectCatalogueVoice } from '../../services/providers/voiceCatalogue';
jest.mock('@reactory/server-core/authentication/decorators', () => ({ roles: () => (_target: any, _key: any, descriptor: any) => descriptor }));
jest.mock('@reactory/server-core/models/graphql/decorators/resolver', () => ({
  resolver: (target: any) => target,
  mutation: () => (_target: any, _key: any, descriptor: any) => descriptor,
  query: () => (_target: any, _key: any, descriptor: any) => descriptor,
}));
const audio = { audioBuffer: Buffer.from('wav'), format: 'wav', duration: 1, sampleRate: 24000, providerId: 'local', engine: 'kokoro', voice: 'ef_dora', language: 'es' };
describe('speech endpoint contracts', () => {
  it('returns engine and voice metadata from the GraphQL synthesis resolver', async () => {
    const speech = { synthesize: jest.fn().mockResolvedValue(audio) };
    const context: any = { getService: () => speech };
    expect(await new SpeechResolver().synthesize(null, { input: { text: 'Hola', language: 'es', engine: 'kokoro', voice: 'ef_dora' } }, context)).toMatchObject({
      audioBase64: Buffer.from('wav').toString('base64'), language: 'es', engine: 'kokoro', voice: 'ef_dora', providerId: 'local',
    });
  });
  it('forwards REST persona/language routing and reports audio provenance headers', async () => {
    const reactor = { synthesize: jest.fn().mockResolvedValue({ audio }) };
    const context: any = { getService: jest.fn(() => reactor) };
    const app = express(); app.use(express.json()); app.use('/tts', createTtsRoutes(context));
    const response = await request(app).post('/tts').send({ text: 'Hola', personaId: 'reactor', language: 'es', voice: 'ef_dora', engine: 'kokoro', providerId: 'local' });
    expect(response.status).toBe(200);
    expect(context.getService).toHaveBeenCalledWith('reactor.ReactorVoiceService@1.0.0');
    expect(reactor.synthesize).toHaveBeenCalledWith('Hola', expect.objectContaining({ personaId: 'reactor', language: 'es', engine: 'kokoro' }));
    expect(response.headers['x-speech-engine']).toBe('kokoro');
    expect(response.headers['x-speech-voice']).toBe('ef_dora');
    expect(response.headers['x-speech-language']).toBe('es');
  });
  it('does not synthesize invalid REST input', async () => {
    const context: any = { getService: jest.fn() };
    const app = express(); app.use(express.json()); app.use('/tts', createTtsRoutes(context));
    expect((await request(app).post('/tts').send({ text: 42 })).status).toBe(400);
    expect(context.getService).not.toHaveBeenCalled();
  });
  it('maps caller mistakes to 4xx through the module error handler, not 500', async () => {
    const speech = { synthesize: async (_text: string, options: any) => selectCatalogueVoice([], options) };
    const context: any = { getService: jest.fn(() => speech) };
    const app = express(); app.use(express.json()); app.use(speechRoutes.api(context));
    const bad = await request(app).post('/api/speech/v1/tts').send({ text: 'Hola', speed: 3 });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toMatch(/speed/);
    expect((await request(app).post('/api/speech/v1/tts').send({ text: 'Hola', language: 'es' })).status).toBe(422);
  });
});
