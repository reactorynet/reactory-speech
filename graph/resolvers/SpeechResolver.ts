import { synthesizeRequest } from '../../services/synthesizeRequest';
import Reactory from '@reactorynet/reactory-core';
import { roles } from '@reactory/server-core/authentication/decorators';
import { resolver, query, mutation } from '@reactory/server-core/models/graphql/decorators/resolver';

// @ts-ignore
@resolver
class SpeechResolver {
  resolver: any;

  @roles(['USER'], 'args.context')
  @query('SpeechVoices')
  async getVoices(
    obj: any,
    params: any,
    context: Reactory.Server.IReactoryContext,
  ): Promise<any[]> {
    const speechService = context.getService('speech.SpeechService@1.0.0') as any;
    return speechService.getVoices();
  }

  @roles(['USER'], 'args.context')
  @query('SpeechCapabilities')
  async getCapabilities(
    obj: any,
    params: any,
    context: Reactory.Server.IReactoryContext,
  ): Promise<any> {
    const speechService = context.getService('speech.SpeechService@1.0.0') as any;
    return speechService.getCapabilities();
  }

  @roles(['USER'], 'args.context')
  @query('SpeechStreamEndpoints')
  async getStreamEndpoints(
    obj: any,
    params: any,
    context: Reactory.Server.IReactoryContext,
  ): Promise<{ ttsStreamUrl: string; sttStreamUrl: string }> {
    const speechService = context.getService('speech.SpeechService@1.0.0') as any;
    return {
      ttsStreamUrl: speechService.getTTSStreamUrl(),
      sttStreamUrl: speechService.getSTTStreamUrl(),
    };
  }

  @roles(['USER'], 'args.context')
  @mutation('SpeechSynthesize')
  async synthesize(
    obj: any,
    args: { input: { text: string; voice?: string; speed?: number; providerId?: string; engine?: string; language?: string; personaId?: string } },
    context: Reactory.Server.IReactoryContext,
  ): Promise<any> {
    const result = await synthesizeRequest(context, args.input);

    return {
      audioBase64: result.audioBuffer.toString('base64'),
      duration: result.duration,
      format: result.format,
      sampleRate: result.sampleRate,
      providerId: result.providerId, engine: result.engine,
      voice: result.voice, language: result.language,
    };
  }

  @roles(['USER'], 'args.context')
  @mutation('SpeechTranscribe')
  async transcribe(
    obj: any,
    args: { input: { audioBase64: string; language?: string } },
    context: Reactory.Server.IReactoryContext,
  ): Promise<any> {
    const speechService = context.getService('speech.SpeechService@1.0.0') as any;
    const audioBuffer = Buffer.from(args.input.audioBase64, 'base64');
    return speechService.transcribe(audioBuffer, { language: args.input.language });
  }
}

export default SpeechResolver;
