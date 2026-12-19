# JobNester Apply Autofill (Chrome MV3)

Loads your tailored Studio resume through the existing Clerk web session and fills Greenhouse, Lever, Ashby, and generic apply forms — including resume PDF upload. **Never clicks Submit / Apply.**

## Load unpacked (local)

1. Start the JobNester stack (`./scripts/start.sh` or your usual Docker flow) so web (`:3000`) and API (`:4000`) are up.
2. Sign in to JobNester at `http://localhost:3000` in Chrome. The extension keeps that session for later apply pages, including manual Greenhouse links.
3. Open `chrome://extensions` → enable **Developer mode** → **Load unpacked** → select this folder (`apps/extension`).
4. Copy the extension ID shown on the card.
5. In the repo root `.env`, set:

   ```bash
   EXTENSION_ORIGINS=chrome-extension://<your-extension-id>
   ```

6. Restart the API container/process so CORS and the mutating-Origin allowlist pick up the value.
7. Open a job apply page (from Discover/Applications **Apply**, or a manual Greenhouse/Lever/Ashby link) and open the extension popup. JobNester matches the job, generates a tailored resume if needed, and fills the form. Review the page, then submit yourself.
8. When you click Submit/Apply (or land on a thank-you page), confirm **Mark Applied**. The banner then offers **Next** for the next ready job.
9. Use **Revamp ATS** if keyword coverage needs another pass. Never auto-submits.

The popup shows the exact `EXTENSION_ORIGINS` value to paste if you forget the ID.

### Optional host access (generic careers sites)

Greenhouse / Lever / Ashby hosts are declared in the manifest. For other apply pages, Chrome will prompt for optional host permission when you Fill, or grant via the extension’s site access settings.

## Manual verification matrix

| Surface | What to check |
|---|---|
| Greenhouse (`boards.greenhouse.io` / `job-boards.greenhouse.io`) | Name, email, phone, LinkedIn/website, cover letter, resume PDF |
| Lever (`jobs.lever.co`) | Full name, email, phone, URLs, comments/cover, resume PDF |
| Ashby (`jobs.ashbyhq.com`) | Name/email/phone, website, cover/additional, resume PDF |
| Generic company careers form | High-confidence fields only; skipped list in popup |
| Signed out | Popup prompts **Open JobNester** |
| Signed in, apply page with no Studio draft | Popup generates a tailored resume from the matched job, then fills |
| Regenerate | Popup **Regenerate** runs `studio.editChat`, then Fill again |
| Submit safety | Confirm Submit/Apply was **not** clicked |

## Messaging overview

- **Bridge** on the JobNester web origin reads `Clerk.session.getToken()`. The extension also restores the Clerk `__session` cookie and refreshes the token in the background so apply pages stay signed in.
- **Background** calls `GET /api/extension/autofill?url=` and `GET /api/studio/drafts/:id/download?format=pdf`.
- **Content scripts** fill fields via native setters + `DataTransfer` for file inputs.
- Resume PDF blobs are kept **in memory** for the fill session only — not written to `chrome.storage`.

## Production hosts

Update `manifest.json` `host_permissions`, `content_scripts.matches`, `web_accessible_resources.matches`, and `externally_connectable.matches` to your deployed `WEB_ORIGIN` / `API_ORIGIN`, then set `EXTENSION_ORIGINS` to the packed or Chrome Web Store ID.
