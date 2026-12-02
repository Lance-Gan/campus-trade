# Reproduce the CampusTrade showcase

The [gallery](README.md) is cut from real Chromium sessions. The screenshots retain the rendered interface. The films add English captions outside the interface and editorial cuts between actions and participants. No API interception is used to supply product behaviour. The overview overlays and end cards use the two typefaces bundled with the product.

## Start the two local realms

Use a local checkout of `redesign/campustrade-next`, JDK 21, Node 22.12+ within the 22.x series, npm, Python 3, Docker Compose, and FFmpeg with `ffprobe`, the H.264 `libx264` encoder, the GIF palette filters and the MOV text subtitle encoder. The scripts reuse the locked Playwright installation. Run the following commands from the repository root.

```sh
(cd frontend && npm ci && npx playwright install chromium)
python3 scripts/next/check-resource-isolation.py
python3 scripts/next/stack.py up dev --demo
python3 scripts/next/stack.py up test --demo
```

The development edge on `127.0.0.1:15173` provides the anonymous catalogue. The test edge on `127.0.0.1:25173` owns all recorded writes. A fresh demo seed publishes six public items and a campus-only item through the usual photo and moderation endpoints. Each launcher creates a mode-0600 local environment file on first use and uses separate database roles, volumes and object buckets. An existing ordinary realm retains its original type. [Launcher](../../scripts/next/stack.py) · [Seed](../../scripts/next/seed.py) · [Resource contract](../NEXT_WORKFLOW.md#local-resource-contract)

## Capture and edit

Create a fresh private directory for each full take. The recorders create synthetic subjects and independently verify the test database marker before writing. New accounts, listings, reviews and trades stay in the test realm so that the saved states can be inspected after recording. The normal sign-in limits also apply to repeated runs.

```sh
capture_root=$(mktemp -d)
node frontend/tests/next/showcase-market.mjs --out "$capture_root/market"
node frontend/tests/next/showcase-trade.mjs "$capture_root/trade"
node frontend/tests/next/showcase-media.mjs --market "$capture_root/market" --trade "$capture_root/trade"
python3 scripts/next/check-showcase.py
```

The market recorder signs in before filming and records the clean public market, Radar, Move-out Market, Studio, Bundle Builder, seller activity, operations and a phone journey. The trade recorder uses independent sessions to record both sides of a negotiated exchange, the pickup and receipt, verified reviews, a buyer's Want, and a scoped trust case. Current transactions use the real clock. Historical reputation observations are dated synthetic fixtures, and the public profile displays the resulting aggregate. [Market recorder](../../frontend/tests/next/showcase-market.mjs) · [Trade recorder](../../frontend/tests/next/showcase-trade.mjs)

The `*.webm`, PNGs, timing receipts and database proof belong in the private capture directory. The editor selects time windows around recorded events, adds captions, exports H.264 MP4 with fast-start metadata, encodes WebP stills and makes a GIF with a palette derived from the footage. The main cover is an actual video frame. The overview has an English subtitle track and a separate WebVTT transcript. The [edit decisions](../../frontend/tests/next/showcase-cuts.mjs) and [media editor](../../frontend/tests/next/showcase-media.mjs) live alongside the recorders.

To refresh one scene, use its own new take directory and a separate output directory for review. The trade recorder accepts the groups `exchange`, `match` and `case`. The market recorder accepts individual scene names. The editor’s `--help` lists output names. For example, this rebuilds only the Radar film.

```sh
node frontend/tests/next/showcase-market.mjs --out "$capture_root/radar-take" radar
node frontend/tests/next/showcase-media.mjs --market "$capture_root/radar-take" --only radar --out "$capture_root/review"
```

`check-showcase.py` resolves local documentation links and heading fragments, checks accessible image descriptions, probes media dimensions and codecs, fully decodes every visual asset and checks the published film, preview and caption track. The editor prints durations, dimensions and byte sizes for the gallery’s download index. Before publishing an edit, also watch the final film and short clips, inspect the first and last frames and verify the scoped data and role transitions. [Verification script](../../scripts/next/check-showcase.py)

## GitHub presentation

The branch README links a lightweight GIF and a full-resolution static cover to a repository-hosted MP4. The gallery links compressed stills to the corresponding clips. GitHub's file endpoint may download the MP4. The file plays in an H.264-capable browser or local player. GitHub documents video attachments for issues, pull requests and comments. This showcase lives entirely in the development branch. [GitHub file attachments](https://docs.github.com/en/get-started/writing-on-github/working-with-advanced-formatting/attaching-files) · [GitHub diagrams](https://docs.github.com/en/get-started/writing-on-github/working-with-advanced-formatting/creating-diagrams)

The editorial structure draws on Medusa and Vendure for runnable instructions near a concise feature overview, Mercur for navigation by marketplace role, MapLibre for linking a visual example to its behaviour, and Excalidraw and AppFlowy for separating the product entry point from deeper developer documentation. The artwork and browser footage are CampusTrade's. [Medusa](https://github.com/medusajs/medusa) · [Vendure](https://github.com/vendurehq/vendure) · [Mercur](https://github.com/mercurjs/mercur) · [MapLibre](https://github.com/maplibre/maplibre-gl-js) · [Excalidraw](https://github.com/excalidraw/excalidraw) · [AppFlowy](https://github.com/AppFlowy-IO/AppFlowy)
