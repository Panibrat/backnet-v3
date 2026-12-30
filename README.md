# backnet-v3

Home building automation dashboard and gateway: BACnet and Modbus devices on one side, a web UI and Home Assistant (MQTT) on the other. A ground-up rewrite of a long-running home project.

**Status:** early development, nothing runnable yet.

## Goals

- One protocol-independent point model (BACnet, Modbus, later MQTT/Zigbee)
- Read-only first; writing to equipment only with explicit permissions and an audit log
- TypeScript everywhere, tested against device simulators
- Responsive UI for desktop and phone (Ukrainian)
- Runs on a Raspberry Pi 4 in Docker

## Quick start

See [docs/GETTING_STARTED.md](docs/GETTING_STARTED.md) (in Ukrainian): running the demo, creating the first user (`pnpm user add <name> --admin --write`) and logging in.

Architecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Repository layout (planned)

```
apps/server     Node.js + TypeScript backend
apps/web        React + TypeScript frontend
packages/shared types and schemas shared by both
config.example  example configuration with fictional values
docs            documentation
```

Real configuration, secrets and databases are never stored in this repository.

## License

MIT, see [LICENSE](LICENSE).
