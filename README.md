# MinaTokens

Launch, buy and sell custom tokens on the [Mina](https://minaprotocol.com) blockchain. This repository has the site and the REST API for fungible tokens and NFTs.

| | Devnet | Mainnet |
|---|---|---|
| Site | [devnet.minatokens.com](https://devnet.minatokens.com) | [minatokens.com](https://minatokens.com) |
| Branch | `devnet` | `mainnet` |

The contracts and the libraries are in [silvana-lib](https://github.com/SilvanaOne/silvana-lib). The API is described at [docs.minatokens.com](https://docs.minatokens.com).

## Development

You need Node.js 26 (see [.nvmrc](.nvmrc)) and a Postgres database.

```bash
npm ci
cp .env.example .env.local   # then fill in the settings
npm run dev
```

[.env.example](.env.example) lists all settings. The site also starts when some are missing. Then only the parts that need them don't work.

| Command | What it does |
|---|---|
| `npm run typecheck`, `npm run lint`, `npm test` | the checks that need no network |
| `npm run build` | builds the site |
| `npm run test:start` | starts the built site, and checks the pages and all API routes |
| `npm run db:status`, `npm run db:deploy` | show and apply the database migrations |
| `npm run search:create -- --chain devnet` | shows which search indices are missing; `--write` creates them |
| `npm run api-key` | creates a key for the REST API |

The commands for the database and the search read `.env.devnet.local`.

## Where things are

- `src/actions` has the only functions that a browser can call. Every one of them has a limit, and a test keeps the list.
- `src/pages/api/v1` has the REST API. Every route needs an API key.
- `src/lib` and `tokens` have the code of the server and the site. Modules with `import "server-only"` can't get into the browser.

## Deployment

A push to `devnet` or `mainnet` deploys the site, see [docs/deploy.md](docs/deploy.md).
