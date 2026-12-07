# FB Messenger Auto Reply

A full-stack TypeScript/Node.js + React application that connects **Google Gemini** or **Anthropic Claude** to a **single strictly locked Facebook Messenger chat** using **Playwright** and a persistent browser session.

## Features
- **Strict Single-Chat Lock**: Extracts the target thread ID from your Messenger URL (`/t/<id>` or `/e2ee/t/<id>` or `/messages/t/<id>`) and verifies `page.url()` before every read and send. If the browser navigates away to another chat, the agent automatically pauses.
- **Real-Time Chat Reading**: Injects a DOM `MutationObserver` (plus fallback polling) in Playwright Chromium to stream incoming/outgoing messages in real time over WebSockets.
- **Gemini & Claude Support**: Switch between Google Gemini and Anthropic Claude in the UI or `.env`, customize the system prompt/persona, and test AI responses before going live.
- **Approval Mode & Auto-Reply Mode**: Review/edit constructed drafts in the dashboard before sending, or enable automatic replies with configurable message debouncing.

## Setup

1. Copy `.env.example` to `.env` and fill in your API key(s):
   ```powershell
   Copy-Item .env.example .env
   ```
2. Install dependencies (if not already installed) and Playwright Chromium:
   ```powershell
   npm install
   npm --prefix server install
   npm --prefix web install
   npm --prefix server exec playwright install chromium
   ```
3. Run both backend (`:3001`) and frontend (`:5173`):
   ```powershell
   npm run dev
   ```
4. Open `http://localhost:5173`, paste your **Target Messenger Chat URL**, choose **Gemini** or **Claude**, and click **Start Playwright Agent**.
   - On first run, log in to Facebook/Messenger in the opened Chromium window. Your session is saved in `.playwright-profile/`.
