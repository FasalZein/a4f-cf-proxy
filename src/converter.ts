import type {
  AnthropicMessage,
  AnthropicContentBlock,
  AnthropicRequest,
  AnthropicTool,
  AnthropicBetaTool,
  AnthropicToolChoice,
  AnthropicResponse,
  OpenAIMessage,
  OpenAIRequest,
  OpenAIResponse,
  OpenAITool,
  OpenAIContentPart,
  SystemPrompt,
} from './types';

/**
 * Generate a unique message ID in Anthropic format
 */
export function generateMessageId(): string {
  return `msg_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`;
}

/**
 * Generate a unique tool use ID in Anthropic format
 */
export function generateToolUseId(): string {
  return `toolu_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`;
}

/**
 * Convert content blocks to plain string
 */
function contentToString(content: string | AnthropicContentBlock[]): string {
  if (typeof content === 'string') return content;
  return content
    .filter((b) => b.type === 'text')
    .map((b) => b.text || '')
    .join('');
}

/**
 * Convert Anthropic system prompt to string
 */
function convertSystemPrompt(system?: SystemPrompt): string | undefined {
  if (!system) return undefined;
  if (typeof system === 'string') return system;
  
  // Array of text blocks with optional cache_control
  return system
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('\n');
}

/**
 * Convert Anthropic messages to OpenAI format
 */
function convertMessages(
  messages: AnthropicMessage[],
  system?: SystemPrompt
): OpenAIMessage[] {
  const result: OpenAIMessage[] = [];

  // Handle system prompt
  const systemText = convertSystemPrompt(system);
  if (systemText) {
    result.push({ role: 'system', content: systemText });
  }

  for (const msg of messages) {
    const { role, content } = msg;

    if (typeof content === 'string') {
      result.push({ role, content });
      continue;
    }

    // Handle content blocks
    const toolUse = content.filter((b) => b.type === 'tool_use');
    const toolResult = content.filter((b) => b.type === 'tool_result');
    const textBlocks = content.filter((b) => b.type === 'text');
    const imageBlocks = content.filter((b) => b.type === 'image');
    const thinkingBlocks = content.filter((b) => b.type === 'thinking');

    // Handle thinking blocks (extended thinking) - convert to text for now
    if (thinkingBlocks.length > 0 && role === 'assistant') {
      // Include thinking as part of the response if present
      const thinkingText = thinkingBlocks
        .map((b) => b.thinking || '')
        .filter(Boolean)
        .join('\n');
      if (thinkingText) {
        // Prepend thinking to text content
        const mainText = textBlocks.map((b) => b.text || '').join('');
        result.push({
          role: 'assistant',
          content: mainText, // Don't include thinking in forwarded request
        });
        continue;
      }
    }

    if (toolUse.length > 0 && role === 'assistant') {
      // Convert tool_use to tool_calls
      const toolCalls = toolUse.map((b) => ({
        id: b.id || generateToolUseId(),
        type: 'function' as const,
        function: {
          name: b.name || '',
          arguments: JSON.stringify(b.input || {}),
        },
      }));

      result.push({
        role: 'assistant',
        content: textBlocks.length > 0 ? textBlocks.map((b) => b.text || '').join('') : null,
        tool_calls: toolCalls,
      });
    } else if (toolResult.length > 0) {
      // Convert tool_result to tool messages
      for (const b of toolResult) {
        const resultContent = b.content;
        let contentStr: string;
        
        if (typeof resultContent === 'string') {
          contentStr = resultContent;
        } else if (Array.isArray(resultContent)) {
          contentStr = contentToString(resultContent);
        } else {
          contentStr = '';
        }
        
        // Handle error results
        if (b.is_error) {
          contentStr = `Error: ${contentStr}`;
        }
        
        result.push({
          role: 'tool',
          content: contentStr,
          tool_call_id: b.tool_use_id || '',
        });
      }
    } else if (imageBlocks.length > 0 || textBlocks.length > 0) {
      // Handle multimodal content
      const parts: OpenAIContentPart[] = [];

      for (const b of content) {
        if (b.type === 'text' && b.text) {
          parts.push({ type: 'text', text: b.text });
        } else if (b.type === 'image' && b.source) {
          // Handle both base64 and URL sources
          let imageUrl: string;
          if (b.source.type === 'url' && b.source.url) {
            imageUrl = b.source.url;
          } else if (b.source.type === 'base64' && b.source.data) {
            imageUrl = `data:${b.source.media_type || 'image/png'};base64,${b.source.data}`;
          } else {
            continue; // Skip invalid image
          }
          
          parts.push({
            type: 'image_url',
            image_url: { url: imageUrl },
          });
        }
      }

      // Simplify if only one text part
      if (parts.length === 1 && parts[0].type === 'text') {
        result.push({ role, content: parts[0].text! });
      } else if (parts.length > 0) {
        result.push({ role, content: parts });
      }
    }
  }

  return result;
}

/**
 * Check if a tool is a standard tool (not a beta tool)
 */
function isStandardTool(tool: AnthropicTool | AnthropicBetaTool): tool is AnthropicTool {
  return 'input_schema' in tool;
}

/**
 * Convert Anthropic tools to OpenAI format
 * Note: Beta tools (bash, text_editor, computer) are Anthropic-specific and cannot be converted
 */
function convertTools(tools?: (AnthropicTool | AnthropicBetaTool)[]): OpenAITool[] | undefined {
  if (!tools || tools.length === 0) return undefined;

  // Filter to only standard tools that can be converted
  const standardTools = tools.filter(isStandardTool);
  
  if (standardTools.length === 0) return undefined;

  return standardTools.map((t) => ({
    type: 'function' as const,
    function: {
      name: t.name,
      description: t.description,
      parameters: t.input_schema,
    },
  }));
}

/**
 * Convert Anthropic tool_choice to OpenAI format
 */
function convertToolChoice(
  choice?: AnthropicToolChoice
): string | { type: 'function'; function: { name: string } } | undefined {
  if (!choice) return undefined;

  switch (choice.type) {
    case 'auto':
      return 'auto';
    case 'any':
      return 'required';
    case 'none':
      return 'none';
    case 'tool':
      return { type: 'function', function: { name: choice.name || '' } };
    default:
      return 'auto';
  }
}

/**
 * Convert Anthropic request to OpenAI format
 */
export function convertRequest(req: AnthropicRequest, providerPrefix: string): OpenAIRequest {
  const openaiReq: OpenAIRequest = {
    model: `${providerPrefix}/${req.model}`,
    messages: convertMessages(req.messages, req.system),
    max_tokens: req.max_tokens,
    stream: req.stream || false,
  };

  if (req.stream) {
    openaiReq.stream_options = { include_usage: true };
  }

  if (req.temperature !== undefined) {
    openaiReq.temperature = req.temperature;
  }

  if (req.top_p !== undefined) {
    openaiReq.top_p = req.top_p;
  }

  if (req.stop_sequences) {
    openaiReq.stop = req.stop_sequences;
  }

  if (req.tools) {
    const convertedTools = convertTools(req.tools);
    if (convertedTools) {
      openaiReq.tools = convertedTools;
    }
  }

  if (req.tool_choice) {
    openaiReq.tool_choice = convertToolChoice(req.tool_choice);
  }

  if (req.metadata?.user_id) {
    openaiReq.user = req.metadata.user_id;
  }

  // Pass through extended thinking if A4F supports it
  if (req.thinking) {
    openaiReq.thinking = req.thinking;
  }

  return openaiReq;
}

/**
 * Convert OpenAI response to Anthropic format
 */
export function convertResponse(res: OpenAIResponse, model: string): AnthropicResponse {
  const choice = res.choices[0];
  const msg = choice?.message;
  const content: AnthropicContentBlock[] = [];

  if (msg?.content) {
    content.push({ type: 'text', text: msg.content });
  }

  if (msg?.tool_calls) {
    for (const tc of msg.tool_calls) {
      let input: Record<string, unknown> = {};
      try {
        input = JSON.parse(tc.function.arguments || '{}');
      } catch {
        // Keep empty object on parse error
      }
      content.push({
        type: 'tool_use',
        id: tc.id,
        name: tc.function.name,
        input,
      });
    }
  }

  const finishReason = choice?.finish_reason || '';
  let stopReason: AnthropicResponse['stop_reason'] = 'end_turn';

  if (finishReason === 'stop') {
    stopReason = 'end_turn';
  } else if (finishReason === 'length') {
    stopReason = 'max_tokens';
  } else if (finishReason === 'tool_calls') {
    stopReason = 'tool_use';
  }

  return {
    id: generateMessageId(),
    type: 'message',
    role: 'assistant',
    content,
    model,
    stop_reason: stopReason,
    stop_sequence: null,
    usage: {
      input_tokens: res.usage?.prompt_tokens || 0,
      output_tokens: res.usage?.completion_tokens || 0,
    },
  };
}