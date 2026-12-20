# mandiequalsnull.github.io

Personal site of Armando Vila, Platform & SRE engineer.

Static site built with [Astro](https://astro.build), plain CSS and no client-side JavaScript. Deployed to GitHub Pages by GitHub Actions on every push to `main`.

## Run locally

```sh
npm install
npm run dev      # http://localhost:4321
npm run build    # outputs to dist/
```

## Design rules
- Original look: desert dusk palette + clean HUD lines. No third-party game or film assets.
- `prefers-reduced-motion` disables all animation.
- Works without JavaScript, full keyboard navigation, WCAG AA contrast.
- Budget: under 200 KB of JS on first load (currently 0).

## Roadmap
- [x] M1: scaffold, Pages deploy, base layout, palette, fonts
- [ ] M2: About, Projects, Contact, resume PDF
- [ ] M3: two case studies
- [ ] M4: HUD polish (map navigation, inspect panels, hero particles)
- [ ] M5: blog + RSS, Open Graph images, analytics, link check + Lighthouse CI

See `CREDITS.md` for fonts and licenses.
