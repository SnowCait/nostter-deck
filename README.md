# nostter deck

A customizable multi-column Nostr client for the web and desktop.

## Features

- Multiple decks with independently configurable columns.
- Following timelines, user posts, search, notifications, and channels.
- Custom timelines with configurable Nostr filters and relays.
- Website columns for embedding compatible websites.
- Customizable column titles, icons, widths, and ordering.
- Multi-column and single-column views with automatic switching based on screen width.

## Web

[Open nostter deck](https://deck.nostter.app/)

### Browser support

| Browser         | Minimum version |
| --------------- | --------------- |
| Google Chrome   | 122             |
| Microsoft Edge  | 122             |
| Mozilla Firefox | 128             |
| Apple Safari    | 17.4            |

## Desktop

[Download the latest release](https://github.com/SnowCait/nostter-deck/releases/latest)

| Platform             | Architecture         | Installer |
| -------------------- | -------------------- | --------- |
| Windows              | x64                  | `.exe`    |
| macOS                | Apple Silicon, Intel | `.dmg`    |
| Linux (Debian-based) | x64                  | `.deb`    |

Desktop apps include built-in update support.

## Development

### Requirements

- Node.js 24.14.0 or later
- npm 11.10.0 or later

### Web

```sh
npm ci
npm run dev
```

Build for production:

```sh
npm run build
```

### Desktop

Desktop development also requires Rust and the platform-specific Tauri development dependencies.

```sh
npm ci
npm run tauri:dev
```

Build native packages:

```sh
npm run tauri:build
```

Building native packages requires [rclone](https://rclone.org/install/) on your `PATH`.

### Documentation

- [Development documentation](docs/README.md)
- [Contributing](CONTRIBUTING.md)
