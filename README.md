# Drop path for Paseo

Drag a file or folder onto the Paseo message box and get its local path in the message, instead of waiting for an upload. Handy for big files, video, whole project folders.

## Install

```bash
paseo plugin add themattvision/drop-path
```

Requires Paseo 0.13.0 or later. Works in the desktop app and in Paseo in the browser. If a drop still uploads after installing, reload the Paseo window (Cmd+R).

## How it behaves

- One or many files and folders dropped together: one path each, separated by a space.
- Pasting a copied file works too and, in the browser, choosing one with the attach button.
- Paths with spaces are wrapped in double quotes.
- Terminal, file explorer and file view are left alone.
- In the browser, which hides file paths, your connected daemons look for the file by name, size and date. Screenshots dragged from the macOS thumbnail and Photo Booth pictures work too.
- If no computer has the file, Paseo uploads it as usual.
- The path is the one on the computer where the file is, so the agent must run there to open it.
- File contents are never read or sent.

## Made by

Matteo Zampieri, "lo smanettone di fiducia": Italian AI content creator and developer. I show how to use AI and Claude Code for real work, in Italian, on Instagram [@themattvision](https://instagram.com/themattvision).

More tools, guides and projects at [matteozampieri.com](https://matteozampieri.com).

## License

MIT
