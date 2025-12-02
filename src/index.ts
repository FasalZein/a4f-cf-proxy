import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { Env, AnthropicRequest } from './types';
import { convertRequest, convertResponse } from './converter';
import { countTokensForRequest } from './tokenizer';
import { streamAndConvert, createStreamingResponse } from './streaming';

// Re-export RateLimiter for Durable Objects
export { RateLimiter } from './rate-limiter';

const app = new Hono<{ Bindings: Env }>();

// Enable CORS for all origins
app.use('*', cors({
  origin: '*',
  allowMethods: ['GET', 'POST', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'Authorization', 'x-api-key', 'anthropic-version', 'anthropic-beta'],
  exposeHeaders: ['Content-Type', 'X-RateLimit-Limit', 'X-RateLimit-Remaining', 'X-RateLimit-Reset', 'Retry-After'],
  maxAge: 86400,
}));

/**
 * Check rate limit using Durable Object
 * Returns null if allowed, or an error response if rate limited
 */
async function checkRateLimit(env: Env, apiKey: string): Promise<Response | null> {
  // Skip if rate limiting is disabled or not configured
  if (env.RATE_LIMIT_ENABLED !== 'true' || !env.RATE_LIMITER) {
    return null;
  }

  const limit = parseInt(env.RATE_LIMIT_RPM || '10', 10);
  
  // Use API key hash as the rate limiter ID (per-user rate limiting)
  const encoder = new TextEncoder();
  const data = encoder.encode(apiKey);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  
  const id = env.RATE_LIMITER.idFromName(hashHex.slice(0, 32));
  const stub = env.RATE_LIMITER.get(id);
  
  try {
    const response = await stub.fetch(`http://rate-limiter/check?limit=${limit}`);
    const result = await response.json() as {
      allowed: boolean;
      retryAfter?: number;
      remaining: number;
      reset: number;
    };
    
    if (!result.allowed) {
      return new Response(
        JSON.stringify({
          type: 'error',
          error: {
            type: 'rate_limit_error',
            message: `You have exceeded your requests per minute limit of ${limit}. Please try again in ${result.retryAfter} seconds.`,
          },
        }),
        {
          status: 429,
          headers: {
            'Content-Type': 'application/json',
            'X-RateLimit-Limit': String(limit),
            'X-RateLimit-Remaining': '0',
            'X-RateLimit-Reset': String(result.reset),
            'Retry-After': String(result.retryAfter),
          },
        }
      );
    }
    
    return null; // Allowed
  } catch (e) {
    // If rate limiter fails, allow the request (fail open)
    console.error('Rate limiter error:', e);
    return null;
  }
}

// Health check endpoint
app.get('/health', (c) => {
  const rateLimitEnabled = c.env.RATE_LIMIT_ENABLED === 'true';
  const rateLimit = parseInt(c.env.RATE_LIMIT_RPM || '10', 10);
  
  return c.json({ 
    status: 'ok', 
    service: 'a4f-anthropic-proxy',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
    rateLimit: rateLimitEnabled ? {
      enabled: true,
      requestsPerMinute: rateLimit,
    } : {
      enabled: false,
    },
  });
});

// Rate limit status endpoint
app.get('/rate-limit', async (c) => {
  const apiKey = c.req.header('x-api-key') || 
                 c.req.header('authorization')?.replace(/^Bearer\s+/i, '');

  if (!apiKey) {
    return c.json({ error: 'API key required to check rate limit status' }, 401);
  }

  if (c.env.RATE_LIMIT_ENABLED !== 'true' || !c.env.RATE_LIMITER) {
    return c.json({ 
      enabled: false,
      message: 'Rate limiting is not enabled',
    });
  }

  const limit = parseInt(c.env.RATE_LIMIT_RPM || '10', 10);
  
  // Hash API key
  const encoder = new TextEncoder();
  const data = encoder.encode(apiKey);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  
  const id = c.env.RATE_LIMITER.idFromName(hashHex.slice(0, 32));
  const stub = c.env.RATE_LIMITER.get(id);
  
  try {
    const response = await stub.fetch(`http://rate-limiter/status?limit=${limit}`);
    const result = await response.json() as Record<string, unknown>;
    return c.json({
      enabled: true,
      ...result,
    });
  } catch (e) {
    return c.json({ error: 'Failed to get rate limit status' }, 500);
  }
});

// Root endpoint - helpful for debugging
app.get('/', (c) => {
  return c.json({
    service: 'A4F Anthropic Proxy',
    description: 'Converts Anthropic v1/messages API to A4F OpenAI-compatible API',
    endpoints: {
      messages: 'POST /v1/messages',
      countTokens: 'POST /v1/messages/count_tokens',
      health: 'GET /health',
      rateLimit: 'GET /rate-limit',
    },
    documentation: 'https://github.com/your-repo/a4f-proxy',
  });
});

// Main messages endpoint
app.post('/v1/messages', async (c) => {
  // Extract API key from headers
  const apiKey = c.req.header('x-api-key') || 
                 c.req.header('authorization')?.replace(/^Bearer\s+/i, '');

  if (!apiKey) {
    return c.json(
      {
        type: 'error',
        error: {
          type: 'authentication_error',
          message: 'Missing API key. Provide via x-api-key header or Authorization: Bearer <key>',
        },
      },
      401
    );
  }

  // Check rate limit
  const rateLimitResponse = await checkRateLimit(c.env, apiKey);
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  // Get beta headers for logging (these features won't work through proxy)
  const betaHeader = c.req.header('anthropic-beta');

  let body: AnthropicRequest;
  try {
    body = await c.req.json();
  } catch (e) {
    return c.json(
      {
        type: 'error',
        error: {
          type: 'invalid_request_error',
          message: `Failed to parse request body: ${e instanceof Error ? e.message : String(e)}`,
        },
      },
      400
    );
  }

  // Validate required fields
  if (!body.model) {
    return c.json(
      {
        type: 'error',
        error: {
          type: 'invalid_request_error',
          message: 'Missing required field: model',
        },
      },
      400
    );
  }

  if (!body.max_tokens) {
    return c.json(
      {
        type: 'error',
        error: {
          type: 'invalid_request_error',
          message: 'Missing required field: max_tokens',
        },
      },
      400
    );
  }

  if (!body.messages || !Array.isArray(body.messages) || body.messages.length === 0) {
    return c.json(
      {
        type: 'error',
        error: {
          type: 'invalid_request_error',
          message: 'Missing or empty required field: messages',
        },
      },
      400
    );
  }

  // Validate model is Claude
  if (!body.model.toLowerCase().includes('claude')) {
    return c.json(
      {
        type: 'error',
        error: {
          type: 'invalid_request_error',
          message: `Model "${body.model}" is not a Claude model. Only Claude models are supported.`,
        },
      },
      400
    );
  }

  // Log beta features being used (for debugging)
  if (betaHeader) {
    console.log(`Beta features requested: ${betaHeader}`);
    console.log('Note: Advanced tool use features (tool_search, programmatic_tool_calling) require direct Anthropic API');
  }

  // Convert request to OpenAI format
  const openaiReq = convertRequest(body, c.env.A4F_PROVIDER_PREFIX);

  // Log requests in development
  console.log('=== Incoming Request ===');
  console.log(`Model: ${body.model}`);
  console.log(`Stream: ${body.stream}`);
  console.log(`Messages: ${body.messages.length}`);
  console.log(`Tools: ${body.tools?.length || 0}`);
  if (body.thinking) {
    console.log(`Extended Thinking: ${body.thinking.type}, budget: ${body.thinking.budget_tokens}`);
  }

  if (body.stream) {
    // Streaming response
    const generator = streamAndConvert(apiKey, openaiReq, body.model, c.env);
    return createStreamingResponse(generator);
  } else {
    // Non-streaming response
    try {
      const response = await fetch(`${c.env.A4F_BASE_URL}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`,
        },
        body: JSON.stringify(openaiReq),
      });

      if (!response.ok) {
        const errorText = await response.text();
        let errorMessage = errorText;
        
        // Try to parse error for better message
        try {
          const errorJson = JSON.parse(errorText);
          errorMessage = errorJson.error?.message || errorJson.message || errorText;
        } catch {
          // Keep original error text
        }
        
        console.error(`A4F API Error (${response.status}): ${errorMessage}`);
        
        return c.json(
          {
            type: 'error',
            error: {
              type: 'api_error',
              message: errorMessage,
            },
          },
          response.status as 400 | 401 | 403 | 404 | 429 | 500 | 502 | 503
        );
      }

      const openaiResponse = await response.json() as import('./types').OpenAIResponse;
      const anthropicResponse = convertResponse(openaiResponse, body.model);

      console.log('=== Response ===');
      console.log(`Stop reason: ${anthropicResponse.stop_reason}`);
      console.log(`Content blocks: ${anthropicResponse.content.length}`);
      console.log(`Usage: ${anthropicResponse.usage.input_tokens} in / ${anthropicResponse.usage.output_tokens} out`);

      return c.json(anthropicResponse);
    } catch (e) {
      console.error('Request error:', e);
      return c.json(
        {
          type: 'error',
          error: {
            type: 'api_error',
            message: e instanceof Error ? e.message : String(e),
          },
        },
        500
      );
    }
  }
});

// Token counting endpoint
app.post('/v1/messages/count_tokens', async (c) => {
  let body: {
    model?: string;
    system?: string | { type: string; text?: string; cache_control?: unknown }[];
    messages?: { role: string; content: string | { type: string; text?: string }[] }[];
    tools?: unknown[];
  };

  try {
    body = await c.req.json();
  } catch (e) {
    return c.json(
      {
        type: 'error',
        error: {
          type: 'invalid_request_error',
          message: `Failed to parse request body: ${e instanceof Error ? e.message : String(e)}`,
        },
      },
      400
    );
  }

  const inputTokens = await countTokensForRequest(body);

  console.log(`Token count for ${body.model || 'unknown model'}: ${inputTokens}`);

  return c.json({ input_tokens: inputTokens });
});

// Catch-all for unhandled routes
app.all('*', (c) => {
  const method = c.req.method;
  const path = c.req.path;
  
  console.log(`Unhandled request: ${method} ${path}`);
  
  // Provide helpful error message
  let suggestion = '';
  if (path === '/v1/messages' && method !== 'POST') {
    suggestion = ' Use POST method for this endpoint.';
  } else if (path.startsWith('/v1/') && !path.includes('messages')) {
    suggestion = ' This proxy only supports /v1/messages endpoint.';
  }
  
  return c.json(
    {
      type: 'error',
      error: {
        type: 'not_found',
        message: `Endpoint ${method} ${path} not found.${suggestion}`,
      },
    },
    404
  );
});

export default app;