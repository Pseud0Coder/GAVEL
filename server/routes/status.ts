import { Router } from 'express';
import type { PlatformStatus } from '../../src/types';
import { getConfig } from '../config';
import { kbStats } from '../kb/index';
import { isConfigured as llamaConfigured } from '../kb/llamaparse';
import { demoEnabled, demoKbLimit, demoResetHours } from '../demo';
import { embeddingModel, extractionModel, isConfigured as openrouterConfigured, mainModel } from '../openrouter';

export const statusRouter = Router();

statusRouter.get('/status', (_req, res) => {
  const openrouter = openrouterConfigured();
  const payload: PlatformStatus = {
    mode: openrouter ? 'live' : 'simulation',
    model: mainModel(),
    extractionModel: extractionModel(),
    embeddingModel: embeddingModel() || 'lexical (BM25) only',
    openrouter,
    llamaparse: llamaConfigured(),
    firmName: getConfig().firmName,
    kb: kbStats(),
    demo: demoEnabled() ? { enabled: true, resetHours: demoResetHours(), kbLimit: demoKbLimit() } : { enabled: false },
  };
  res.json(payload);
});
