import Reactory from '@reactorynet/reactory-core';

/**
 * Speech module types for TTS and STT services.
 */
declare namespace ReactorySpeech {

  interface TTSOptions {
    voice?: string;
    speed?: number;
    providerId?: string;
    engine?: string;
    language?: string;
  }

  interface STTOptions {
    language?: string;
  }

  interface Voice {
    id: string;
    name: string;
    language: string;
    providerId?: string;
    engine?: string;
    locale?: string;
    available?: boolean;
    allowed?: boolean;
    clone?: boolean;
    /** Position of the engine in the service's routing order (0 = primary). */
    engineOrder?: number;
    /** The engine's declared default voice. */
    defaultVoice?: boolean;
    /** Tagged `recommended` in the speech catalogue. */
    recommended?: boolean;
  }

  interface VoiceCatalogueEntry {
    providerId: string;
    engine: string;
    voiceId: string;
    language: string;
    locale?: string;
    available: boolean;
    allowed: boolean;
    /** Ranking hints for callers that pick a voice without an explicit ID. */
    engineOrder?: number;
    defaultVoice?: boolean;
    recommended?: boolean;
  }

  interface TranscriptionSegment {
    start: number;
    end: number;
    text: string;
  }

  interface TranscriptionResult {
    text: string;
    language: string;
    segments: TranscriptionSegment[];
    duration: number;
  }

  interface SpeechSynthesisResult {
    audioBuffer: Buffer;
    duration: number;
    format: string;
    sampleRate: number;
    providerId?: string;
    engine?: string;
    voice?: string;
    language?: string;
  }

  interface SpeechCapabilities {
    tts: boolean;
    stt: boolean;
    streaming: boolean;
    voices: Voice[];
  }

  /**
   * Provider interface — implemented by LocalSpeechProvider, future cloud providers, etc.
   */
  interface ISpeechProvider {
    readonly name: string;
    readonly isReady: boolean;

    initialize(): Promise<void>;

    synthesize(text: string, options?: TTSOptions): Promise<SpeechSynthesisResult>;
    transcribe(audioBuffer: Buffer, options?: STTOptions): Promise<TranscriptionResult>;
    getVoices(): Promise<Voice[]>;
    getVoiceCatalogue(): Promise<VoiceCatalogueEntry[]>;
    getCapabilities(): Promise<SpeechCapabilities>;
  }

  /**
   * Main SpeechService interface exposed to other modules via context.getService().
   */
  interface ISpeechService extends Reactory.Service.IReactoryDefaultService {
    synthesize(text: string, options?: TTSOptions): Promise<SpeechSynthesisResult>;
    transcribe(audioBuffer: Buffer, options?: STTOptions): Promise<TranscriptionResult>;
    getVoices(): Promise<Voice[]>;
    getVoiceCatalogue(): Promise<VoiceCatalogueEntry[]>;
    getCapabilities(): Promise<SpeechCapabilities>;
    getTTSStreamUrl(): string;
    getSTTStreamUrl(): string;
  }
}

export default ReactorySpeech;
