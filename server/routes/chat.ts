import { Router } from 'express';
import type { ChatMessage } from '../../src/types';
import { runChatAgent } from '../agents/chatAgent';
import { handle } from '../auth';

export const chatRouter = Router();

/**
 * Advocate-side simulator. Shares the same chatAgent as the client channels so
 * behaviour, guardrails and channel registers stay identical.
 */
chatRouter.post('/chat', handle(async (req, res) => {
  const { messages } = req.body as { messages?: ChatMessage[] };
  if (!Array.isArray(messages) || !messages.length || messages.some((m) => typeof m?.content !== 'string')) {
    return res.status(400).json({ error: 'messages array is required' });
  }
  res.json(await runChatAgent({ firm: req.firm, messages: messages.slice(-100) }));
}));
