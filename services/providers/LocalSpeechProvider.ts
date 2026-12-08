import axios from 'axios';
import Reactory from '@reactorynet/reactory-core';
import type ReactorySpeech from '../../types';
import { canonicalLanguage, compatibleLanguage, selectCatalogueVoice } from './voiceCatalogue';

const SPEECH_SERVICE_URL = process.env.REACTORY_SPEECH_SERVICE_URL || 'http://localhost:8765';

/** How long one catalogue/health/capabilities snapshot is reused, in ms. Every
 * access decision derived from it is global (no per-principal state), so a short
 * shared snapshot is safe and saves several round trips per synthesis. 0 disables. */
const catalogueTtlMs = (): number => {
  const value = Number(process.env.REACTORY_SPEECH_CATALOGUE_TTL_MS);
  return Number.isFinite(value) && value >= 0 ? value : 5000;
};

/** The oldest speech service this bridge can route against. */
const MINIMUM_SERVICE = 'reactory-speech-service with per-engine /health and /api/tts/capabilities (master from 2026-11-12, languages_pending)';

interface CatalogueSnapshot {
  voices: any[];
  engines: Record<string, any>;
  capabilities: any[];
}

/**
 * LocalSpeechProvider communicates with the Python FastAPI speech microservice
 * over HTTP REST (and WebSocket for streaming handled at route level).
 */
export class LocalSpeechProvider implements ReactorySpeech.ISpeechProvider {
  readonly name = 'LocalSpeechProvider';
  private ready = false;
  private context: Reactory.Server.IReactoryContext;
  private logger: Reactory.Service.ServiceLogger;
  private snapshot: { at: number; value: Promise<CatalogueSnapshot> } | null = null;

  get isReady(): boolean {
    return this.ready;
  }

  constructor(context: Reactory.Server.IReactoryContext, logger: Reactory.Service.ServiceLogger) {
    this.context = context;
    this.logger = logger;
  }

  async initialize(): Promise<void> {
    // Assign once at the end: the provider is shared, and flipping `ready` to
    // false while the health check is in flight would fail concurrent callers.
    let ready = false;
    try {
      const response = await axios.get(`${SPEECH_SERVICE_URL}/health`, { timeout: 5000 });
      if (response.data?.status === 'ok') {
        ready = true;
        this.logger.info(`LocalSpeechProvider connected to speech service at ${SPEECH_SERVICE_URL}`);
      } else {
        this.logger.warn(`LocalSpeechProvider: unexpected health response: ${JSON.stringify(response.data)}`);
      }
    } catch (err: any) {
      this.logger.warn(`LocalSpeechProvider: speech service unreachable at ${SPEECH_SERVICE_URL}: ${err.message}`);
    }
    this.ready = ready;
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

  /** One shared snapshot per TTL window, including the in-flight request. A
   * failed fetch is never reused. */
  private fetchSnapshot(): Promise<CatalogueSnapshot> {
    const ttl = catalogueTtlMs();
    const now = Date.now();
    if (this.snapshot && now - this.snapshot.at < ttl) return this.snapshot.value;
    const entry = { at: now, value: this.loadSnapshot() };
    this.snapshot = ttl > 0 ? entry : null;
    entry.value.catch(() => {
      if (this.snapshot === entry) this.snapshot = null;
    });
    return entry.value;
  }

  private async loadSnapshot(): Promise<CatalogueSnapshot> {
    const get = async (path: string) => {
      try {
        return (await axios.get(`${SPEECH_SERVICE_URL}${path}`, { timeout: 5000 })).data;
      } catch (err: any) {
        if (err?.response?.status === 404) {
          throw new Error(`Speech service at ${SPEECH_SERVICE_URL} is older than this module requires: ${path} is missing. Needs ${MINIMUM_SERVICE}.`);
        }
        throw err;
      }
    };
    const [catalogue, health, capabilities] = await Promise.all([
      get('/api/tts/voices'), get('/health'), get('/api/tts/capabilities'),
    ]);
    if (!Array.isArray(catalogue?.voices) || !Array.isArray(capabilities?.engines)) {
      throw new Error('Invalid speech catalogue response');
    }
    if (!health?.engines || typeof health.engines !== 'object' || Array.isArray(health.engines)) {
      throw new Error(`Speech service at ${SPEECH_SERVICE_URL} does not report per-engine health. Needs ${MINIMUM_SERVICE}.`);
    }
    return { voices: catalogue.voices, engines: health.engines, capabilities: capabilities.engines };
  }

  async getVoices(): Promise<ReactorySpeech.Voice[]> {
    const { voices, engines, capabilities } = await this.fetchSnapshot();
    const seen = new Set<string>();
    return voices.map((row: any) => {
      if (!row || typeof row.id !== 'string' || !row.id || typeof row.engine !== 'string' || !row.engine || typeof row.name !== 'string') {
        throw new Error('Invalid speech voice descriptor');
      }
      const key = JSON.stringify([row.engine, row.id]);
      if (seen.has(key)) throw new Error('Duplicate speech voice identity');
      seen.add(key);
      const language = canonicalLanguage(row.language);
      const engineOrder = capabilities.findIndex((engine: any) => engine?.engine === row.engine);
      const engineCapabilities = engineOrder >= 0 ? capabilities[engineOrder] : undefined;
      // The service loads engines on first use and unloads idle ones (keeping
      // one resident), and only a synthesis request reloads them. So a
      // registered engine is usable even when it is not loaded right now; a real
      // load failure surfaces as the service's 503 at synthesis time.
      const registered = engines[row.engine] !== undefined && engines[row.engine] !== null;
      // Languages whose text front end has not been probed yet (a cold process
      // probes in the background) are pending, not unsupported.
      const advertised: string[] = [
        ...(Array.isArray(engineCapabilities?.languages) ? engineCapabilities.languages : []),
        ...(Array.isArray(engineCapabilities?.languages_pending) ? engineCapabilities.languages_pending : []),
      ];
      const supported = advertised.some(tag => {
        try { return compatibleLanguage(language, tag); } catch { return false; }
      });
      // Clone scope/consent needs a principal-aware broker before it can be
      // admitted here. Fail closed, including clone rows stripped by an older API.
      const isClone = row.clone === true || row.id.startsWith('clone:') || row.id.startsWith('clone_');
      const allowed = !isClone && row.active !== false;
      return {
        id: row.id, name: row.name, language, providerId: 'local', engine: row.engine,
        ...(row.locale ? { locale: row.locale } : {}), clone: isClone, allowed,
        available: registered && supported && row.active !== false,
        ...(engineOrder >= 0 ? { engineOrder } : {}),
        defaultVoice: engineCapabilities?.default_voice === row.id,
        recommended: Array.isArray(row.tags) && row.tags.includes('recommended'),
      };
    });
  }

  async getVoiceCatalogue(): Promise<ReactorySpeech.VoiceCatalogueEntry[]> {
    return (await this.getVoices()).map(voice => ({
      providerId: 'local', engine: voice.engine!, voiceId: voice.id, language: voice.language,
      ...(voice.locale ? { locale: voice.locale } : {}),
      available: voice.available === true, allowed: voice.allowed === true,
      ...(voice.engineOrder !== undefined ? { engineOrder: voice.engineOrder } : {}),
      defaultVoice: voice.defaultVoice === true, recommended: voice.recommended === true,
    }));
  }

  async getCapabilities(): Promise<ReactorySpeech.SpeechCapabilities> {
    try {
      const voices = await this.getVoices();
      return { tts: voices.some(voice => voice.available && voice.allowed), stt: this.ready, streaming: this.ready, voices };
    } catch (err: any) {
      // Capabilities report availability; an outage is `tts: false`, not an exception.
      this.logger.warn(`LocalSpeechProvider: speech catalogue unavailable: ${err?.message}`);
      return { tts: false, stt: this.ready, streaming: false, voices: [] };
    }
  }
}

export default LocalSpeechProvider;
