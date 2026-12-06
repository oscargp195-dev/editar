# Editar

Paste a TikTok Shop product link and get three ready-to-post vertical videos (1080×1920, MP4) that sell it.
Each video has a different hook. The rest is shared: a chat-story problem, the product's arrival, three spec callouts in a sci-fi HUD style, and a call to action.
The voiceover is in Spanish from Spain.

```
 Your phone / laptop ──Tailscale──▶ LXC on Proxmox (this app)
                                    ├─ dashboard + job queue      (Node, Fastify)
                                    ├─ product scraper            (Playwright)
                                    ├─ script writer              (Claude Code CLI on your Claude plan)
                                    └─ video renderer             (Remotion, CPU)
                                         │ LAN
                                         ▼
                                    AI PC, Ubuntu + RTX 3060 (gpu-worker/)
                                    ├─ voice          VoiceStudio on localhost:3900
                                    ├─ word timings   faster-whisper (captions)
                                    └─ photo cutouts  rembg
```

## How a video is made

1. **Product.** The scraper opens the link with a Spanish browser profile and reads the title, price, description, specs, photos and (if offered) a product video. If TikTok blocks it, add the product by hand in the dashboard.
2. **Script.** One Claude call writes every hook plus the shared body as JSON. Claude only writes words; the animation is pre-built, so no tokens are spent on code.
3. **Voice.** Each line is voiced separately by VoiceStudio on the AI PC, so each beat lasts exactly as long as its line. Clips are cached: re-rendering does not re-record.
4. **Photos.** The product is cut out of its photos (optional).
5. **Render.** Remotion renders one MP4 per hook.

### Token use on Claude Pro

- Claude Code's large default system prompt is replaced by a short one; no tools, MCP servers or project files are loaded.
- The page text is cleaned and capped (about 5,500 characters) before it is sent; photos are not sent.
- The reply is plain JSON in a single turn, checked locally. Only a malformed reply triggers one retry with an enforced schema.
- Default model is Sonnet at low effort. A test product used about **2,000 input and 700 output tokens**. Haiku is available in Settings for even less.
- "Render again" and "Redo voices" never call Claude. Only "New hooks and script" does.

## Setup

### 1. AI PC (Ubuntu, RTX 3060)

Make sure VoiceStudio is running and starts with your session. Then:

```bash
git clone https://github.com/oscargp195-dev/editar.git
cd editar/gpu-worker && sudo ./install.sh
```

The installer prints the PC's IP and MAC address (keep the MAC for Wake-on-LAN). Check it with `curl http://localhost:8770/health`: `voicestudio` must be `true`.

### 2. Proxmox host: one command does everything

In the Proxmox web UI open your node, then **Shell**, and paste:

```bash
bash <(curl -fsSL https://raw.githubusercontent.com/oscargp195-dev/editar/claude/serene-dirac-mrgof0/deploy/create-lxc.sh)
```

It creates an unprivileged Debian 12 LXC (4 cores, 8 GB RAM, 32 GB disk; override with `CORES=6 MEMORY=12288 bash <(...)`), passes TUN through, installs the app and starts the Tailscale login. At the end it prints the one remaining step: logging Claude in. Steps 3 below are then already done.

Prefer doing it by hand? Create a Debian 12 or Ubuntu 24.04 LXC (suggested: 4 cores or more, 8 GB RAM, 30 GB disk), then on the host:

```bash
./deploy/proxmox-host.sh <CTID>
```

This passes `/dev/net/tun` through for Tailscale and restarts the container.

### 3. Inside the LXC

```bash
git clone https://github.com/oscargp195-dev/editar.git
cd editar && sudo ./deploy/install-lxc.sh
```

Then follow the three steps it prints: `claude setup-token` (log in with your Claude plan; run it as root inside the container), `tailscale up`, and `tailscale serve --bg 3000`.
Set `GPU_WORKER_URL` in `/etc/editar.env` if the AI PC's IP is not `192.168.0.26`, or change it later in Settings.

### 4. First video

Open the dashboard from any device on your tailnet, open **Settings**, pick a voice and press **Play a sample**, then paste a product link.

## Updating

Inside the LXC, as root: `bash /root/editar/deploy/update.sh` (pulls, copies to /opt/editar, reinstalls packages if needed, restarts).

## When TikTok asks for a captcha or a login

The job stops at **Product** and the dashboard shows the TikTok page live. Tap or drag on the picture to solve the check; use the text box to type into a login form. The job carries on by itself once the product shows (or tap **Done**). Cookies are kept in `DATA_DIR/browser-profile`, so this is usually needed only now and then. Test a link without Claude or the GPU: `cd /opt/editar && sudo -u editar -H npx tsx scripts/scrape-test.ts '<link>'`.

## Wake-on-LAN

Off by default. To use it: turn on Wake-on-LAN in the AI PC's BIOS, run the `nmcli` command that `gpu-worker/install.sh` prints, then in **Settings** tick "Wake the AI PC when it is off", enter its MAC address and your LAN's broadcast address (for example `192.168.1.255`). A job that finds the PC off sends the magic packet and waits up to 150 s.

## Development

```bash
npm install
npm test            # unit tests
npm run typecheck
npm run studio      # edit the video template live in Remotion Studio
npm run sample      # render the built-in sample to out/sample.mp4
```

Useful env vars: `REMOTION_BROWSER` / `SCRAPER_BROWSER` (path to an existing Chromium), `CLAUDE_BIN`, `DATA_DIR`, `GPU_WORKER_TOKEN`.

## Things to keep in mind

- **Claims.** TikTok Shop penalises exaggerated or unprovable claims. The script prompt forbids invented numbers, discounts and guarantees, and specs come only from the listing. Still read each script before posting.
- **Seller media.** As an affiliate, use the seller's photos and videos only as TikTok Shop's affiliate terms allow. Reusing the seller's video is off by default (Settings, "Use the seller's product video").
- **AI labels.** TikTok asks creators to label AI-generated content. A synthetic voice may count, so turn the label on when in doubt.
- **Remotion licence.** Free for individuals and companies of up to 3 people. Check remotion.dev/license if that changes.
