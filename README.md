# mandiequalsnull.github.io

My portfolio as a strategy game. Each place on the map is a real problem I solved at work. Move your flag next to one, then fight it: tap skills (Kubernetes, GitOps, Databases...) to send small squads at the problem. Each problem has three steps, and each step is weak to different skills. The faster you solve it, the better the grade. The same content is a plain page at `#dossier` that works without JavaScript.

No framework, no build step, no dependencies, no tracking.

## Run it

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

It has to be served over HTTP (not `file://`) because it uses ES modules and a module Web Worker.

Tests (Node 20+):

```sh
npm test
```

## Deploy

Push to `master`. `.github/workflows/pages.yml` runs the tests and deploys to https://mandiequalsnull.github.io. Pages source must be set to GitHub Actions (Settings → Pages).

To add a resume, drop `resume.pdf` in the repo root (the workflow copies it) and link it from the `#contact` section.

## How it works

| Path | What it does |
| --- | --- |
| `index.html` | Dossier content (source of truth for all text), SVG icon set, app shell |
| `js/data/world.js` | Game data: places, the problem and its 3 steps, which skills are strong against each step, and "what I did" text |
| `js/engine/geometry.js` | Voronoi regions, warped borders, adjacency, roads |
| `js/engine/terrain.js` | Procedural desert: dunes, mesas, salt flats, dry channels, dusk shading |
| `js/engine/campaign.js` | Map rules: movement, pathing, income, training, victory, save/load. Pure functions |
| `js/engine/skirmish.js` | Battle rules: supply, squads, damage by skill, the problem firing back, grade by time. Deterministic, so Skip just fast-forwards it |
| `js/ui/*` | Map camera (pan, zoom, pinch), HUD, side panel, canvas battle screen, sound, particles |
| `tests/` | `node:test` suites for geometry, data integrity, map rules and battle balance |

Map rules live in `RULES` in `campaign.js`, battle tuning in `SK` in `skirmish.js` (the tests check that the right skills always earn Perfect and weak ones never do). Content changes go in `index.html`; the region panel clones the matching dossier section, so there is one copy of every fact.

Accessibility: full keyboard play (Tab between places, Enter to open, E end turn, 1-8 to send skills, A auto, S skip), screen reader labels, `prefers-reduced-motion` turns off particles and animation, and the dossier is always one click away.

## What I'd do next

- Open Graph image and a short "how I built this" write-up
- Lighthouse CI and a link checker in the workflow
- More regions as public projects ship
