# Security Policy

This project controls building systems (heating, ventilation, gates). Please report security problems privately.

## Reporting a vulnerability

Use GitHub's private vulnerability reporting: the **Security** tab of this repository, then **Report a vulnerability**.
Do not open a public issue for security problems.

Please include what you found, how to reproduce it, and the potential impact. Do not include real credentials, addresses or configuration of your own installation.

## Supported versions

The project is in early development. No released versions are supported yet.

## Notes for contributors

- Never commit secrets, real device addresses, real configuration files or database dumps.
- Use fictional values in examples (`192.0.2.x`, `example.local`).
- Writing to real equipment must go through the permission checks and the audit log.
