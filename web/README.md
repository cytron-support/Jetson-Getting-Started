# Front end

The dashboard's interface: React 19, TypeScript, Vite, three.js and Chart.js. It builds into
`../static/app/`, which the Flask server serves.

```sh
npm ci
npm run dev      # http://localhost:5173/, proxies /api to 127.0.0.1:5050
npm run build    # typecheck, then write ../static/app
npm run typecheck && npm run lint && npx prettier --check src && npm test
```

See [docs/development.md](../docs/development.md) and
[docs/architecture.md](../docs/architecture.md#front-end).
