import { defineConfig } from 'astro/config';

// Repo is named <user>.github.io, so no `base` is needed.
// When the custom domain is live, change `site` to it and add public/CNAME.
export default defineConfig({
  site: 'https://mandiequalsnull.github.io',
});
