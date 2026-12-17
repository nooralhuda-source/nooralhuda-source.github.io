# Keeping the site on GitHub + putting the AI on a backend

## What to commit to GitHub

Commit these changed/new files:

```text
quran/index.html
js/app.js
js/ai-config.js
hadithfinder.html
package.json
server.js
.env.example
.gitignore
render.yaml
AI-BACKEND-README.md
GITHUB-DEPLOY.md
CHANGES.md
```

Do **not** commit `.env`. It contains your private API key.

If your GitHub Pages folder is `nooralhuda-source.github.io-main`, copy the files above into that folder before committing, keeping the same folder paths.

## Git commands

From the folder that contains your GitHub site:

```bash
git status
git add quran/index.html js/app.js js/ai-config.js hadithfinder.html package.json server.js .env.example .gitignore render.yaml AI-BACKEND-README.md GITHUB-DEPLOY.md CHANGES.md
git commit -m "Add backend-powered Noor AI"
git push
```

If you have not connected GitHub yet:

```bash
git init
git remote add origin https://github.com/YOUR-USERNAME/YOUR-REPO.git
git add .
git commit -m "Add backend-powered Noor AI"
git branch -M main
git push -u origin main
```

Keep `CNAME` in the root of the GitHub Pages branch with:

```text
nooralhuda.co.uk
```

## Where the AI runs

GitHub Pages only serves static files. It cannot run `server.js`.

Use this setup:

```text
nooralhuda.co.uk              -> GitHub Pages (all normal website files)
https://noor-ai.onrender.com  -> Render (AI backend only)
```

## Backend steps

1. Push the files to GitHub.
2. Create a free Render Web Service from that repository.
3. Set:
   - Build command: `npm install`
   - Start command: `npm start`
4. Add environment variable:
   - `GROQ_API_KEY` = your free key from <https://console.groq.com/keys>
5. Deploy.
6. Open `js/ai-config.js` and set:
   ```js
   window.NOOR_AI_ENDPOINT = 'https://noor-ai.onrender.com';
   ```
7. Commit and push that file.

## Test

Backend health:

```text
https://noor-ai.onrender.com/api/health
```

Should show:

```json
{"ok":true,"aiConfigured":true}
```

Website:

```text
https://nooralhuda.co.uk/quran/index.html
```

Open **Ask Noor AI** and send a question.

## Alternative: host everything on Render

Instead of GitHub Pages, you can deploy the whole Node app to Render and point `nooralhuda.co.uk` there. In that case leave `js/ai-config.js` empty:

```js
window.NOOR_AI_ENDPOINT = '';
```

Then `/api/chat` is on the same domain and works automatically.
