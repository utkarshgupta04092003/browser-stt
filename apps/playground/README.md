# Playground

The demo page of Browser STT: a static Next.js site that transcribes audio in the browser.

## Run

Run `pnpm build` at the repository root first, because the page uses the built packages. Then, in this folder:

```sh
pnpm dev
```

For the production version:

```sh
pnpm build
pnpm start
```

`pnpm build` writes the static site to `dist`. `pnpm start` serves it at http://localhost:4173.

## End-to-end tests

```sh
pnpm test:e2e
```

They need an installed Chrome, network access and a production build, and they download a 35 MB model.

## Offline

`scripts/build-service-worker.mjs` runs after `next build` and writes `dist/sw.js`. That service worker stores the page and its static files. Page loads go to the network first and use the stored page when it fails. Cached files are returned as new responses, because Turbopack's worker reads its configuration from the URL fragment, which a cached response loses.

The SDK stores the models in a separate cache, which the service worker never touches. After one online visit with a loaded model, the page works offline with that model. The service worker is registered in production builds only.
