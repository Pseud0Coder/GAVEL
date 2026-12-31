import { Router } from 'express';
import type { PlatformStatus } from '../../src/types';
import { firmUsesAi } from '../ai';
import { kbStats } from '../kb/index';
import { isConfigured as llamaConfigured } from '../kb/llamaparse';
import { demoKbLimit, demoResetHours } from '../demo';
import { embeddingModel, extractionModel, isConfigured as openrouterConfigured, mainModel } from '../openrouter';

export const statusRouter = Router();

statusRouter.get('/status', (req, res) => {
  const openrouter = openrouterConfigured();
  const payload: PlatformStatus = {
    mode: firmUsesAi(req.firm) ? 'live' : 'simulation',
    aiMode: req.firm.aiMode,
    model: mainModel(),
    extractionModel: extractionModel(),
    embeddingModel: embeddingModel() || 'lexical (BM25) only',
    openrouter,
    llamaparse: llamaConfigured(),
    firmName: req.firm.profile.firmName,
    kb: kbStats(req.firm.id),
    demo: req.firm.isDemo ? { enabled: true, resetHours: demoResetHours(), kbLimit: demoKbLimit() } : { enabled: false },
  };
  res.json(payload);
});
