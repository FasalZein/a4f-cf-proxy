import { describe, test, expect } from 'bun:test';
import { getEncoding } from 'js-tiktoken';

// Get the actual tiktoken encoder for comparison
const encoder = getEncoding('cl100k_base');

// Our estimation function (same as in src/tokenizer.ts)
function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

// Accurate token count using tiktoken
function accurateTokenCount(text: string): number {
  return encoder.encode(text).length;
}

describe('Token Counting Accuracy', () => {
  
  test('Short text - "Hello, how are you today?"', () => {
    const text = 'Hello, how are you today?';
    const accurate = accurateTokenCount(text);
    const estimated = estimateTokens(text);
    
    console.log(`Text: "${text}"`);
    console.log(`Accurate: ${accurate}, Estimated: ${estimated}, Diff: ${Math.abs(accurate - estimated)}`);
    
    expect(accurate).toBe(7); // tiktoken gives 7 tokens
  });

  test('Medium text - Lorem ipsum paragraph', () => {
    const text = `Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.`;
    const accurate = accurateTokenCount(text);
    const estimated = estimateTokens(text);
    
    console.log(`\nLorem ipsum paragraph:`);
    console.log(`Length: ${text.length} chars`);
    console.log(`Accurate: ${accurate}, Estimated: ${estimated}`);
    console.log(`Ratio: ${(text.length / accurate).toFixed(2)} chars/token`);
    console.log(`Error: ${((Math.abs(accurate - estimated) / accurate) * 100).toFixed(1)}%`);
    
    expect(accurate).toBeGreaterThan(0);
  });

  test('Long text - Multiple paragraphs', () => {
    const text = `
The quick brown fox jumps over the lazy dog. This is a classic pangram that contains every letter of the English alphabet at least once. It has been used for typing practice and font demonstrations for many years.

In the world of artificial intelligence, large language models have revolutionized how we interact with computers. These models, trained on vast amounts of text data, can generate human-like responses, translate languages, write code, and perform many other tasks that were once thought to be exclusively human capabilities.

Cloudflare Workers provide a serverless execution environment that allows developers to create entirely new applications or augment existing ones without configuring or maintaining infrastructure. Workers run on Cloudflare's global network in over 300 cities around the world, offering low latency and high availability.

Token counting is an essential part of working with language models. Each model has a maximum context length measured in tokens, and understanding how text is tokenized helps developers optimize their applications for cost and performance.
    `.trim();
    
    const accurate = accurateTokenCount(text);
    const estimated = estimateTokens(text);
    
    console.log(`\nLong text (multiple paragraphs):`);
    console.log(`Length: ${text.length} chars`);
    console.log(`Accurate: ${accurate}, Estimated: ${estimated}`);
    console.log(`Ratio: ${(text.length / accurate).toFixed(2)} chars/token`);
    console.log(`Error: ${((Math.abs(accurate - estimated) / accurate) * 100).toFixed(1)}%`);
    
    expect(accurate).toBeGreaterThan(0);
  });

  test('Code text - TypeScript function', () => {
    const text = `
export async function handleRequest(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  
  if (path === '/health') {
    return new Response(JSON.stringify({ status: 'ok' }), {
      headers: { 'Content-Type': 'application/json' }
    });
  }
  
  if (request.method === 'POST' && path === '/v1/messages') {
    const body = await request.json();
    const response = await processMessage(body);
    return new Response(JSON.stringify(response), {
      headers: { 'Content-Type': 'application/json' }
    });
  }
  
  return new Response('Not Found', { status: 404 });
}
    `.trim();
    
    const accurate = accurateTokenCount(text);
    const estimated = estimateTokens(text);
    
    console.log(`\nCode (TypeScript):`);
    console.log(`Length: ${text.length} chars`);
    console.log(`Accurate: ${accurate}, Estimated: ${estimated}`);
    console.log(`Ratio: ${(text.length / accurate).toFixed(2)} chars/token`);
    console.log(`Error: ${((Math.abs(accurate - estimated) / accurate) * 100).toFixed(1)}%`);
    
    expect(accurate).toBeGreaterThan(0);
  });

  test('JSON text - API request body', () => {
    const text = JSON.stringify({
      model: 'claude-sonnet-4-20250514',
      max_tokens: 4096,
      messages: [
        { role: 'user', content: 'What is the weather like today in San Francisco?' },
        { role: 'assistant', content: 'I don\'t have access to real-time weather data. However, I can help you find weather information.' },
        { role: 'user', content: 'Can you use a tool to check?' }
      ],
      tools: [
        {
          name: 'get_weather',
          description: 'Get the current weather for a location',
          input_schema: {
            type: 'object',
            properties: {
              location: { type: 'string', description: 'City name' },
              units: { type: 'string', enum: ['celsius', 'fahrenheit'] }
            },
            required: ['location']
          }
        }
      ]
    }, null, 2);
    
    const accurate = accurateTokenCount(text);
    const estimated = estimateTokens(text);
    
    console.log(`\nJSON (API request):`);
    console.log(`Length: ${text.length} chars`);
    console.log(`Accurate: ${accurate}, Estimated: ${estimated}`);
    console.log(`Ratio: ${(text.length / accurate).toFixed(2)} chars/token`);
    console.log(`Error: ${((Math.abs(accurate - estimated) / accurate) * 100).toFixed(1)}%`);
    
    expect(accurate).toBeGreaterThan(0);
  });

  test('Very long text - 10KB of content', () => {
    // Generate a large text by repeating paragraphs
    const paragraph = `The development of artificial intelligence has been one of the most significant technological advances of the 21st century. From natural language processing to computer vision, AI systems are now capable of performing tasks that were once thought to be exclusively within the domain of human intelligence. `;
    const text = paragraph.repeat(40); // ~10KB
    
    const accurate = accurateTokenCount(text);
    const estimated = estimateTokens(text);
    
    console.log(`\nVery long text (~10KB):`);
    console.log(`Length: ${text.length} chars`);
    console.log(`Accurate: ${accurate}, Estimated: ${estimated}`);
    console.log(`Ratio: ${(text.length / accurate).toFixed(2)} chars/token`);
    console.log(`Error: ${((Math.abs(accurate - estimated) / accurate) * 100).toFixed(1)}%`);
    
    expect(accurate).toBeGreaterThan(0);
  });

  test('Summary: Average chars per token across all tests', () => {
    const testCases = [
      'Hello, how are you today?',
      'The quick brown fox jumps over the lazy dog.',
      'Lorem ipsum dolor sit amet, consectetur adipiscing elit.',
      'function handleRequest(req) { return new Response("OK"); }',
      '{"model": "claude", "messages": [{"role": "user", "content": "Hi"}]}',
      'Cloudflare Workers provide a serverless execution environment.',
    ];
    
    let totalChars = 0;
    let totalTokens = 0;
    
    console.log('\n=== Summary ===');
    console.log('Text | Chars | Tokens | Ratio');
    console.log('-----|-------|--------|------');
    
    for (const text of testCases) {
      const tokens = accurateTokenCount(text);
      totalChars += text.length;
      totalTokens += tokens;
      console.log(`${text.slice(0, 30)}... | ${text.length} | ${tokens} | ${(text.length / tokens).toFixed(2)}`);
    }
    
    const avgRatio = totalChars / totalTokens;
    console.log(`\nAverage chars per token: ${avgRatio.toFixed(2)}`);
    console.log(`Recommended divisor for estimation: ${Math.round(avgRatio)}`);
    
    // The average should be around 4 chars per token for English text
    expect(avgRatio).toBeGreaterThan(3);
    expect(avgRatio).toBeLessThan(5);
  });

  test('Agentic coding scenario - Full context', () => {
    // Simulate a realistic Roo Code / Cline context
    const systemPrompt = `You are Roo, a highly skilled software engineer with extensive knowledge in many programming languages, frameworks, design patterns, and best practices.

====

TOOL USE

You have access to a set of tools that are executed upon the user's approval. You must use exactly one tool per message, and every assistant message must include a tool call.

# Tools

## read_file
Description: Request to read the contents of a file.
Parameters:
- path: (required) The path of the file to read

## write_to_file
Description: Request to write content to a file.
Parameters:
- path: (required) The path of the file to write to
- content: (required) The content to write to the file

## execute_command
Description: Request to execute a CLI command.
Parameters:
- command: (required) The CLI command to execute

====

RULES

- Always use tools to accomplish tasks
- Wait for user confirmation after each tool use
- Be direct and technical in responses`;

    const codeFile = `
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { Env, AnthropicRequest } from './types';
import { convertRequest, convertResponse } from './converter';
import { countTokensForRequest } from './tokenizer';
import { streamAndConvert, createStreamingResponse } from './streaming';

export { RateLimiter } from './rate-limiter';

const app = new Hono<{ Bindings: Env }>();

app.use('*', cors({
  origin: '*',
  allowMethods: ['GET', 'POST', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'Authorization', 'x-api-key'],
}));

app.get('/health', (c) => {
  return c.json({ status: 'ok', service: 'a4f-anthropic-proxy' });
});

app.post('/v1/messages', async (c) => {
  const apiKey = c.req.header('x-api-key');
  if (!apiKey) {
    return c.json({ error: 'Missing API key' }, 401);
  }

  const body: AnthropicRequest = await c.req.json();
  const openaiReq = convertRequest(body, c.env.A4F_PROVIDER_PREFIX);

  if (body.stream) {
    const generator = streamAndConvert(apiKey, openaiReq, body.model, c.env);
    return createStreamingResponse(generator);
  }

  const response = await fetch(\`\${c.env.A4F_BASE_URL}/chat/completions\`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': \`Bearer \${apiKey}\`,
    },
    body: JSON.stringify(openaiReq),
  });

  const openaiResponse = await response.json();
  return c.json(convertResponse(openaiResponse, body.model));
});

export default app;
`.trim();

    const toolDefinitions = JSON.stringify([
      {
        name: 'read_file',
        description: 'Request to read the contents of a file',
        input_schema: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'The path of the file to read' }
          },
          required: ['path']
        }
      },
      {
        name: 'write_to_file',
        description: 'Request to write content to a file',
        input_schema: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'The path of the file to write to' },
            content: { type: 'string', description: 'The content to write' }
          },
          required: ['path', 'content']
        }
      },
      {
        name: 'execute_command',
        description: 'Request to execute a CLI command',
        input_schema: {
          type: 'object',
          properties: {
            command: { type: 'string', description: 'The CLI command to execute' }
          },
          required: ['command']
        }
      },
      {
        name: 'search_files',
        description: 'Search for files matching a pattern',
        input_schema: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'Directory to search in' },
            regex: { type: 'string', description: 'Regex pattern to match' }
          },
          required: ['path', 'regex']
        }
      }
    ]);

    const conversationHistory = [
      { role: 'user', content: 'Can you help me fix the bug in the authentication middleware?' },
      { role: 'assistant', content: 'I\'ll help you fix the authentication middleware. Let me first read the current implementation.', tool_use: { name: 'read_file', input: { path: 'src/middleware/auth.ts' } } },
      { role: 'user', content: '[Tool result: File contents of auth.ts - 150 lines of code...]' },
      { role: 'assistant', content: 'I see the issue. The token validation is not checking for expiration. Let me fix that.' },
      { role: 'user', content: 'Yes, please fix it.' },
    ];

    // Calculate total tokens
    const systemTokens = accurateTokenCount(systemPrompt);
    const codeTokens = accurateTokenCount(codeFile);
    const toolTokens = accurateTokenCount(toolDefinitions);
    const conversationTokens = conversationHistory.reduce((sum, msg) => {
      return sum + accurateTokenCount(typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content));
    }, 0);

    const totalAccurate = systemTokens + codeTokens + toolTokens + conversationTokens;
    
    // Estimation
    const totalEstimated = estimateTokens(systemPrompt) + estimateTokens(codeFile) +
                          estimateTokens(toolDefinitions) +
                          conversationHistory.reduce((sum, msg) => sum + estimateTokens(typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content)), 0);

    console.log('\n=== Agentic Coding Scenario ===');
    console.log(`System prompt: ${systemTokens} tokens`);
    console.log(`Code file: ${codeTokens} tokens`);
    console.log(`Tool definitions: ${toolTokens} tokens`);
    console.log(`Conversation: ${conversationTokens} tokens`);
    console.log(`\nTotal Accurate: ${totalAccurate} tokens`);
    console.log(`Total Estimated: ${totalEstimated} tokens`);
    console.log(`Error: ${((Math.abs(totalAccurate - totalEstimated) / totalAccurate) * 100).toFixed(1)}%`);

    // For agentic coding, the mix of code/JSON/prose should average out
    expect(totalAccurate).toBeGreaterThan(500);
  });

  test('Real-world: Large codebase context', () => {
    // Simulate reading multiple files in a codebase
    const files = [
      { name: 'index.ts', content: 'import { Hono } from "hono";\nconst app = new Hono();\napp.get("/", (c) => c.text("Hello"));\nexport default app;' },
      { name: 'types.ts', content: 'export interface User { id: string; name: string; email: string; }\nexport interface Request { method: string; path: string; body: unknown; }' },
      { name: 'utils.ts', content: 'export function formatDate(d: Date): string { return d.toISOString(); }\nexport function parseJSON(s: string): unknown { return JSON.parse(s); }' },
    ];

    const fileList = files.map(f => `### ${f.name}\n\`\`\`typescript\n${f.content}\n\`\`\``).join('\n\n');
    
    const accurate = accurateTokenCount(fileList);
    const estimated = estimateTokens(fileList);

    console.log('\n=== Multiple Code Files ===');
    console.log(`Total chars: ${fileList.length}`);
    console.log(`Accurate: ${accurate} tokens`);
    console.log(`Estimated: ${estimated} tokens`);
    console.log(`Error: ${((Math.abs(accurate - estimated) / accurate) * 100).toFixed(1)}%`);

    expect(accurate).toBeGreaterThan(0);
  });
});