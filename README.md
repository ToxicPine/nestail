# Nestail

Access local web apps through one origin, with optional per-port authentication.

`localhost:4096/3000/dashboard` → `localhost:3000/dashboard`

## Usage

```sh
bun install
bun run start
```

Or run `nix run .` from the checkout.

Open <http://localhost:4096/3000/> for an app running on port 3000.

## Authentication

Set the same `NESTAIL_AUTH_SECRET` for the server and the token command.
To generate a link and start the server in one shell, run

```sh
export NESTAIL_AUTH_SECRET="$(openssl rand -hex 32)"
bun run token 3000 /dashboard
bun run start
```

Open the printed link to start a session for port 3000. Nestail tracks used
links in memory, so restarting the server can make an unexpired link usable again.

Use HTTPS and enable authentication before exposing Nestail beyond localhost.
Only proxy apps you trust together. They share a browser origin.

## Configuration

Nestail reads the environment once at startup.

| Variable                      | Default                |
| ----------------------------- | ---------------------- |
| `NESTAIL_HOST`                | `localhost`            |
| `NESTAIL_PORT`                | `4096`                 |
| `NESTAIL_ORIGIN`              | `http://<host>:<port>` |
| `NESTAIL_AUTH_SECRET`         | Unset (auth disabled)  |
| `NESTAIL_GRANT_TTL_SECONDS`   | `1200` (20 minutes)    |
| `NESTAIL_SESSION_TTL_SECONDS` | `259200` (3 days)      |
| `NESTAIL_TRUST_PROXY_HEADERS` | `true`                 |

Behind a reverse proxy, set `NESTAIL_ORIGIN` to the public origin, such as
`https://proxy.example.com`, without a path, query or fragment.
Set `NESTAIL_TRUST_PROXY_HEADERS=false` to ignore forwarded HTTPS headers.

## Development

```sh
bun run check
bun test
```
