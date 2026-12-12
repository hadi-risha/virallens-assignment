import Anthropic from '@anthropic-ai/sdk';
import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';

const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 2, timeout: 120_000 });

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

interface CompletionParams {
  system: string;
  messages: ChatTurn[];
  onText: (delta: string) => void;
  signal?: AbortSignal;
}

type CompletionResult = { text: string; refused: boolean };

export function streamCompletion(params: CompletionParams): Promise<CompletionResult> {
  return env.LLM_PROVIDER === 'openai-compatible' ? streamOpenAICompatible(params) : streamAnthropic(params);
}

/**
 * Any server that speaks the OpenAI chat-completions protocol: Gemini, Groq, OpenRouter, Ollama...
 * Plain fetch keeps this dependency-free. Only text streaming is needed here.
 */
async function streamOpenAICompatible(params: CompletionParams): Promise<CompletionResult> {
  if (!env.LLM_BASE_URL || !env.LLM_MODEL) {
    throw new AppError(503, 'AI_NOT_CONFIGURED', 'The AI service is not configured on this server yet (missing LLM_BASE_URL or LLM_MODEL).');
  }
  let res: Response;
  try {
    res = await fetch(`${env.LLM_BASE_URL.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(env.LLM_API_KEY ? { authorization: `Bearer ${env.LLM_API_KEY}` } : {}),
      },
      body: JSON.stringify({
        model: env.LLM_MODEL,
        stream: true,
        max_tokens: 2048,
        temperature: 0.1,
        messages: [{ role: 'system', content: params.system }, ...params.messages],
      }),
      signal: params.signal,
    });
  } catch (err) {
    if (params.signal?.aborted) throw err;
    throw new AppError(502, 'AI_ERROR', 'Could not reach the AI service. Please try again.');
  }
  if (!res.ok || !res.body) {
    if (res.status === 401 || res.status === 403) {
      throw new AppError(503, 'AI_NOT_CONFIGURED', 'The AI service is not configured on this server yet (missing or invalid API key).');
    }
    if (res.status === 429) throw new AppError(503, 'AI_BUSY', 'The AI service is busy right now. Please try again in a moment.');
    throw new AppError(502, 'AI_ERROR', 'The AI service returned an error. Please try again.');
  }

  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  let refused = false;
  const handleLine = (line: string) => {
    if (!line.startsWith('data:')) return;
    const data = line.slice(5).trim();
    if (!data || data === '[DONE]') return;
    try {
      const choice = JSON.parse(data).choices?.[0];
      const delta: unknown = choice?.delta?.content;
      if (typeof delta === 'string' && delta) {
        text += delta;
        params.onText(delta);
      }
      if (choice?.finish_reason === 'content_filter') refused = true;
    } catch {
      // Ignore keep-alives and partial frames; the next chunk completes them.
    }
  };
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    lines.forEach(handleLine);
  }
  handleLine(buffer);
  return { text, refused };
}

async function streamAnthropic(params: CompletionParams): Promise<CompletionResult> {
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
