# 03 · Movement and controls

The goal is movement that feels smooth, responsive and predictable, the standard modern
third-person shooters set. Every number below is a **starting value** that lives in config and
gets tuned by playing. None of them is final.

## Controls (keyboard and mouse)

| Input | Action | Notes |
| --- | --- | --- |
| W A S D | Move | Relative to where the camera looks |
| Mouse | Look and aim | Raw mouse movement, sensitivity setting |
| Left click | Fire | Hold for automatic weapons |
| Right click | Aim down sights | Hold by default; toggle is a setting |
| Shift | Sprint | Hold by default; toggle is a setting. Can't fire while sprinting |
| Ctrl or C | Crouch | Press while sprinting to slide |
| Z | Prone | Press again to stand |
| Space | Jump | Vaults instead when facing low cover |
| Q | Elemental power | Unchanged |
| R | Reload | From P2 |
| 1, 2, scroll | Switch weapon | From P2 |
| F | Interact | Doors, elevator buttons, ziplines, loot (P6) |
| Alt | Swap shoulder | Camera moves to the other side |
| Tab | Map | From P3 |

In the air the same keys change meaning: W dives, S brakes, A/D steer (spec in
[07-match-flow.md](07-match-flow.md#3--drop)).
| Esc | Pause menu, free the mouse | Single player pauses; online won't |

All keys can be rebound in settings and are stored in `localStorage`.

## Stances and speeds

| State | Speed (m/s) | Fire? | Hitbox height | Notes |
| --- | --- | --- | --- | --- |
| Stand, walk (while aiming) | 3.0 | yes, accurate | 1.80 | |
| Stand, run (default) | 5.0 | yes | 1.80 | |
| Sprint | 7.0 | no | 1.80 | 0.15 s to raise the weapon after |
| Crouch | 2.5 | yes, more accurate | 1.20 | |
| Prone | 1.0 | yes, most accurate | 0.45 | 0.5 s to get down or up |
| Slide | starts at 8.5, slows over 0.7 s | yes | 0.90 | Only from sprint; 1.0 s cooldown |

Each fighter's `speed` in `characters.ts` becomes a multiplier on these (for example Kael 1.05,
Nyra 0.95), so the character identity stays.

## Feel rules

- **Acceleration, not instant speed.** Ground acceleration about 40 m/s², friction about
  30 m/s². Reaching full run speed takes about 0.12 s. That is quick enough to feel responsive
  and slow enough to look physical.
- **Air control is reduced:** 30% of ground acceleration in the air.
- **Jump:** 1.1 m high, gravity 22 m/s² (stronger than real, so jumps don't float). No double
  jump. Landing from more than 4 m costs health.
- **Vault:** cover between 0.5 m and 1.3 m high, in front, within 1 m: Space plays a 0.4 s
  vault over it.
- **Stairs and slopes:** step up to 0.35 m automatically, walk slopes up to 45°.
- **Coyote time:** a jump still works for 0.1 s after walking off an edge. Inputs pressed up to
  0.1 s early are remembered (input buffering). Both make controls feel fair.

## Getting around the city

- **Doors:** open with F, or by walking into them while sprinting. They swing both ways and
  block bullets while closed. An open door is a sound cue to anyone nearby.
- **Elevators:** a call button with F. The car travels at 6 m/s between its stops (lobby,
  featured floor, roof) with doors that close for 1 s first. You can be shot through the open
  doors, so elevators are fast but risky. Stairs are always there as the safe option.
- **Ziplines:** press F near the top anchor. You slide at 16 m/s, can look and shoot with the
  sidearm only, and can drop off at any time with Space. Taking damage doesn't knock you off.
- **Ladders:** walk into one to climb at 3 m/s. You can't shoot while climbing.
- **Falling:** jumping off a 3-storey roof costs health (above 4 m). Falling more than 25 m
  without a parachute is lethal. Parachutes are only for the drop.

## Camera

- **Over the right shoulder** on a spring arm: 3.2 m behind, 0.6 m right, 1.65 m up (when
  standing). It follows the stance height smoothly.
- **Never through walls.** A sphere is cast from the head to the camera position every frame,
  and the camera stops in front of anything solid. This fixes the clipping the current camera has.
- **Aim down sights:** FOV goes from 75° to 50° in 0.15 s, the arm shortens to 1.6 m, and
  sensitivity scales with FOV so aim feels the same.
- **Sprint FOV:** +5°, eased.
- **Shoulder swap** with Alt, eased over 0.2 s.
- **Aim stays true:** bullets fire from the weapon toward the point under the crosshair. If
  something is between the weapon and that point (a corner the camera sees past), the shot hits
  that thing. The crosshair shows a blocked marker so this is never a surprise.

## Shooting feel

- **Spread** grows per shot and shrinks back when you stop. Base spread depends on stance:
  standing, crouching and prone get tighter, and moving or jumping gets wider.
- **Recoil:** each weapon has a fixed vertical kick pattern with a small random sideways part.
  It is learnable, which rewards practice.
- **Feedback:** a hit marker on every hit, a different marker and sound for headshots, and a
  damage number. Hits on you show a direction indicator.
- **Headshots** deal 1.75× damage, using the stance hitboxes from P0.

## Cars

About a dozen of each island's parked cars can be driven (the rest stay as cover). Rules in
`src/sim/vehicle.ts`, numbers in `VEHICLE` (`src/config.ts`), the model in
`src/view/vehicle-model.ts`.

- **Get in / out:** `E`, or the round Drive button on a phone, within `enterReach` (2.2 m) of a
  free car while standing on the ground. "[E] Drive" shows under the crosshair when you can.
  You get out beside the driver's door, or the first clear side.
- **Driving is arcade-style:** push the way you want to go, relative to the camera. The car
  steers toward it (less sharply at speed); point well behind it and it brakes, then reverses.
  A chase camera swings back behind the car when you stop looking around.
- **At the wheel** you can't shoot, use your power or jump. You sit low: the doors cover your
  body, but your head shows above them and can be shot. The zone still hurts you.
- **Solid:** cars stop at walls, buildings and other cars (the physics engine slides them
  along), won't climb anything steeper than `maxClimb` or drive into the sea, and fighters
  can't walk through them. Bullets and sight lines stop at them, like any cover.
- **Running someone over:** above `hitSpeed` (6 m/s) a car throws a fighter clear and deals
  `hitDamagePerSpeed` × its speed, credited to the driver. Slower, it just stops at them.
- **Bots** don't drive yet. Drivable cars move, so they aren't baked into the bots'
  navigation mesh: a bot that walks into one slides along it like any wall.

## Bots must play by the same rules

Bots use the same `Controls` as the player. They can't do anything you can't. They get
reaction delay and aim error instead of different physics. In P1 bots learn: sprint when
far from the zone, crouch behind cover when hurt, jump or vault obstacles in their path, and
slide when rushing.

## Feel checklist (P1 exit)

Played by the owner on the test course, each must be true:

- [ ] Starting and stopping feels instant but not robotic.
- [ ] Turning while running doesn't feel slippery.
- [ ] Sprint → slide → crouch-shoot flows without a hitch.
- [ ] Jumping onto a 1 m crate works on the first try.
- [ ] Vaulting a window never gets stuck.
- [ ] Walking up and down stairs is smooth, with no bouncing.
- [ ] The camera never goes inside a wall, even backed into a corner.
- [ ] Aim down sights → shoot → release feels snappy.
- [ ] At 30 fps the movement distances are the same as at 60 fps.
- [ ] Gliding is easy to steer onto a 10 m × 10 m rooftop on the first try.
- [ ] Riding a zipline and dropping off it feels smooth.
- [ ] Elevator rides never trap you or push you through the floor.
