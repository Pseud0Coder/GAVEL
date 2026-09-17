import { Router } from 'express';
import type { ChatMessage, IntakeChannel } from '../../src/types';
import { runChatAgent } from '../agents/chatAgent';

export const chatRouter = Router();

/**
 * Advocate-side simulator. Shares the same chatAgent as the client channels so
 * behaviour, guardrails and channel registers stay identical.
 */
chatRouter.post('/chat', async (req, res) => {
  const { messages, leadId, channel } = req.body as {
    messages?: ChatMessage[];
    leadId?: string;
    channel?: IntakeChannel;
  };

  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: 'messages array is required' });
  }

  try {
    const result = await runChatAgent({ messages, channel: channel ?? 'web', leadId });
    res.json({
      response: result.response,
      extracted: result.extracted,
      citations: result.citations,
      model: result.model,
      mode: result.mode,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Model call failed';
    res.status(502).json({ error: message });
  }
});