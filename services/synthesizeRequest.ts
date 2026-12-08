import Reactory from '@reactorynet/reactory-core';
import type ReactorySpeech from '../types';
import { SpeechRequestError } from './speechErrors';

export interface SpeechRequest extends ReactorySpeech.TTSOptions {
  text: string;
  personaId?: string;
}

/** Common GraphQL/REST entry. Only server services provide catalogue/access
 * decisions; request parameters never select URLs, credentials or a catalogue. */
export async function synthesizeRequest(context: Reactory.Server.IReactoryContext, input: SpeechRequest): Promise<ReactorySpeech.SpeechSynthesisResult> {
  if (input.personaId) {
    const voiceService = context.getService('reactor.ReactorVoiceService@1.0.0') as any;
    const synthesis = await voiceService.synthesize(input.text, input);
    if (!synthesis.audio) throw new SpeechRequestError('No compatible speech voice is available', 422);
    return synthesis.audio;
  }
  const speechService = context.getService('speech.SpeechService@1.0.0') as any;
  return speechService.synthesize(input.text, {
    voice: input.voice, speed: input.speed, providerId: input.providerId,
    engine: input.engine, language: input.language,
  });
}
