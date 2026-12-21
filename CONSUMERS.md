# Consumer integrations

`input-bindings` owns normalized input, binding resolution, runtime lifecycle, persistence semantics, and reusable configuration UI. A consuming repository must continue to own its semantic actions, defaults, active contexts, and the code that actually performs each action.

The integrations intentionally exercise different application shapes. The integrations below use the self-contained GitHub Pages ESM bridge. New consumers should instead pin an exact commit of the Git distribution branches described in [RELEASES.md](RELEASES.md#git-distribution-branches), so a Pages deploy cannot change their behavior. Consumers must not copy resolver/runtime code locally.

## SceneDetect RS — dense timeline/editor

Repository: `moritzbrantner/scenedetect-rs`

Consumer-owned:

- timeline commands and labels (`previous_boundary`, `add_cut`, `merge_next`, etc.),
- existing default shortcuts and persisted user overrides,
- workbench context activation,
- scene/timeline mutation callbacks.

Shared foundation:

- normalized keyboard input,
- binding/profile resolution,
- text-entry exclusion,
- event consumption,
- reset/release lifecycle,
- semantic dispatch.

The integration deliberately preserves the existing `scenedetect-rs.workbench.keyboard.v1` local-storage data and converts those overrides into a runtime `Profile`. The workbench no longer performs its own key-to-command lookup.

## Tables — normal React application

Repository: `moritzbrantner/tables`

The integration lives only in the GitHub Pages/example application shell. `@moritzbrantner/tables` itself remains input-agnostic.

Consumer-owned:

- `/` → focus pipeline search,
- `g` then `p` → navigate to the pipeline overview,
- the `tablesExample` context,
- React/table state and navigation effects.

Shared foundation:

- logical-key normalization,
- multi-stroke chord timing,
- matched-event consumption,
- text-entry exclusion,
- blur/visibility reset,
- semantic dispatch.

This proves that an ordinary React application can consume the same runtime without moving table state, filtering, selection, layout, or grid-navigation authority into this repository.

## Medieval — game controls

Repository: `moritzbrantner/medieval`

Consumer-owned:

- battle camera movement/projection,
- unit orders and formations,
- pause/simulation behavior,
- WASM battle state,
- physical default controls (WASD/arrows, zoom keys, Space, L/C, 0, P),
- the `battleSandbox` context.

Shared foundation:

- physical-key normalization and matching,
- repeat policy for camera movement/zoom,
- non-repeating command dispatch,
- event consumption,
- release/reset lifecycle,
- semantic dispatch.

The direct browser `keydown` switch is removed; dispatched action ids call back into Medieval-owned functions. No battle-domain or simulation authority moves into `input-bindings`.

## ARPG — gamepad device runtime

Repository: `moritzbrantner/arpg`

ARPG owns its action catalog, movement rules and prompt artwork. It consumes `attachGamepadRuntime` from `input-bindings-web` with:

- digital gamepad bindings resolved through the normal `InputRuntimeController`;
- `analog: { controller, bindings }` for stick/trigger axes, e.g. `{ action: "move", xAxis: 0, yAxis: 1, invertY: true }`; each pad is a separate `AnalogInputController` source, and the dead zone defaults to 0.15;
- `deviceTracker: createActiveDeviceTracker()`, whose `current`/`subscribe` report `keyboardMouse`, `gamepad` or `touch` for device-matched prompts.

A `gamepaddisconnected` event releases everything that pad held before the next frame; polling idles with no pad connected and a reconnect resumes the single loop.

## Angular — localized application shell

Repository: `moritzbrantner/angular`

Consumer-owned:

- semantic navigation action ids and Alt-key defaults,
- the `angularApp` context,
- locale-aware route construction,
- menu/hotkey-overlay open and close behavior,
- the actual Angular Router effects.

Shared foundation:

- logical-key normalization and modifier/AltGraph semantics,
- deterministic action matching,
- matched-event consumption,
- text-entry exclusion,
- blur/visibility reset and release lifecycle,
- semantic dispatch.

The Angular integration removes its local `HotkeyService` and window-level key resolver. The adapter reports `loading`, `ready`, or `error` through a deterministic DOM data attribute so browser acceptance waits for the real shared runtime instead of racing the remote bridge. Loading failures are fail-closed; the application does not silently re-enable a second local resolver.

## Temporary browser bridge

Until the packages are published, browser-only consumers use:

`https://moritzbrantner.github.io/input-bindings/input-bindings-browser.js`

The bridge is a self-contained ESM build of the runtime and browser adapters. It is a dogfood transport, not a separate implementation. Roadmap slice 9 should replace this temporary cross-repository URL dependency with versioned package/release artifacts while retaining the same authority boundaries.

## MMORPG — held gameplay state and fixed-tick intent (planned adoption)

Repository: `moritzbrantner/mmorpg` (tracked there as mmorpg#41; upstream #53)

Consumer-owned:

- the action catalog (movement, jump, targeting, auto-attack, abilities, camera, menus, chat) and keyboard/gamepad defaults,
- the context stack: gameplay, non-blocking overlays such as a map, and modal menu/settings/chat layers,
- retiring held input when opening chat or a modal (`controller.reset("chatOpened")`),
- sampling on its fixed simulation tick and deriving `Move { forward, strafe, facing }`; camera orbit and pointer-delta look stay presentation-owned.

Shared foundation:

- normalized keyboard and gamepad runtime adapters, text-entry exclusion, blur/visibility/disconnect release,
- ordered-context resolution, profiles, and press/release pairing by activation identity,
- `SemanticControlState`, which mirrors runtime dispatches into multi-holder held state (`isHeld`, `axis`) and queues one-shot presses (`drainPresses`) so a tick never misses a press that was released between ticks.
- `attachPressGesture` (web) and `PressGestureTracker` (runtime) for the right button: right-drag emits `dragStart`/`dragMove` deltas for camera orbit and right-click emits `click` at the press position for target selection, with exactly one outcome per press (#93). Camera math and target hit-testing stay consumer-owned; call `handle.cancel()` on context changes. The native client uses the Rust `input_bindings_core::PressGestureTracker` with surface-local coordinates and its own clock (same semantics, shared fixture). Set `holdMinDurationMs` / `hold_min_duration_ms` to tell a long stationary press (`hold`) apart from a click.
- for the native client (mmorpg#41, mmorpg#72), the Rust `input_bindings_core::InputRuntime` and `SemanticControlState` with the same lifecycle: the client feeds normalized key/button down/up strokes with its clock, calls `reset` on focus loss, and changes contexts through the runtime, which retires held actions on each transition.

For native gamepad integration, the client can supply the connected pads each tick to [the Rust pollers](crates/input-bindings-core/README.md). The client owns device enumeration, focus and context policy, and camera integration. A mouse delta and a stick can share one look action. Clear only the mouse contribution after consuming that frame.

`packages/input-bindings-web/test/mmorpg-consumer.test.ts` proves the pattern through the public adapters: keyboard and gamepad produce the same movement intent, several devices hold one action, chat/menu transitions cannot leak gameplay input, non-blocking overlays fall through, and context or profile changes while a key is held cannot strand the action. The binding editor reaches MMORPG settings through the settings repository's composition seam rather than mirrored setting values.

Native editors can now use Rust `profile_from_bindings` to derive a minimal
portable delta after a binding edit or an explicit `apply_conflict_repair`.
The TypeScript core exposes the same `profileFromBindings` operation, reused by
the React workbench. MMORPG #41 consumes this seam; capture, rendering and
character-scoped storage remain consumer responsibilities. Validation and
conflict repair selection remain explicit and unchanged.
