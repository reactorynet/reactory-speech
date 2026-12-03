import axios from 'axios';
import { SpeechService } from '../../services/SpeechService';
import { synthesizeRequest } from '../../services/synthesizeRequest';
jest.mock('axios');
const http = axios as jest.Mocked<typeof axios>;
// Explicit opt-in: exercises the companion Reactor PR in an isolated worktree.
const reactorRoot = process.env.REACTORY_REACTOR_WORKTREE;
(reactorRoot ? describe : describe.skip)('Reactor/speech cross-repository contract', () => {
  it('routes Spanish from persona mapping through the real speech bridge to HTTP without English substitution', async () => {
    const ReactorVoiceService = require(`${reactorRoot}/services/reactor/voice/ReactorVoiceService`).default;
    http.get.mockImplementation(async url => {
      if (String(url).endsWith('/voices')) return { data: { voices: [{ id: 'ef_dora', name: 'Dora', engine: 'kokoro', language: 'es' }] } };
      if (String(url).endsWith('/capabilities')) return { data: { engines: [{ engine: 'kokoro', languages: ['es'] }] } };
      return { data: { status: 'ok', engines: { kokoro: { ready: true, loaded: true } } } };
    });
    http.post.mockResolvedValue({ data: { audio_base64: 'd2F2', engine: 'kokoro', format: 'wav', duration: 1, sample_rate: 24000 } });
    let speech: SpeechService, reactor: any;
    const context: any = {
      user: { il8n: { locale: 'es' } },
      getService: (id: string) => {
        if (id === 'speech.SpeechService@1.0.0') return speech;
        if (id === 'reactor.ReactorVoiceService@1.0.0') return reactor;
        if (id === 'reactor.AIPersonaProvider@1.0.0') return { getPersona: async () => ({ appearance: {
          voice: ['af_heart'], voiceMappings: [{ language: 'es', providerId: 'local', engine: 'kokoro', voiceId: 'ef_dora' }],
        } }) };
        throw new Error(`Unknown service ${id}`);
      },
    };
    speech = new SpeechService({} as any, context);
    speech.logger = { info: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() } as any;
    reactor = new ReactorVoiceService({}, context);
    const result = await synthesizeRequest(context, { text: 'Hola', personaId: 'reactor', language: 'es' });
    expect(result).toMatchObject({ voice: 'ef_dora', engine: 'kokoro', language: 'es', providerId: 'local' });
    expect(result.audioBuffer.toString()).toBe('wav');
    expect(http.post).toHaveBeenCalledWith(expect.stringContaining('/synthesize/json'), expect.objectContaining({ voice: 'ef_dora', engine: 'kokoro' }), expect.anything());
  });
});
