import Anthropic from '@anthropic-ai/sdk';
import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';

const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 2, timeout: 120_000 });

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export async function streamCompletion(params: {
  system: string;
  messages: ChatTurn[];
  onText: (delta: string) => void;
  signal?: AbortSignal;
}): Promise<{ text: string; refused: boolean }> {
  try {
    const stream = client.messages.stream(
      {
        model: env.ANTHROPIC_MODEL,
        max_tokens: 2048,
        system: params.system,
        messages: params.messages,
        // Grounded Q&A over supplied excerpts doesn't need deep reasoning; keep it quick.
        output_config: { effort: 'low' },
      } as Anthropic.MessageStreamParams,
      { signal: params.signal },
    );
    stream.on('text', params.onText);
    const final = await stream.finalMessage();
    const text = final.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    return { text, refused: final.stop_reason === 'refusal' };
  } catch (err) {
    if (params.signal?.aborted) throw err;
    if (err instanceof Anthropic.AuthenticationError || (err instanceof Error && /authentication method/i.test(err.message))) {
      throw new AppError(503, 'AI_NOT_CONFIGURED', 'The AI service is not configured on this server yet (missing or invalid API key).');
    }
    if (err instanceof Anthropic.RateLimitError) {
      throw new AppError(503, 'AI_BUSY', 'The AI service is busy right now. Please try again in a moment.');
    }
    if (err instanceof Anthropic.APIError) {
      throw new AppError(502, 'AI_ERROR', 'The AI service returned an error. Please try again.');
    }
    throw err;
  }
}
