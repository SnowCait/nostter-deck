# Contributing to nostter-deck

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

See the [development documentation](docs/README.md) for architecture guidelines, specifications, and other project documentation.

## Issues and discussions

Use GitHub Issues for bug reports, feature requests, and maintenance tasks.

Use GitHub Discussions for questions and broader ideas.

### Issue types

Use issue types to classify issues by their purpose, regardless of the size of the work.

- **Bug**: Fix incorrect or unexpected behavior.
- **Feature**: Add or improve user-facing functionality.
- **Task**: Perform internal or maintenance work, such as refactoring, dependency updates, documentation, or CI improvements.

### Labels

Use labels to provide additional context, such as affected areas or cross-cutting concerns.

Do not use labels to duplicate issue types.

## Pull requests

Follow the [Release Guidelines](docs/releasing.md#pull-requests) for release labeling.
