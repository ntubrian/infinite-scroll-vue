# GitHub Repo Virtual Feed

This project renders a virtualized infinite-scroll feed backed by the GitHub REST API. It pulls the most recently updated public repositories for a configured GitHub account and only mounts the cards inside the viewport plus a small overscan buffer.

## Setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Create `.env.local` from the example file:

   ```bash
   cp .env.example .env.local
   ```

3. Set your GitHub handle:

   ```bash
   VITE_GITHUB_USERNAME=your-github-handle
   ```

4. Start the dev server:

   ```bash
   npm run dev
   ```

## Notes

- The browser app fetches public repositories directly from `api.github.com`.
- Do not put a personal access token in a `VITE_*` variable for production. Vite exposes those values to the browser.
- If you need private repositories, add a server-side proxy or backend endpoint and keep the token there.
