import type { FirmConfig } from '../src/types';
import { readJson, writeJson } from './store';

const DEFAULT_CONFIG: FirmConfig = {
  firmName: 'Kapoor & Co. Advocates',
  practiceAreas: [
    'Labour & Employment',
    'Debt Settlement & IBC',
    'Property Disputes',
    'Family Law / Divorce',
    'Personal Injury',
  ],
  location: 'New Delhi, India (Pan-India jurisdiction)',
  emergencyPhone: '+91 98765 43210',
  feeStructure: 'Free initial 15-minute consultation. Retainers start at ₹15,000 for standard litigation.',
  tone: 'empathetic',
};

let cache: FirmConfig | null = null;

export function getConfig(): FirmConfig {
  if (!cache) {
    cache = { ...DEFAULT_CONFIG, ...readJson<Partial<FirmConfig>>('firm.json', {}) };
  }
  return cache;
}

export function updateConfig(patch: Partial<FirmConfig>): FirmConfig {
  const current = getConfig();
  cache = {
    firmName: (patch.firmName ?? current.firmName).trim() || DEFAULT_CONFIG.firmName,
    practiceAreas: Array.isArray(patch.practiceAreas)
      ? patch.practiceAreas.map((p) => String(p).trim()).filter(Boolean)
      : current.practiceAreas,
    location: patch.location ?? current.location,
    emergencyPhone: patch.emergencyPhone ?? current.emergencyPhone,
    feeStructure: patch.feeStructure ?? current.feeStructure,
    tone: patch.tone === 'authoritative' ? 'authoritative' : patch.tone === 'empathetic' ? 'empathetic' : current.tone,
  };
  writeJson('firm.json', cache);
  return cache;
}
