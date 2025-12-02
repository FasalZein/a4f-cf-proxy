import type { OpenAIStreamChunk, Env } from './types';
import { generateMessageId, generateToolUseId } from './converter';
import { estimateRequestTokens } from './tokenizer';
import type { OpenAIRequest } from './types';

// Track tool call state for proper streaming
interface ToolCallState {
  id: string;
  name: string;
  arguments: string;
  index: number;
}

/**
 * Stream from A4F and convert to Anthropic SSE format
 * Improved handling for tool calls and multiple content blocks
 */
export async function* streamAndConvert(
  apiKey: string,
  openaiReq: OpenAIRequest,
  model: string,
  env: Env
): AsyncGenerator<string> {
  const msgId = generateMessageId();
  let outputTokens = 0;
  let contentIndex = 0;
  let textStarted = false;
  let currentToolCalls: Map<number, ToolCallState> = new Map();
  let stopReason = 'end_turn';

  // Pre-calculate input tokens
  const estimatedInputTokens = estimateRequestTokens(openaiReq);

  // Send message_start event with initial usage
  yield formatSSE('message_start', {
    type: 'message_start',
    message: {
      id: msgId,
      type: 'message',
      role: 'assistant',
      content: [],
      model,
      stop_reason: null,
      stop_sequence: null,
      usage: {
        input_tokens: estimatedInputTokens,
        output_tokens: 0,
      },
    },
  });

  const response = await fetch(`${env.A4F_BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(openaiReq),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    let errorMessage = errorBody;
    
    // Try to parse error for better message
    try {
      const errorJson = JSON.parse(errorBody);
      errorMessage = errorJson.error?.message || errorJson.message || errorBody;
    } catch {
      // Keep original error body
    }
    
    yield formatSSE('error', {
      type: 'error',
      error: {
        type: 'api_error',
        message: errorMessage,
      },
    });
    return;
  }

  const reader = response.body?.getReader();
  if (!reader) {
    yield formatSSE('error', {
      type: 'error',
      error: {
        type: 'api_error',
        message: 'No response body from upstream',
      },
    });
    return;
  }

  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        // Skip empty lines and non-data lines
        if (!line.trim() || !line.startsWith('data: ')) continue;

        const data = line.slice(6).trim();
        if (data === '[DONE]') continue;

        try {
          const chunk: OpenAIStreamChunk = JSON.parse(data);
          const choice = chunk.choices?.[0];
          const delta = choice?.delta;

          // Track usage from stream
          if (chunk.usage) {
            outputTokens = chunk.usage.completion_tokens || outputTokens;
          }

          // Track finish reason
          if (choice?.finish_reason) {
            const fr = choice.finish_reason;
            if (fr === 'stop') stopReason = 'end_turn';
            else if (fr === 'length') stopReason = 'max_tokens';
            else if (fr === 'tool_calls') stopReason = 'tool_use';
          }

          // Handle text content
          if (delta?.content) {
            if (!textStarted) {
              textStarted = true;
              yield formatSSE('content_block_start', {
                type: 'content_block_start',
                index: contentIndex,
                content_block: { type: 'text', text: '' },
              });
            }
            yield formatSSE('content_block_delta', {
              type: 'content_block_delta',
              index: contentIndex,
              delta: { type: 'text_delta', text: delta.content },
            });
          }

          // Handle tool calls with improved state tracking
          if (delta?.tool_calls) {
            for (const tc of delta.tool_calls) {
              const tcIndex = tc.index ?? 0;
              
              // Check if this is a new tool call or continuation
              if (tc.id || tc.function?.name) {
                // Close text block if open
                if (textStarted) {
                  yield formatSSE('content_block_stop', {
                    type: 'content_block_stop',
                    index: contentIndex,
                  });
                  contentIndex++;
                  textStarted = false;
                }
                
                // Close previous tool call at this index if exists
                const existingTool = currentToolCalls.get(tcIndex);
                if (existingTool) {
                  yield formatSSE('content_block_stop', {
                    type: 'content_block_stop',
                    index: existingTool.index,
                  });
                }
                
                // Start new tool call
                const toolId = tc.id || generateToolUseId();
                const toolName = tc.function?.name || '';
                
                currentToolCalls.set(tcIndex, {
                  id: toolId,
                  name: toolName,
                  arguments: '',
                  index: contentIndex,
                });
                
                yield formatSSE('content_block_start', {
                  type: 'content_block_start',
                  index: contentIndex,
                  content_block: {
                    type: 'tool_use',
                    id: toolId,
                    name: toolName,
                    input: {},
                  },
                });
                
                contentIndex++;
              }
              
              // Handle argument streaming
              if (tc.function?.arguments) {
                const toolState = currentToolCalls.get(tcIndex);
                if (toolState) {
                  toolState.arguments += tc.function.arguments;
                  yield formatSSE('content_block_delta', {
                    type: 'content_block_delta',
                    index: toolState.index,
                    delta: {
                      type: 'input_json_delta',
                      partial_json: tc.function.arguments,
                    },
                  });
                }
              }
            }
          }
        } catch (e) {
          // Log parse errors but continue processing
          console.error('SSE parse error:', e, 'Line:', line);
        }
      }
    }

    // Process any remaining buffer
    if (buffer.trim() && buffer.startsWith('data: ')) {
      const data = buffer.slice(6).trim();
      if (data !== '[DONE]') {
        try {
          const chunk: OpenAIStreamChunk = JSON.parse(data);
          if (chunk.usage) {
            outputTokens = chunk.usage.completion_tokens || outputTokens;
          }
        } catch {
          // Ignore final parse errors
        }
      }
    }

    // Close any open text block
    if (textStarted) {
      yield formatSSE('content_block_stop', {
        type: 'content_block_stop',
        index: contentIndex,
      });
    }
    
    // Close any open tool calls
    for (const [, toolState] of currentToolCalls) {
      yield formatSSE('content_block_stop', {
        type: 'content_block_stop',
        index: toolState.index,
      });
    }

    // Send message_delta with final usage
    yield formatSSE('message_delta', {
      type: 'message_delta',
      delta: { stop_reason: stopReason, stop_sequence: null },
      usage: { output_tokens: outputTokens },
    });

    // Send message_stop
    yield formatSSE('message_stop', { type: 'message_stop' });
    
  } catch (e) {
    console.error('Streaming error:', e);
    yield formatSSE('error', {
      type: 'error',
      error: {
        type: 'api_error',
        message: e instanceof Error ? e.message : String(e),
      },
    });
  } finally {
    reader.releaseLock();
  }
}

/**
 * Format data as SSE event
 */
function formatSSE(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

/**
 * Create a streaming response from an async generator
 * Uses TransformStream for better backpressure handling
 */
export function createStreamingResponse(
  generator: AsyncGenerator<string>
): Response {
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      try {
        for await (const chunk of generator) {
          controller.enqueue(encoder.encode(chunk));
        }
        controller.close();
      } catch (e) {
        controller.error(e);
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no', // Disable nginx buffering
    },
  });
}