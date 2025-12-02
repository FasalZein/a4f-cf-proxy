import { DurableObject } from 'cloudflare:workers';

// Extended Env interface for rate limiter
export interface RateLimiterEnv {
  A4F_BASE_URL: string;
  A4F_PROVIDER_PREFIX: string;
  RATE_LIMIT_RPM?: string;
  RATE_LIMIT_ENABLED?: string;
  RATE_LIMITER: DurableObjectNamespace<RateLimiter>;
}

/**
 * Durable Object for distributed rate limiting
 * Implements a sliding window rate limiter for A4F's 10 RPM limit
 */
export class RateLimiter extends DurableObject<RateLimiterEnv> {
  private requests: number[] = [];
  private readonly windowMs = 60000; // 1 minute window
  private limit: number = 10; // Default 10 RPM

  constructor(ctx: DurableObjectState, env: RateLimiterEnv) {
    super(ctx, env);
    
    // Load state from storage on initialization
    ctx.blockConcurrencyWhile(async () => {
      const stored = await ctx.storage.get<number[]>('requests');
      if (stored) {
        this.requests = stored;
      }
    });
  }

  /**
   * Check if a request can proceed, and if so, record it
   * Returns: { allowed: boolean, retryAfter?: number, remaining: number }
   */
  async checkLimit(limit?: number): Promise<{ 
    allowed: boolean; 
    retryAfter?: number; 
    remaining: number; 
    reset: number;
    waitTime?: number;
  }> {
    if (limit) {
      this.limit = limit;
    }

    const now = Date.now();
    const windowStart = now - this.windowMs;

    // Clean up old requests outside the window
    this.requests = this.requests.filter(ts => ts > windowStart);

    const remaining = Math.max(0, this.limit - this.requests.length);
    
    // Calculate when the oldest request will expire
    const oldestRequest = this.requests[0];
    const reset = oldestRequest 
      ? Math.ceil((oldestRequest + this.windowMs - now) / 1000)
      : 60;

    if (this.requests.length >= this.limit) {
      // Rate limited - calculate optimal wait time
      const retryAfter = Math.ceil((oldestRequest + this.windowMs - now) / 1000);
      
      return {
        allowed: false,
        retryAfter: Math.max(1, retryAfter),
        remaining: 0,
        reset: retryAfter,
        waitTime: Math.max(1000, oldestRequest + this.windowMs - now),
      };
    }

    // Allow the request and record it
    this.requests.push(now);
    
    // Persist state
    await this.ctx.storage.put('requests', this.requests);

    return {
      allowed: true,
      remaining: remaining - 1,
      reset,
    };
  }

  /**
   * Wait for rate limit to clear and then allow the request
   * This implements request queuing for maximum utilization
   */
  async waitAndCheck(limit?: number): Promise<{
    allowed: boolean;
    waited: number;
    remaining: number;
    reset: number;
  }> {
    const startTime = Date.now();
    let totalWait = 0;
    const maxWait = 120000; // Max 2 minutes wait

    while (totalWait < maxWait) {
      const result = await this.checkLimit(limit);
      
      if (result.allowed) {
        return {
          allowed: true,
          waited: Date.now() - startTime,
          remaining: result.remaining,
          reset: result.reset,
        };
      }

      // Wait for the calculated time
      const waitTime = Math.min(result.waitTime || 6000, maxWait - totalWait);
      await new Promise(resolve => setTimeout(resolve, waitTime));
      totalWait += waitTime;
    }

    // Timeout - still rate limited
    return {
      allowed: false,
      waited: totalWait,
      remaining: 0,
      reset: 60,
    };
  }

  /**
   * Get current rate limit status without consuming a request
   */
  async getStatus(limit?: number): Promise<{ 
    remaining: number; 
    reset: number; 
    limit: number;
    currentRequests: number;
  }> {
    if (limit) {
      this.limit = limit;
    }

    const now = Date.now();
    const windowStart = now - this.windowMs;

    // Clean up old requests
    this.requests = this.requests.filter(ts => ts > windowStart);

    const remaining = Math.max(0, this.limit - this.requests.length);
    const oldestRequest = this.requests[0];
    const reset = oldestRequest 
      ? Math.ceil((oldestRequest + this.windowMs - now) / 1000)
      : 60;

    return {
      remaining,
      reset,
      limit: this.limit,
      currentRequests: this.requests.length,
    };
  }

  /**
   * Handle HTTP requests to the Durable Object
   */
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const limitParam = url.searchParams.get('limit');
    const limit = limitParam ? parseInt(limitParam, 10) : undefined;

    if (url.pathname === '/check') {
      const result = await this.checkLimit(limit);
      return new Response(JSON.stringify(result), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/wait') {
      const result = await this.waitAndCheck(limit);
      return new Response(JSON.stringify(result), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/status') {
      const result = await this.getStatus(limit);
      return new Response(JSON.stringify(result), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response('Not found', { status: 404 });
  }
}