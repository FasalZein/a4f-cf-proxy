import type { OpenAIRequest } from './types';

// Lazy-loaded tokenizer for accurate counting
let tokenizer: { encode: (text: string) => number[] } | null = null;
let tokenizerLoadFailed = false;

/**
 * Try to load the accurate tokenizer (js-tiktoken)
 * Falls back to estimation if it fails or times out
 */
async function loadTokenizer(): Promise<{ encode: (text: string) => number[] } | null> {
  if (tokenizerLoadFailed) return null;
  if (tokenizer) return tokenizer;
  
  try {
    const { getEncoding } = await import('js-tiktoken');
    tokenizer = getEncoding('cl100k_base');
    return tokenizer;
  } catch (e) {
    console.warn('Failed to load tiktoken, using estimation:', e);
    tokenizerLoadFailed = true;
    return null;
  }
}

/**
 * Fast token estimation using character-based heuristic
 * Used for streaming progress where speed matters more than accuracy
 *
 * Heuristic: ~4 characters per token for English text (Claude/GPT models)
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  // Average ~4 characters per token for English
  return Math.ceil(text.length / 4);
}

/**
 * Accurate token counting using tiktoken (if available)
 * Falls back to estimation if tiktoken fails to load
 */
export async function countTokensAccurate(text: string): Promise<number> {
  if (!text) return 0;
  
  const enc = await loadTokenizer();
  if (enc) {
    try {
      return enc.encode(text).length;
    } catch (e) {
      console.warn('Tiktoken encode failed, using estimation:', e);
    }
  }
  
  return estimateTokens(text);
}

/**
 * Estimate input tokens from an OpenAI request
 */
export function estimateRequestTokens(req: OpenAIRequest): number {
  let total = 0;

  for (const msg of req.messages) {
    const content = msg.content;

    if (typeof content === 'string') {
      total += estimateTokens(content);
    } else if (Array.isArray(content)) {
      for (const part of content) {
        if (part.type === 'text' && part.text) {
          total += estimateTokens(part.text);
        }
      }
    }

    // Add overhead for role and message structure
    total += 4;
  }

  // Add tool definitions if present
  if (req.tools) {
    total += estimateTokens(JSON.stringify(req.tools));
  }

  return total;
}

/**
 * Count tokens for Anthropic count_tokens endpoint (accurate version)
 * Uses tiktoken for accurate counting, falls back to estimation
 */
export async function countTokensForRequest(body: {
  system?: string | { type: string; text?: string }[];
  messages?: { content: string | { type: string; text?: string }[] }[];
  tools?: unknown[];
}): Promise<number> {
  let total = 0;

  // Count system prompt tokens
  if (body.system) {
    if (typeof body.system === 'string') {
      total += await countTokensAccurate(body.system);
    } else {
      for (const block of body.system) {
        if (block.type === 'text' && block.text) {
          total += await countTokensAccurate(block.text);
        }
      }
    }
  }

  // Count message tokens
  if (body.messages) {
    for (const msg of body.messages) {
      const content = msg.content;
      if (typeof content === 'string') {
        total += await countTokensAccurate(content);
      } else if (Array.isArray(content)) {
        for (const block of content) {
          if (block.type === 'text' && block.text) {
            total += await countTokensAccurate(block.text);
          }
        }
      }
    }
  }

  // Count tool definitions tokens
  if (body.tools) {
    total += await countTokensAccurate(JSON.stringify(body.tools));
  }

  // Add overhead for message formatting
  const messageCount = body.messages?.length || 0;
  let overhead = messageCount * 4;
  if (body.system) {
    overhead += 4;
  }
  total += overhead;

  return total;
}