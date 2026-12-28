# From Darkness · Shadow Circuit

A two-player live browser duel with a Hero and a Boss, shared room codes, animated fighters and mobile controls.

## Run locally

Requires Node.js 20 or later.

```sh
npm start
```

Open http://localhost:3000. Create a room as the Hero and join the code in a second browser or tab as the Boss. Each tab has its own session. The duel starts when the second player joins.

## Controls

| Action | Keyboard | Mobile |
| --- | --- | --- |
| Move | A / left arrow = backward, D / right arrow = forward relative to opponent | Drag joystick sideways |
| Jump | W or up arrow | Drag joystick up |
| Crouch | S or down arrow | Drag joystick down |
| Punch | J | Punch button |
| Kick | K | Kick button |
| Block | B | Block button |
| Special | I | Special button |
| Shadow form | Space | Shadow form button |

Shadow form changes the fighter's appearance and is visible to both players. It does not change damage or health.

Block lasts 0.24 seconds with a short recovery. Get close enough to land regular attacks. The Hero starts with 100 HP and the Boss with 150 HP. Each fighter charges their special by dealing 40 HP of regular damage. Destructive Death and Monstrous Ground Slam each deal 25 HP across the arena. Jump to dodge either wave. Blocking does not stop them. A simultaneous knockout is a draw.

## Online hosting

The included `render.yaml` defines a Node web service. The server uses the hosting platform's `PORT` automatically.

1. Put the project in a Git repository on a supported Git provider.
2. Sign in to Render and select **New → Blueprint**.
3. Connect the repository and select the branch containing `render.yaml`.
4. Review the settings and deploy the Blueprint.
5. Open the public service address, create a room and share the address and room code.

The Blueprint selects the free web-service plan. Free services can sleep during inactivity, so the first visit may take longer. Review current plan limits before deploying. See [Render’s deployment guide](https://render.com/docs/your-first-deploy).

The server simulates movement at approximately 30 ticks per second. Players continuously send input and receive state, and the browser interpolates movement for rendering. Rooms live in memory and expire after an hour without activity. Restarting the server clears active rooms. Run one server instance because room state is not shared across instances. Static-only hosting cannot run the room API.

## Fighter skeleton

`public/skeleton.js` is a dependency-free module shared by the browser and server. It defines bone lengths, joint-angle poses, interpolation, forward kinematics and capsule hitboxes. Angles are in degrees, with child angles relative to the parent. Local coordinates use SVG's downward Y axis.

```js
import { skeletonFor, activeHitbox } from './public/skeleton.js';

const progress = Math.max(0, Math.min(1, elapsedMs / moveDurationMs));
const bones = skeletonFor({ action: 'kick', crouch: false, y: 0 }, {
  progress, walkWeight: 0, gait: 0, breath: 0
});
const hitbox = activeHitbox('kick', progress, bones); // null outside strike frames
```

The Three.js renderer in `public/arena-3d.js` draws articulated 3D fighters, lighting, shadows and effects using the shared joint poses. Both renderers use the original Temple of Dusk artwork in `public/arena.svg` as their background. The SVG renderer in `public/fighter-rig.js` is the fallback when WebGL is unavailable. `public/motion.js` supplies smoothed movement and timing. The server converts the hand or foot capsule to arena coordinates and checks it against the opponent's body capsules during the strike window. Small swept steps help prevent fast strikes from skipping a contact between ticks.

## Verification

```sh
npm test
```

Tests cover movement, jumping, crouching, blocking, attack range, specials, knockouts and two-client room synchronization.
