import { synthesizeRequest } from '../services/synthesizeRequest';
import { Router, Request, Response, NextFunction } from 'express';
import Reactory from '@reactorynet/reactory-core';

/**
 * TTS REST routes.
 * POST /api/speech/v1/tts — synthesize text to speech, returns WAV audio
 */
const createTtsRoutes = (context: Reactory.Server.IReactoryContext): Router => {
  const router = Router();

  router.post('/', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { text, voice, speed, providerId, engine, language, personaId } = req.body;

      if (!text || typeof text !== 'string') {
        res.status(400).json({ error: 'Missing or invalid "text" field' });
        return;
      }

      const result = await synthesizeRequest(context, { text, voice, speed, providerId, engine, language, personaId });

      res.set({
        'Content-Type': 'audio/wav',
        'Content-Length': String(result.audioBuffer.length),
        'X-Audio-Duration': String(result.duration),
        'X-Sample-Rate': String(result.sampleRate),
        ...(result.providerId ? { 'X-Speech-Provider': result.providerId } : {}),
        ...(result.engine ? { 'X-Speech-Engine': result.engine } : {}),
        ...(result.voice ? { 'X-Speech-Voice': result.voice } : {}),
        ...(result.language ? { 'X-Speech-Language': result.language } : {}),
      });
      res.send(result.audioBuffer);
    } catch (err) {
      next(err);
    }
  });

  return router;
};

export default createTtsRoutes;
