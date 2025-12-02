// Anthropic API Types

// Cache control for prompt caching
export interface CacheControl {
  type: 'ephemeral';
  ttl?: '5m' | '1h';
}

export interface AnthropicMessage {
  role: 'user' | 'assistant';
  content: string | AnthropicContentBlock[];
}

export interface AnthropicContentBlock {
  type: 'text' | 'image' | 'tool_use' | 'tool_result' | 'thinking';
  text?: string;
  // Thinking block fields
  thinking?: string;
  signature?: string;
  // Image fields
  source?: {
    type: 'base64' | 'url';
    media_type?: string;
    data?: string;
    url?: string;
  };
  // Tool use fields
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
  // Tool result fields
  tool_use_id?: string;
  content?: string | AnthropicContentBlock[];
  is_error?: boolean;
  // Cache control
  cache_control?: CacheControl;
}

// Standard tool definition
export interface AnthropicTool {
  name: string;
  description?: string;
  input_schema: Record<string, unknown>;
  // Advanced tool use features (beta)
  cache_control?: CacheControl;
  input_examples?: Record<string, unknown>[];
  defer_loading?: boolean;
  allowed_callers?: string[];
}

// Beta tool types (bash, text_editor, computer)
export interface AnthropicBetaTool {
  type: string; // e.g., 'bash_20250124', 'text_editor_20250124', 'computer_20250124'
  name: string;
  cache_control?: CacheControl;
  // Computer tool specific
  display_width_px?: number;
  display_height_px?: number;
  display_number?: number;
}

export interface AnthropicToolChoice {
  type: 'auto' | 'any' | 'none' | 'tool';
  name?: string;
  disable_parallel_tool_use?: boolean;
}

// Extended thinking configuration
export interface ThinkingConfig {
  type: 'enabled' | 'disabled';
  budget_tokens?: number;
}

// System prompt can be string or array of text blocks with cache control
export type SystemPrompt = string | Array<{
  type: 'text';
  text: string;
  cache_control?: CacheControl;
}>;

export interface AnthropicRequest {
  model: string;
  messages: AnthropicMessage[];
  system?: SystemPrompt;
  max_tokens: number;
  stream?: boolean;
  temperature?: number;
  top_p?: number;
  top_k?: number;
  stop_sequences?: string[];
  tools?: (AnthropicTool | AnthropicBetaTool)[];
  tool_choice?: AnthropicToolChoice;
  // Extended thinking (beta)
  thinking?: ThinkingConfig;
  metadata?: {
    user_id?: string;
  };
}

export interface AnthropicResponse {
  id: string;
  type: 'message';
  role: 'assistant';
  content: AnthropicContentBlock[];
  model: string;
  stop_reason: 'end_turn' | 'max_tokens' | 'stop_sequence' | 'tool_use' | null;
  stop_sequence: string | null;
  usage: {
    input_tokens: number;
    output_tokens: number;
    cache_creation_input_tokens?: number;
    cache_read_input_tokens?: number;
  };
}

// OpenAI API Types (for A4F)
export interface OpenAIMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | OpenAIContentPart[] | null;
  tool_calls?: OpenAIToolCall[];
  tool_call_id?: string;
}

export interface OpenAIContentPart {
  type: 'text' | 'image_url';
  text?: string;
  image_url?: {
    url: string;
    detail?: 'auto' | 'low' | 'high';
  };
}

export interface OpenAIToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export interface OpenAITool {
  type: 'function';
  function: {
    name: string;
    description?: string;
    parameters: Record<string, unknown>;
  };
}

export interface OpenAIRequest {
  model: string;
  messages: OpenAIMessage[];
  max_tokens?: number;
  stream?: boolean;
  stream_options?: {
    include_usage?: boolean;
  };
  temperature?: number;
  top_p?: number;
  stop?: string[];
  tools?: OpenAITool[];
  tool_choice?: string | { type: 'function'; function: { name: string } };
  user?: string;
  // Pass through for potential A4F support
  thinking?: ThinkingConfig;
}

export interface OpenAIResponse {
  id: string;
  object: string;
  created: number;
  model: string;
  choices: {
    index: number;
    message: {
      role: string;
      content: string | null;
      tool_calls?: OpenAIToolCall[];
    };
    finish_reason: string;
  }[];
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
}

export interface OpenAIStreamChunk {
  id: string;
  object: string;
  created: number;
  model: string;
  choices: {
    index: number;
    delta: {
      role?: string;
      content?: string;
      tool_calls?: Array<{
        index?: number;
        id?: string;
        type?: string;
        function?: {
          name?: string;
          arguments?: string;
        };
      }>;
    };
    finish_reason: string | null;
  }[];
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
}

// Environment bindings
export interface Env {
  A4F_BASE_URL: string;
  A4F_PROVIDER_PREFIX: string;
  // Rate limiting
  RATE_LIMIT_RPM?: string;
  RATE_LIMIT_ENABLED?: string;
  RATE_LIMITER?: DurableObjectNamespace;
}