# Abdullah Karim, video editor

Portfolio site for Abdullah Karim, Koramangala, Bengaluru. Plain HTML, CSS and JavaScript with no build step.

## Preview on this computer

    npm run dev

Site: http://localhost:3000/ and admin: http://localhost:3000/admin. The first run creates a local admin password in `.local/env`. Local changes stay in `.local/` and don't affect the live site. Needs Node.js 22 or newer; there is nothing to install.

    npm test

## Publish on Vercel

1. Put this folder in a **new private GitHub repository** and import it in Vercel. Leave the framework as Other, with no build command.
2. In the project, open **Storage**, add **Upstash for Redis** from the Marketplace and connect it to this project. This adds `KV_REST_API_URL` and `KV_REST_API_TOKEN` for you.
3. In **Settings → Environment Variables**, add these two for Production and mark them Sensitive:
   - `ADMIN_PASSWORD`: a long password used nowhere else (at least 12 characters).
   - `SESSION_SECRET`: a random value. Create one with `openssl rand -hex 32`.
4. **Redeploy**, because new settings only apply to new deployments.
5. Open `/admin`, sign in and add a video.

## Add videos

Open `/admin` on the live site, paste a public YouTube, Vimeo or Instagram link and choose where it goes. Changes appear within a few seconds, without redeploying.

- **Edits I love** is for other people's videos and always shows their names.
- **My work** is only for videos Abdullah edited.
- Changing `ADMIN_PASSWORD` and redeploying signs everyone out. Six wrong passwords lock that connection out for 15 minutes.

## Pause all videos

`"videosPaused": true` at the top of `projects.js` shows every video as a "Coming soon" cover that can't be played, including ones added in `/admin`. Change it to `false` and redeploy to turn them back on.

## Change text, the photo or stored films (on this computer)

1. Run the preview, open `/studio`, make your changes and choose **Save draft**. Drafts stay in that browser.
2. Choose **Preview portfolio** to check them.
3. Choose **Export website ZIP** and unzip it. Copy its `projects.js`, `site-files.json` and any new files in `assets/` into this folder, then deploy.

You can also edit `projects.js` by hand. Put media in `assets/` and list each new file in `site-files.json` so exports include it. The marked empty frames disappear once a film or photo is added. Email, social links, résumé, experience, credentials and stills stay hidden until they are filled in.

If the name, phone number or location changes, also update the fallback text, page description and structured data in `index.html`, and the number in `404.html`.

## Before going live

- Deploy at the root of a domain, with `index.html` at that root.
- Once the domain is settled, add a canonical link, `og:url` and an absolute `og:image` to `index.html`.
- Fonts (Anek Latin and Anek Kannada) load from Google Fonts.
