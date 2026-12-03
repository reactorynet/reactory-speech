import axios from 'axios';
import Reactory from '@reactorynet/reactory-core';
import type ReactorySpeech from '../../types';
import { canonicalLanguage, compatibleLanguage, selectCatalogueVoice } from './voiceCatalogue';

const SPEECH_SERVICE_URL = process.env.REACTORY_SPEECH_SERVICE_URL || 'http://localhost:8765';

/**
 * LocalSpeechProvider communicates with the Python FastAPI speech microservice
 * over HTTP REST (and WebSocket for streaming handled at route level).
 */
export class LocalSpeechProvider implements ReactorySpeech.ISpeechProvider {
  readonly name = 'LocalSpeechProvider';
  private ready = false;
  private context: Reactory.Server.IReactoryContext;
  private logger: Reactory.Service.ServiceLogger;

  get isReady(): boolean {
    return this.ready;
  }

  constructor(context: Reactory.Server.IReactoryContext, logger: Reactory.Service.ServiceLogger) {
    this.context = context;
    this.logger = logger;
  }

  async initialize(): Promise<void> {
    this.ready = false;
    try {
      const response = await axios.get(`${SPEECH_SERVICE_URL}/health`, { timeout: 5000 });
      if (response.data?.status === 'ok') {
        this.ready = true;
        this.logger.info(`LocalSpeechProvider connected to speech service at ${SPEECH_SERVICE_URL}`);
      } else {
        this.logger.warn(`LocalSpeechProvider: unexpected health response: ${JSON.stringify(response.data)}`);
      }
    } catch (err: any) {
      this.logger.warn(`LocalSpeechProvider: speech service unreachable at ${SPEECH_SERVICE_URL}: ${err.message}`);
      this.ready = false;
    }
  }

  async synthesize(text: string, options?: ReactorySpeech.TTSOptions): Promise<ReactorySpeech.SpeechSynthesisResult> {
    const selected = selectCatalogueVoice(await this.getVoiceCatalogue(), options);
    const response = await axios.post(
      `${SPEECH_SERVICE_URL}/api/tts/synthesize/json`,
      { text, voice: selected.voiceId, engine: selected.engine, speed: options?.speed ?? 1.0 },
      { timeout: 120000 },
    );
    // JSON endpoint reports the actual engine; never return mislabeled JSON as WAV.
    const data = response.data;
    if (!data || typeof data.audio_base64 !== 'string' || !data.audio_base64 || !Number.isFinite(data.duration) || data.duration < 0 || !Number.isFinite(data.sample_rate) || data.sample_rate <= 0 || data.engine !== selected.engine || data.format !== 'wav') {
      throw new Error('Speech synthesis returned invalid audio or an unexpected engine');
    }
    return {
      audioBuffer: Buffer.from(data.audio_base64, 'base64'),
      duration: data.duration, format: data.format, sampleRate: data.sample_rate,
      providerId: 'local', engine: data.engine, voice: selected.voiceId,
      language: canonicalLanguage(selected.language),
    };
  }

  async transcribe(audioBuffer: Buffer, options?: ReactorySpeech.STTOptions): Promise<ReactorySpeech.TranscriptionResult> {
    const FormData = (await import('form-data')).default;
    const formData = new FormData();
    formData.append('file', audioBuffer, {
      filename: 'audio.wav',
      contentType: 'audio/wav',
    });
    if (options?.language) {
      formData.append('language', options.language);
    }

    const response = await axios.post(
      `${SPEECH_SERVICE_URL}/api/stt/transcribe`,
      formData,
      {
        headers: formData.getHeaders(),
        timeout: 60000,
      },
    );

    return response.data as ReactorySpeech.TranscriptionResult;
  }

  async getVoices(): Promise<ReactorySpeech.Voice[]> {
    const [catalogue, health, capabilities] = await Promise.all([
      axios.get(`${SPEECH_SERVICE_URL}/api/tts/voices`, { timeout: 5000 }),
      axios.get(`${SPEECH_SERVICE_URL}/health`, { timeout: 5000 }),
      axios.get(`${SPEECH_SERVICE_URL}/api/tts/capabilities`, { timeout: 5000 }),
    ]);
    if (!Array.isArray(catalogue.data?.voices) || !Array.isArray(capabilities.data?.engines)) {
      throw new Error('Invalid speech catalogue response');
    }
    const seen = new Set<string>();
    return catalogue.data.voices.map((row: any) => {
      if (!row || typeof row.id !== 'string' || !row.id || typeof row.engine !== 'string' || !row.engine || typeof row.name !== 'string') {
        throw new Error('Invalid speech voice descriptor');
      }
      const key = JSON.stringify([row.engine, row.id]);
      if (seen.has(key)) throw new Error('Duplicate speech voice identity');
      seen.add(key);
      const language = canonicalLanguage(row.language);
      const engineHealth = health.data?.engines?.[row.engine];
      const engineCapabilities = capabilities.data.engines.find((engine: any) => engine.engine === row.engine);
      const supported = engineCapabilities?.languages?.some((tag: string) => compatibleLanguage(language, tag)) === true;
      // Clone scope/consent needs a principal-aware broker before it can be
      // admitted here. Fail closed, including clone rows stripped by an older API.
      const isClone = row.clone === true || row.id.startsWith('clone:') || row.id.startsWith('clone_');
      const allowed = !isClone && row.active !== false;
      return {
        id: row.id, name: row.name, language, providerId: 'local', engine: row.engine,
        ...(row.locale ? { locale: row.locale } : {}), clone: isClone, allowed,
        available: engineHealth?.ready === true && engineHealth?.loaded === true && supported && row.active !== false,
      };
    });
  }

  async getVoiceCatalogue(): Promise<ReactorySpeech.VoiceCatalogueEntry[]> {
    return (await this.getVoices()).map(voice => ({
      providerId: 'local', engine: voice.engine!, voiceId: voice.id, language: voice.language,
      ...(voice.locale ? { locale: voice.locale } : {}),
      available: voice.available === true, allowed: voice.allowed === true,
    }));
  }

  async getCapabilities(): Promise<ReactorySpeech.SpeechCapabilities> {
    const voices = await this.getVoices();
    return { tts: voices.some(voice => voice.available && voice.allowed), stt: this.ready, streaming: this.ready, voices };
  }
}

export default LocalSpeechProvider;
