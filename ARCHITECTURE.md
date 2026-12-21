# Architecture

## Authority boundary

`input-bindings-core` defines the canonical semantics for binding resolution, context evaluation, ordered context-stack precedence, conflict classification, and profile application.

The TypeScript implementation exists because web clients need immediate local resolution without crossing a WASM or service boundary for every input event. It is not allowed to invent different semantics: shared fixtures exercise both implementations.

Consumers remain authoritative for their own actions, defaults, boolean context facts, and ordered context stacks. For example, `city-game` may declare `camera.rotate`; a timeline editor may declare `frame.next`. This repository must not know what either action does or decide when an application opens a menu, dialog, editor mode, or gameplay overlay.

Platform adapters translate raw input into normalized binding values. They do not execute application actions and they do not own precedence rules.

## Binding model

A binding contains a stable binding id, semantic action id, one or more normalized input strokes, an optional context expression, and an explicit integer priority.

Keyboard bindings distinguish logical keys from physical positions. A logical `z` follows the produced key value on the user's layout; a physical key follows its position/code. Consumers can therefore choose behavior appropriate for text-oriented shortcuts or positional game controls.

`AltGraph` is represented independently rather than being silently collapsed into `Ctrl+Alt`. This prevents common European keyboard layouts from accidentally triggering unrelated shortcuts while entering characters.

Recognized pointer gestures are `pointer`-class strokes (`{ device: "gesture", gesture: { kind, ... } }`) and must be a binding's only stroke. Omitting a slash/swipe/drag/two-finger-swipe direction, a pinch direction, or a circle/rotate orientation matches any value. See [ADR 0002](docs/adr/0002-gesture-bindings.md) for the resolution order.

## Context model

Boolean contexts are application-owned facts such as `editorFocused`, `textInputFocused`, `gameplay`, `menuOpen`, or `unitSelected`. Bindings use an expression tree made from `always`, `context`, `not`, `all`, and `any`. The core only evaluates names supplied by the consumer; it does not own global mutable context state.

Ordered context stacks add precedence without replacing those facts. Stack layers are application-owned and ordered from lowest to highest authority. Layer ids are merged into the boolean context set while a stack-aware resolution is evaluated, so a binding can combine layer ownership with independent facts such as `selectionExists`.

A binding is owned by the highest stack layer that it references positively in its `when` expression. References below a logical `not` do not grant ownership; double negation restores positive ownership. Bindings with no positive stack-layer reference are fallback/global bindings below every explicit layer.

A normal layer overrides lower layers only when it has a matching candidate, allowing overlays such as an inventory to override a few controls while gameplay continues to receive the rest. A layer declared with `blocksLower` creates a modal barrier: bindings owned by lower layers, including fallback/global bindings, are not eligible until that layer is removed.

The reusable TypeScript `ContextStack` is only a state helper for consumers. Canonical semantics operate on snapshots, and Rust/TypeScript resolvers must agree for the same snapshot. Duplicate layer ids are permitted so independently nested owners can push and pop the same semantic context without requiring a global singleton owner.

## Deterministic resolution

For a supplied input sequence and active boolean context set, the base resolver:

1. Ignores bindings whose context expression is false.
2. Keeps bindings whose input sequence is an exact match or has the supplied sequence as a prefix.
3. If any longer sequence remains, returns `pending`. The caller applies its chosen chord timeout policy without the core guessing timing behavior.
4. For exact matches, ranks by explicit priority first and context specificity second.
5. If top-ranked bindings map to different actions, returns `ambiguous` rather than choosing by registration order.
6. If top-ranked bindings all map to the same action, chooses the lexicographically smallest binding id solely to make the result deterministic.

Stack-aware resolution inserts one step before ordinary binding rank: among sequence-prefix candidates that satisfy their boolean expressions, only candidates at the highest eligible stack depth are retained. A `blocksLower` barrier first removes candidates below the barrier. Chord exact/prefix handling and ordinary priority/specificity ranking then operate only inside that selected layer. Consequently, a higher-layer chord leader cannot be stolen by a lower-layer exact binding, and a large explicit priority cannot jump across stack layers.

Registration order is never semantic. Stack order, boolean facts, binding values, and explicit binding metadata are the only inputs to resolution.

## Runtime lifecycle

The runtime controller remains responsible for input-down/up state, repeats, chord timeout/cancellation, event-consumption decisions, reset safety, and semantic dispatch evidence. Consumers may provide both `getActiveContexts` and an optional `getContextStack`; the controller snapshots both for each decision and delegates precedence to the canonical resolver.

Changing the application stack is therefore not an implicit dispatch operation. Consumers remain authoritative for when layers are pushed or popped. Press/release lifecycle remains paired by normalized input identity so a later context change does not strand an already active press.

The Rust `InputRuntime` (`input-bindings-core`) is the native counterpart for consumers without a browser. It takes normalized `InputStroke` down/up events and a caller-owned millisecond clock instead of a scheduler: a due chord timeout fires from `advance(now_ms)` or before the next input event, so fixed-tick consumers stay deterministic and no platform crate (such as winit) enters the core. It holds its context snapshot itself, so its context methods (`set_active_contexts`, `set_context_stack`, `push_context`, `pop_context`) are the consumer's explicit transition and retire every held action with reset reason `contextChanged`, the same retirement a browser consumer performs with `reset` on a transition. The shared `fixtures/runtime-lifecycle.json` runs against both runtimes. Gestures stay on the browser recognizer path.

## Held control state

Games often sample input on a fixed simulation tick instead of reacting to each dispatch. `SemanticControlState` is the consumer-side bridge: it applies runtime dispatches, tracks which semantic actions are held and by which bindings (several devices may hold one action), exposes `axis(negative, positive)` for digital axes, and queues presses so one-shot actions pressed and released between ticks are sampled exactly once. It never interprets actions or reads clocks. Releases come from the runtime's activation pairing and reset lifecycle, so blur, hidden visibility, device disconnect, explicit retirement on context transitions, and profile changes cannot strand held state. Gestures count only as presses.

## Continuous analog input

Continuous input is a sibling runtime path, not another `InputStroke` variant. The discrete resolver remains authoritative for keys, buttons, chords, conflict ranking, and press/release lifecycle. Analog sources instead publish normalized `Axis1D` or `Axis2D` values directly to semantic analog action ids.

The Rust and TypeScript implementations of `AnalogInputController` own only normalization, stable multi-source aggregation, and source release/reset behavior. Multiple sources for one semantic axis are combined in UTF-16 code-unit order by source id and clamped to the normalized range, so touch look and gyroscope look can contribute to the same `game.look` channel without either adapter knowing application camera behavior.

`fixtures/analog-gamepad.json` replays the same frames in both runtimes. Each binding samples pads in caller order. A disconnect clears missing sources in first-seen order after the connected pads have updated. Digital strokes use sorted stroke identities and only dispatch on edges. Axis presses include the threshold and release at or below the deadzone.

Consumers remain authoritative for what an analog action means and when a source is enabled. A game may interpret `game.move` as a movement vector and `game.look` as camera angular velocity; this repository does not integrate position, rotate a camera, or invent gameplay context. Adapters should be attached/detached when the consumer's context permits them rather than adding a second hidden context resolver.

Pointer/touch adapters normalize virtual sticks and touch-look regions. Motion input uses browser gyroscope rotation-rate data, applies screen-orientation normalization plus configurable deadzone/sensitivity/smoothing, and feeds the same semantic look axis. Motion permission is always requested explicitly from a user action; merely rendering settings never prompts for sensor access.

## Pointer strokes

Pointer gestures start from one capture path shared by mouse, touch, and pen. The TypeScript `PointerStrokeTracker` owns the stroke lifecycle (`start`, `update`, `complete`, `cancel`) and records element-local samples relative to the surface rectangle frozen at stroke start, while retaining raw viewport coordinates and timestamps as evidence. Stroke time never runs backwards: out-of-order or non-finite timestamps contribute a zero delta.

The tracker is single-pointer by default. A pointer that begins while the active limit is reached is ignored rather than displacing the current stroke, and a repeated start for an already active pointer id cancels the stale stroke as `superseded`. Multi-pointer interpretation is deliberately not part of capture.

`attachPointerStrokeCapture` adapts browser Pointer Events to the tracker. It captures the pointer, cancels on `pointercancel`, `lostpointercapture`, window blur, hidden visibility, and detach, and finishes a stroke before releasing capture so the browser's release notification cannot cancel a completed stroke. Coalesced events follow an explicit policy: ignored by default, or included in the order the browser returns them. Capture never recognizes gestures, hit-tests application objects, or dispatches actions.

## Gesture features and primitives

`extractStrokeFeatures` turns a captured stroke into deterministic metrics: duration, displacement, path length, maximum travel, bounds and aspect ratio, straightness, start/end/displacement angles, average speed, peak speed over an explicit minimum window, signed turning, closure, orientation, and an equidistant resampled path plus its centroid/scale-normalized form. Shape metrics use the resampled path so sampling density (dense mouse versus sparse touch events) does not change them. Features read only the provided samples and never a clock.

`recognizeGesturePrimitives` classifies one completed single-pointer stroke into `circle`, `slash`, `swipe`, `drag`, `hold`, and `tap`. Every threshold is an explicit, overridable value in CSS pixels, milliseconds, px/ms, degrees, or unitless ratios; shape criteria use ratios so they are translation and scale invariant above minimum sizes. Every satisfied primitive is reported, most specific first, with parameters such as direction, speed class, orientation, closure, center, radius, and bounds. Scores are relative margins past each gating threshold and are evidence only; they never reorder candidates. Stationary strokes between the tap and hold limits deliberately match neither.

Recognition does not decide what a slash hits, what a circle encloses, or whether an object was caught. It returns path and bounds evidence for the consumer to interpret.

### Multi-pointer gestures

`MultiPointerTracker` groups exactly two concurrent pointers into a session, separately from single-pointer strokes and from virtual-stick aggregation. Pointers are ordered by id, so centroid, translation, scale, and rotation never depend on which finger arrived first; movement before the pair forms is not counted. Pinch (|ln scale|), rotation (degrees), and pan (centroid pixels) each activate at an explicit threshold and deactivate only below a lower one, so values hovering at a boundary cannot flicker. Lifting either pointer completes the session; cancelling either pointer, losing capture, blur, hidden visibility, or detach cancels it, and cancelled sessions never produce gestures. Update events expose continuous metrics for consumer behavior such as camera zoom; a completed session's active modes resolve as `pinch` (in/out), `rotate` (orientation), and `twoFingerSwipe` (direction) bindings through the same `handleGesture` path. `attachMultiPointerGestures` adapts browser Pointer Events; composed with `attachGestureRuntime({ cancelOnAdditionalPointer: true })` on the same element, a second finger cancels the single-pointer stroke as `multiPointer` and the pair takes over.

### Symbol templates

`recognizeGestureSymbols` compares a single stroke against named templates without any learned model: resample to 64 points, translate the centroid to the origin, scale uniformly by the longer bounds side, and compare mean point distance. Rotation and direction are explicit per-template policies (`fixed`/`invariant`, `directed`/`either`); an invariant template aligns the indicative angle and then runs a bounded, fixed-precision rotation search. Every template is ranked closest first with ties ordered by template id, never registration order, and each candidate reports its distance, score, acceptance against the template's `maxDistance`, fitted rotation, reversal, and provenance. Templates are validated and normalized once by `compileGestureTemplates`; they never contain application actions and are never adapted from user input. `analyzeGestureTrace` places accepted symbols before primitive matches, so a bound rune wins over the drag the same stroke also satisfies.

### Mobile gesture zones

A mobile overlay gesture zone is geometry and activation scope, not gesture semantics. A zone either drives an analog look action or, when it declares a `gestureContext`, captures strokes that begin inside it and feeds them to the same recognizer and `handleGesture` path used by unrestricted surfaces, with the zone's context active for that gesture only (a non-blocking top layer when a context stack is in use). Bindings scope themselves to a zone through ordinary `when` expressions, so the same authored gesture resolves identically on a desktop surface and in a zone unless a zone-scoped binding outranks it.

The zone constrains where a stroke starts, not where it ends: pointer capture keeps a stroke that leaves the zone alive, and it is recognized normally on release. Orientation/layout changes and edits to other controls keep an active stroke because the zone's capture stays attached to the same element and the stroke surface is frozen at start. Pointer cancellation, lost capture, blur, removing the zone, or changing its gesture context cancels the stroke; gestures never hold actions, so cancellation cannot leave one active.

### Gesture traces and replay

A gesture trace (`input-bindings/gesture-trace` v1) is a saved stroke: pointer type, surface size, and element-local samples rounded to 0.01 px and 0.1 ms relative to the first sample, serialized with a fixed key order so the same trace always produces the same bytes. `analyzeGestureTrace` replays a trace through recognition without real-time input, and `scaleGestureTrace` replays it at another presentation size; shape decisions are scale invariant above the minimum sizes, while tap/hold stationary tolerances are deliberately absolute pixels.

The Pages gesture lab recognizes live input from the same rounded trace it would export, so a replayed export reaches the same decision as the live stroke. Recording is explicit: nothing is retained until **Record** is on. To promote a capture into a regression fixture, export it, give it a descriptive `id`, and save it as `packages/input-bindings-runtime/test/fixtures/traces/<id>.json`; the runtime tests replay every saved trace against its recorded `expected` primitives and matches, at its original and at scaled sizes.

`InputRuntimeController.handleGesture` resolves recognized gestures through the normal context/profile path using the canonical gesture candidate order, dispatching press then release with the matched pattern and the recognizer's evidence attached. `attachGestureRuntime` composes capture, recognition (primitives by default, or a supplied recognizer), and `handleGesture`, so consumers need no gesture-specific dispatcher.

## Conflict analysis

Conflict reporting is separate from runtime resolution because users need explanations, not merely a winning action. The analyzer distinguishes duplicate bindings, equal-rank exact ambiguities, intentional/contextual exact overrides, chord-prefix overlaps, and potential conflicts when a context expression is too large for exhaustive analysis.

For expressions containing at most 16 distinct context names, overlap is proven by exhaustive boolean assignment and a witness set of active contexts is returned. If that bound is exceeded, the analyzer fails conservatively: it reports a potential conflict instead of claiming the bindings are compatible.

The current analyzer is intentionally stack-agnostic because a registry does not necessarily know every runtime stack a consumer may construct. Ordered stack semantics may make a reported overlap safe at runtime, but the analyzer must not silently assume a particular ordering. A future stack-aware conflict-repair layer may accept explicit stack relationships as additional evidence while keeping the portable registry analysis conservative.

## Profiles

Defaults remain owned by each consuming project. A user profile stores only `add`, `remove`, and `replace` patches against those defaults. Applying a profile is deterministic and returns diagnostics for stale removals/replacements, id mismatches, and add collisions. Invalid patches do not silently mutate another binding.

Portable configuration schema and explicit migrations preserve this delta-based model rather than copying every default binding into user storage.

## Platform-specific reserved shortcuts

OS/browser-reserved combinations are not encoded into core resolution rules. They are environment facts and sometimes advisory rather than universally forbidden. The platform-conflict catalog reports them to configuration UIs while leaving the deterministic binding model portable.
