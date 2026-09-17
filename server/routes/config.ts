import { Router } from 'express';
import type { FirmConfig } from '../../src/types';
import { getConfig, updateConfig } from '../config';

export const configRouter = Router();

configRouter.get('/config', (_req, res) => {
  res.json(getConfig());
});

configRouter.post('/config', (req, res) => {
  const patch = req.body as Partial<FirmConfig>;
  if (patch.firmName !== undefined && !String(patch.firmName).trim()) {
    return res.status(400).json({ error: 'Firm name cannot be empty' });
  }
  res.json(updateConfig(patch));
});
