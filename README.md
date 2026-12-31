# PredatorPaint

**A desktop studio for game UI, sprites, effects and animation that people and AI agents can use on the same canvas.**

![PredatorPaint studio](docs/images/studio.png)

PredatorPaint is an Electron app with a full visual editor. Its built-in MCP server exposes the editor to AI agents such as Claude and Antigravity: everything the agent draws appears live in the open project, and you can edit or undo it by hand.

## What it makes

| Characters | Creatures |
|---|---|
| ![Eight stylized characters](docs/images/cast.png) | ![Sixteen creatures](docs/images/creatures.png) |
| **Weapons and items** | **Vehicles and machines** |
| ![Weapon icon set](docs/images/weapons.png) | ![Vehicles and robots](docs/images/machines.png) |

![Three-hit combat animation](docs/images/combat_flow.gif)

![Generated dungeon with an animated hero](docs/images/dungeon.gif)

## Features

- **Game UI:** frames, auto-layout, nine-slice panels, design tokens, six UI kit styles and ready-made game screens.
- **Vector and paint:** Bezier paths, boolean operations, pressure-sensitive brushes, SVG import and image tracing.
- **Animation:** keyframes, easing curves, two-bone IK, mesh deformation, spring bones, camera moves and audio tracks.
- **Sprites and effects:** character, creature, weapon, machine and dungeon builders, plus a layered VFX editor.
- **Export:** PNG, sprite sheets, MP4, WebM, GIF and Unity bundles.
- **Automation:** 131 MCP tools. See the [core tool reference](docs/MCP_TOOLS.md).

## How it works

```mermaid
flowchart LR
  A[AI agent] -- MCP over stdio --> B[MCP server]
  B -- authenticated local WebSocket --> C[Electron main process]
  C --> D[React editor and renderer]
  B -- render jobs --> E[Blender]
```

| Folder | Contents |
|---|---|
| `src/renderer` | React editor, state and rendering engines |
| `src/shared` | Scene types, project format and shared logic |
| `electron` | Main process, local bridge, autosave and FFmpeg export |
| `mcp-server` | MCP tools and Blender scripts for 3D-rendered sprites |
| `tests` | Vitest suites |

The bridge listens only on `127.0.0.1`, requires a random token and restricts where files can be written.

## Run it

Requires Node.js 22. Tools that render sprites from 3D also need Blender 4.2 or newer. Developed and tested on Windows.

```bash
npm ci
npm start
```

```bash
npm run typecheck
npm test
```

To connect an agent, open **MCP** in the top bar. The [user guide](docs/USER_GUIDE.md) is in Turkish; the app itself switches between English and Turkish.

---

Designed and directed by [Malik Dökmeci](https://github.com/ThePredator007), built with AI coding agents.
