# Desktop Update Specification

- The desktop app checks for an update once in the background at startup. It shows a prompt only when a newer version is available.
- Accepting the prompt downloads and installs the update and restarts the app as needed. Deferring the update leaves it available for the next launch.
- If the check fails, the app continues without a notification. If installation or download fails, the app displays an error.
- The web app does not check for desktop updates.
- The desktop app does not check for updates in development mode (`tauri dev`).
