# Noor AI backend setup

This folder contains a small Node.js server that powers the **Ask Noor AI** assistant with a backend-held API key.

GitHub Pages can host your static files, but it **cannot run the Node server**. So the recommended setup is:

- **Static website:** GitHub Pages / `nooralhuda.co.uk`
- **AI API:** Render (or Railway / Fly.io / VPS)

## 1. Get a free API key (Groq)

1. Go to <https://console.groq.com/keys>.
2. Create an account and generate an API key.
3. Copy the key somewhere safe.

Do **not** put this key in GitHub. It stays on the backend only.

## 2. Deploy the backend on Render

1. Push this folder to GitHub.
2. Go to <https://dashboard.render.com/>.
3. Click **New + Web Service**.
4. Connect your GitHub repository.
5. Use these settings:
   - Runtime: `Node`
   - Build command: `npm install`
   - Start command: `npm start`
   - Plan: `Free`
6. Add an environment variable:
   - Key: `GROQ_API_KEY`
   - Value: your key from Groq
7. Click **Create Web Service**.
8. When it is live, copy the URL, for example:
   ```text
   https://noor-ai.onrender.com
   ```

A `render.yaml` file is included, so Render may detect the service automatically.

## 3. Point your GitHub site to the backend

Edit `js/ai-config.js`:

```js
window.NOOR_AI_ENDPOINT = 'https://noor-ai.onrender.com';
```

Commit and push that change. Now the Quran reader will call:

```text
https://noor-ai.onrender.com/api/chat
```

The backend adds `/api/chat` automatically, so you can also write the full path if you prefer.

## 4. Run locally

If you want to test on your computer:

1. Copy `.env.example` to `.env`.
2. Put your key in `.env`:
   ```env
   GROQ_API_KEY=your_actual_key_here
   ```
3. Run:
   ```bash
   npm start
   ```
4. Open:
   ```text
   http://localhost:3000/quran/index.html
   ```
5. Check:
   ```text
   http://localhost:3000/api/health
   ```

`aiConfigured: true` means the key is loaded.

## Notes

- Default model: `openai/gpt-oss-20b` (current free Groq chat model).
- Override with `GROQ_MODEL` in `.env` or as a Render environment variable if needed.
- `POST /api/chat` accepts either `{ "message": "..." }` or `{ "messages": [{ "role": "user", "content": "..." }] }`.
- The server adds a respectful Noor Al Huda system prompt.
- Free Render services can sleep when inactive; the first request may take a few seconds.
- Never commit `.env`.
