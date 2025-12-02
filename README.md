# A4F Anthropic Proxy - Cloudflare Workers

A Cloudflare Workers proxy that lets you use **A4F's API** with tools that expect the **Anthropic API** (like Roo Code, Cline, etc.).

## 🚀 Quick Start (5 minutes)

### Prerequisites
- [Node.js 18+](https://nodejs.org/) installed
- [Bun](https://bun.sh/) installed (recommended) or npm
- A [Cloudflare account](https://dash.cloudflare.com/sign-up) (free tier works!)
- Your A4F API key

### Step 1: Clone and Install

```bash
# Clone the repository
git clone https://github.com/FasalZein/a4f-cf-proxy.git
cd a4f-cf-proxy

# Install dependencies
bun install
# or: npm install
```

### Step 2: Login to Cloudflare

```bash
npx wrangler login
```

This opens a browser window. Click "Allow" to authorize.

### Step 3: Deploy

```bash
bun run deploy
# or: npm run deploy
```

You'll see output like:
```
Uploaded a4f-anthropic-proxy
Deployed a4f-anthropic-proxy triggers
  https://a4f-anthropic-proxy.YOUR-SUBDOMAIN.workers.dev
```

**Copy that URL** - you'll need it for Roo Code!

### Step 4: Configure Roo Code

1. Open **VS Code** → **Roo Code Extension**
2. Go to **Settings** → **Providers**
3. Click **+** to create a new Configuration Profile
4. Configure:

| Setting | Value |
|---------|-------|
| **API Provider** | `Anthropic` |
| **API Key** | Your A4F API key (e.g., `ddc-a4f-xxxxx`) |
| **Use custom base URL** | ✅ Checked |
| **Custom Base URL** | `https://a4f-anthropic-proxy.YOUR-SUBDOMAIN.workers.dev` |
| **Model** | `claude-sonnet-4-20250514` |

5. Click **Save** and select this profile!

> ⚠️ **Important**:
> - Use the **base URL only** - don't add `/v1/messages` at the end!
> - ✅ Correct: `https://a4f-anthropic-proxy.xxx.workers.dev`
> - ❌ Wrong: `https://a4f-anthropic-proxy.xxx.workers.dev/v1/messages`

### Step 5: Test It!

In Roo Code, try asking: "What is 2 + 2?"

If you get a response, it's working! 🎉

---

## 📖 Detailed Setup Guide

### What This Does

```
┌─────────────┐     Anthropic API      ┌─────────────────┐     OpenAI API      ┌───────────┐
│  Roo Code   │ ───────────────────►   │  Your Worker    │ ──────────────────► │   A4F     │
│  (Client)   │     v1/messages        │  (Cloudflare)   │   chat/completions  │   API     │
└─────────────┘                        └─────────────────┘                     └───────────┘
```

Roo Code speaks "Anthropic API". A4F speaks "OpenAI API". This proxy translates between them.

### Custom Domain Setup (Optional)

Want to use your own domain (like `api.yourdomain.com`) instead of `workers.dev`?

#### Prerequisites
- Your domain must be added to Cloudflare (using Cloudflare DNS)
- You need a Cloudflare account with the domain configured

#### Step-by-Step

1. **Add your domain to Cloudflare** (if not already):
   - Go to [Cloudflare Dashboard](https://dash.cloudflare.com)
   - Click "Add a Site" and follow the instructions
   - Update your domain's nameservers to Cloudflare's

2. **Edit `wrangler.toml`**:
   
   Find this section and update it:
   ```toml
   # Custom domain configuration
   routes = [
     { pattern = "api.yourdomain.com/*", zone_name = "yourdomain.com" }
   ]
   ```
   
   Replace:
   - `api.yourdomain.com` → your subdomain (e.g., `claude-api.mysite.com`)
   - `yourdomain.com` → your root domain (e.g., `mysite.com`)

3. **Redeploy**:
   ```bash
   bun run deploy
   ```

4. **Update Roo Code** to use your custom domain:
   - Custom Base URL: `https://api.yourdomain.com`

#### Example Configuration

If your domain is `mysite.com` and you want to use `claude.mysite.com`:

```toml
routes = [
  { pattern = "claude.mysite.com/*", zone_name = "mysite.com" }
]
```

Then in Roo Code, set Custom Base URL to: `https://claude.mysite.com`

> 💡 **Tip**: Custom domains look more professional and are easier to remember!

### Rate Limiting

A4F has a rate limit of **10 requests per minute**. This proxy enforces that limit to prevent errors.

Check your rate limit status:
```bash
curl https://YOUR-WORKER-URL/rate-limit -H "x-api-key: YOUR_A4F_KEY"
```

### Available Models

Use these model names in Roo Code:
- `claude-sonnet-4-20250514` (recommended)
- `claude-opus-4-5-20251101`
- `claude-3-5-sonnet-20241022`
- `claude-3-haiku-20240307`

**Important**: Don't add `provider-7/` prefix - the proxy adds it automatically!

---

## 🛠️ Development

### Local Testing

```bash
# Start local dev server
bun run dev

# Test it
curl http://localhost:4242/health
```

### Run Tests

```bash
bun test
```

### View Logs

```bash
bun run tail
```

### Project Structure

```
a4f-cf-proxy/
├── src/
│   ├── index.ts        # Main app and routes
│   ├── converter.ts    # Anthropic ↔ OpenAI conversion
│   ├── streaming.ts    # SSE streaming handler
│   ├── tokenizer.ts    # Token counting
│   ├── rate-limiter.ts # Rate limiting (Durable Object)
│   └── types.ts        # TypeScript types
├── tests/
│   └── tokenizer.test.ts
├── wrangler.toml       # Cloudflare config
└── package.json
```

---

## ❓ Troubleshooting

### "Error 1102: Worker exceeded resource limits"
This was fixed! If you see this, make sure you have the latest code and redeploy.

### "Rate limit exceeded"
Wait 60 seconds and try again. A4F allows 10 requests per minute.

### "Model not found"
Make sure your model name contains "claude" and is available on A4F.

### "Authentication error"
Check that your A4F API key is correct and has credits.

### Tool calls not working
This is a known issue with A4F. The proxy correctly sends tool results, but A4F may not process them. Contact A4F support.

### Claude Code not working
Currently only works with **Roo Code**. Claude Code has different requirements.

---

## 🔧 Configuration

Edit `wrangler.toml` to customize:

```toml
[vars]
# A4F API endpoint
A4F_BASE_URL = "https://api.a4f.co/v1"

# Model prefix (don't change unless A4F changes)
A4F_PROVIDER_PREFIX = "provider-7"

# Rate limit (requests per minute)
RATE_LIMIT_RPM = "10"

# Enable/disable rate limiting
RATE_LIMIT_ENABLED = "true"
```

---

## 📊 API Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/v1/messages` | POST | Main chat endpoint (Anthropic format) |
| `/v1/messages/count_tokens` | POST | Count tokens in a request |
| `/health` | GET | Health check |
| `/rate-limit` | GET | Check rate limit status |

---

## 🤝 Contributing

1. Fork the repo
2. Create a branch: `git checkout -b my-feature`
3. Make changes and test: `bun test`
4. Deploy to your worker: `bun run deploy`
5. Submit a PR!

---

## 📝 License

ISC

---

## 🙏 Credits

Built for the A4F community to use Claude models with Roo Code and other Anthropic-compatible tools.