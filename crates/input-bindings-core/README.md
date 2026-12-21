# input-bindings-core

Deterministic, device-independent input-binding semantics for reusable applications and games.

The crate owns the portable core model: bindings, boolean contexts, deterministic resolution, conflict analysis, profile deltas, registry validation, persistence/migrations, and platform advisory data. Browser event capture, React configuration UI, and consumer action handlers remain outside the crate.

The TypeScript implementation in the same repository is kept semantically aligned through shared fixtures and deterministic compatibility tests.

Licensed under either Apache-2.0 or MIT, at your option.

## Native gamepad and mouse input

Create a `GamepadPoller` from `runtime.effective_bindings()` and a `GamepadAnalogPoller` from your continuous mappings. Keep both across frames. For each tick, supply the same complete slice of connected `GamepadSnapshot` values in stable device order to both pollers.

- `digital.poll(&pads, &mut runtime, now_ms)` returns ordinary runtime decisions. Advance idle chord timers with `runtime.advance(now_ms)`. Rebuild the poller after replacing bindings.
- `axes.poll(&pads, &mut controller)?` returns changed analog actions. Register each action with its matching kind on `AnalogInputController`. Use `GamepadAxes::Scalar` for one axis or `GamepadAxes::Stick` for a pair. The default deadzone is 0.15. An optional positive exponent shapes magnitude before sensitivity scales it.
- Pass an empty slice on final disconnect or before replacing pollers. Other sources remain active. Reserve `gamepad:<index>:<binding position>` for the adapter. Use a separate source for mouse deltas and clear it after consuming the frame.

See the [shared trace](../../fixtures/analog-gamepad.json) for stick look, scalar zoom and a wildcard button across two pads. Extend its bindings and steps to exercise another mapping in both languages.
