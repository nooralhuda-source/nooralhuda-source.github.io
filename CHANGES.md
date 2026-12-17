# Changed files

These are the files changed or added for the Noor AI backend and GitHub deployment work.

## Modified

- `quran/index.html`
  - Added the **Ask Noor AI** header button.
  - Added the Noor AI drawer/panel and styling.
  - Made the AI frontend call a configurable backend endpoint.
  - Made header controls fit better on phones.
  - Cleans Markdown tables, bold marks, and odd quote/dash characters from AI replies.

- `js/app.js`
  - Backend AI is now tried first before the old local/configured-provider fallback.
  - Added configurable endpoint support.
  - Cleans Markdown tables, bold marks, and odd quote/dash characters from AI replies.

- `hadithfinder.html`
  - Loads `js/ai-config.js` before `app.js`.

## Added

- `js/ai-config.js`
  - Sets the deployed AI backend URL. No key goes here.

- `server.js`
  - Node server that serves the site and exposes `POST /api/chat`.
  - Keeps `GROQ_API_KEY` on the server.

- `package.json`
  - `npm start` command and Node metadata.

- `.env.example`
  - Example environment variables for the backend key.

- `.gitignore`
  - Prevents `.env`, `node_modules`, and logs from being committed.

- `render.yaml`
  - Render deployment configuration for the AI backend.

- `AI-BACKEND-README.md`
  - Backend setup instructions.

- `GITHUB-DEPLOY.md`
  - GitHub + Render deployment instructions.

- `CHANGES.md`
  - This file.

## Not changed by this work

- `index.html`
- `css/styles.css`
- `js/duas-data.js`
- `CNAME`

## Never upload

- `.env` — contains your private API key.
- `node_modules/`

If your GitHub repository folder is `nooralhuda-source.github.io-main`, copy the changed/new files above into that folder before committing.
