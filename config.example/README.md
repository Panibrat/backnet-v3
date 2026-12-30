# config.example

Example configuration with **fictional** values only (`192.0.2.x`, `example.local`).

Real configuration lives outside this repository (in `config/`, ignored by git) and must never be committed.

An energy meter behind a serial-to-Ethernet converter (Modbus RTU over TCP) is shown in `../config.example-meter/`; try it without hardware with `pnpm sim:meter` and `pnpm dev:meter-demo`.
