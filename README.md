---
title: Date-a-Stranger
emoji: 💖
colorFrom: pink
colorTo: purple
sdk: docker
app_port: 7860
---

# Date-a-Stranger 💖

Superfast, **$0/month**, accountless 1-on-1 dating & flirting random stranger chat (Bangla, Banglish & English) built with full **Mobile (Android/iOS) + PC (Windows/macOS/Linux)** parity.

## Key Features
- **Instant Matching:** Lightweight optional filter (**Gender**, **Looking For**, **Bangladesh / Worldwide**) with an 8-second **"Match Anyone Now"** expansion hint.
- **Direct P2P WebRTC + Automatic Relay Fallback:** Text, typing/recording indicators, swipe-to-reply, emoji reactions (`❤️😂🔥😮🥺👍`), Seen receipts, push-to-talk **Voice Notes** (Opus/MP4 waveform player with `1x/1.5x/2x`), and mutual opt-in **View-Once Photos** (EXIF-stripped, compressed `< 140 KB`, 10s self-destruct) flow peer-to-peer at zero server bandwidth, with automatic 3.5s WebSocket fallback for strict mobile carrier NATs.
- **Flirty Icebreakers:** 4 Bangla/Banglish/English vibes (`Playful Flirt`, `Late-Night Deep`, `Would You Rather`, `Hot Takes`) + Surprise randomizer (`Ctrl+K` on PC).
- **Potential Lover Request (Silent 30-Message Unlock):** Silently unlocks after **30+ messages (`>= 15` from each person)**; mutual save stores only an opaque pair ID (max 15 slots) while nicknames and 1-line notes stay strictly on your device. Includes `O(1)` live Active dots, 1-tap **"Chat Now"** / discreet **"Switch to [Name]"** invites, and a **27-character Crockford Base32 Backup Code** for Phone ↔ PC sync.
- **Minimal Hard-Floor Safety:** Zero nagging word filters on adult/flirty text. Guards strictly against under-18 self-disclosure (EN/Banglish/Bangla + `০-৯`), shows a non-blocking `bKash`/`Nagad`/OTP scam reminder, and includes 1-tap **Block** & **Report & Next** with 128-bit `devPrint` private-tab ban resistance.

---

## Run Locally (Windows / macOS / Linux + Phone on Wi-Fi)

1. Install [Bun](https://bun.sh) (free, takes ~10 seconds).
2. Start the server:
   ```bash
   cd server
   bun run src/index.ts
   ```
3. Open `http://localhost:7860` on your PC.
4. To test on your phone over the same Wi-Fi, open `http://<YOUR-PC-LOCAL-IP>:7860`. *(Note: browsers require HTTPS for microphone/voice notes on non-localhost origins—HTTPS is automatic once deployed below.)*

---

## $0/Month Production Deployment

### Option A — Fastest 1-Click Free Deploy (Hugging Face Spaces Only)
1. Create a free account at [huggingface.co/spaces](https://huggingface.co/spaces).
2. Click **Create new Space** → Name it `date-a-stranger` → Select **Docker (Blank)** → **Free CPU Basic (2 vCPU, 16 GB RAM)**.
3. Upload the entire contents of this folder (`Dockerfile`, `README.md`, `server/`, `frontend/`) via Git or the web UI.
4. Wait ~60 seconds for the Docker build. Your live HTTPS site is ready at:
   `https://<your-username>-date-a-stranger.hf.space`

### Option B — Recommended $0 Pro Split (Cloudflare Pages + Hugging Face Spaces)
This serves static assets from Cloudflare's global edge CDN (including Dhaka PoP) while keeping your Bun WebSocket engine on Hugging Face's free 16 GB RAM container:

1. **Deploy Backend on Hugging Face Spaces:**
   - Create a free **Docker** Space as in Option A, uploading only the `server/` folder contents (`Dockerfile`, `package.json`, `src/`) plus this `README.md`.
   - Confirm `https://<your-username>-date-a-stranger.hf.space/health` returns `{"ok": true, "phase": 4, ...}`.
2. **Point Frontend to Backend:**
   - Open `frontend/assets/js/config.js` and set:
     ```js
     window.DAS_WS_URL = "wss://<your-username>-date-a-stranger.hf.space/ws";
     ```
3. **Deploy Frontend on Cloudflare Pages (Free):**
   - Go to [dash.cloudflare.com](https://dash.cloudflare.com) → **Workers & Pages** → **Create** → **Pages** → **Direct Upload** (or connect GitHub).
   - Upload the `frontend/` folder.
   - Your global HTTPS site is live instantly at `https://<project>.pages.dev` (custom domain supported for free).

### Optional Environment Variables (`server`)
| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `PORT` | `7860` | Listening port (HF Spaces requires `7860`) |
| `SERVE_FRONTEND` | `1` (root Docker) / `0` (server Docker) | Set `0` when hosting frontend on Cloudflare Pages |
| `DAS_DB_PATH` | `./data/das.sqlite` | Path for SQLite Potential Lover pairs & safety bans |
| `TURNSTILE_SECRET` | *(unset)* | Optional Cloudflare Turnstile secret key if you enable bot challenges |
