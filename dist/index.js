export * from "./analog.js";
export * from "./device-tracker.js";
export * from "./gesture-runtime.js";
export * from "./multi-pointer.js";
export * from "./pointer-stroke.js";
export * from "./press-gesture.js";
import { inputStrokeIdentity, } from "@moritzbrantner/input-bindings";
import { applyAxis1DCurve, applyAxis2DCurve, scaleAxis1D, scaleAxis2D, applyAxis1DDeadzone, applyAxis2DDeadzone, } from "@moritzbrantner/input-bindings-runtime";
const GAMEPAD_ACTIVITY_THRESHOLD = 0.5;
const DEFAULT_GAMEPAD_DEADZONE = 0.15;
const MODIFIER_ONLY_KEYS = new Set(["Alt", "AltGraph", "Control", "Meta", "Shift"]);
const MODIFIER_ONLY_CODES = new Set([
    "Alt",
    "AltLeft",
    "AltRight",
    "Control",
    "ControlLeft",
    "ControlRight",
    "Meta",
    "MetaLeft",
    "MetaRight",
    "Shift",
    "ShiftLeft",
    "ShiftRight",
]);
export function isModifierOnlyKeyboardValue(value, mode = "logical") {
    return mode === "physical" ? MODIFIER_ONLY_CODES.has(value) : MODIFIER_ONLY_KEYS.has(value);
}
export function keyboardEventToStroke(event, options = {}) {
    const { mode = "logical", altGraph = "distinct", ignoreComposing = true, ignoreModifierOnly = true, respectDefaultPrevented = true, } = options;
    if (ignoreComposing && event.isComposing) {
        return null;
    }
    if (respectDefaultPrevented && event.defaultPrevented) {
        return null;
    }
    if (ignoreModifierOnly && isModifierOnlyKeyboardValue(event.key)) {
        return null;
    }
    if (event.key === "Unidentified" || event.key === "Process") {
        return null;
    }
    const altGraphActive = event.getModifierState?.("AltGraph") ?? event.key === "AltGraph";
    const modifiers = {
        ctrl: event.ctrlKey,
        alt: event.altKey,
        shift: event.shiftKey,
        meta: event.metaKey,
        altGraph: altGraphActive,
    };
    if (altGraphActive && altGraph === "distinct") {
        modifiers.ctrl = false;
        modifiers.alt = false;
    }
    return {
        key: mode === "physical"
            ? { kind: "physical", value: event.code }
            : { kind: "logical", value: normalizeLogicalKey(event.key) },
        modifiers,
    };
}
export function mouseEventToStroke(event) {
    return event.defaultPrevented ? null : mouseButtonStroke(event);
}
// The adapters pass DOM events straight through: their fields are prototype getters, so a
// spread copy would lose the button, deltas and modifiers.
function mouseButtonStroke(event) {
    if (!Number.isInteger(event.button) || event.button < 0) {
        return null;
    }
    return {
        device: "mouseButton",
        button: event.button,
        modifiers: modifiersFromEvent(event),
    };
}
export function wheelEventToStroke(event) {
    return event.defaultPrevented ? null : wheelStroke(event);
}
function wheelStroke(event) {
    const horizontal = Math.abs(event.deltaX);
    const vertical = Math.abs(event.deltaY);
    if (horizontal === 0 && vertical === 0) {
        return null;
    }
    let direction;
    if (vertical >= horizontal) {
        direction = event.deltaY < 0 ? "up" : "down";
    }
    else {
        direction = event.deltaX < 0 ? "left" : "right";
    }
    return {
        device: "wheel",
        direction,
        modifiers: modifiersFromEvent(event),
    };
}
export function normalizeLogicalKey(key) {
    if (key === " ") {
        return "Space";
    }
    if (key === "Esc") {
        return "Escape";
    }
    if (key.length === 1) {
        return key.toLowerCase();
    }
    return key;
}
export function isTextEntryTarget(target) {
    if (typeof target !== "object" || target === null) {
        return false;
    }
    const candidate = target;
    const tagName = candidate.tagName?.toUpperCase();
    if (tagName === "INPUT" || tagName === "TEXTAREA" || tagName === "SELECT") {
        return true;
    }
    if (candidate.isContentEditable) {
        return true;
    }
    const role = candidate.role ?? candidate.getAttribute?.("role");
    return role === "textbox" || role === "searchbox" || role === "combobox";
}
export function attachKeyboardRuntime(controller, options = {}) {
    const globals = globalThis;
    const keyTarget = options.keyTarget ?? globals.window;
    if (!keyTarget) {
        throw new Error("attachKeyboardRuntime requires a keyTarget outside a browser environment");
    }
    const focusTarget = options.focusTarget ?? globals.window;
    const visibilityTarget = options.visibilityTarget ?? globals.document;
    const ignoreTextEntry = options.ignoreTextEntry ?? false;
    const resetOnBlur = options.resetOnBlur ?? true;
    const resetOnHidden = options.resetOnHidden ?? true;
    const resetOnDetach = options.resetOnDetach ?? true;
    const pressedStrokes = new Map();
    const applyConsumption = (event, decision) => {
        if (!decision.consumed) {
            return;
        }
        event.preventDefault?.();
        if (options.stopPropagation) {
            event.stopPropagation?.();
        }
    };
    const currentMode = () => typeof options.mode === "function" ? options.mode() : (options.mode ?? "logical");
    const normalize = (event, overrides = {}) => keyboardEventToStroke(event, {
        ...options.keyboardOptions,
        mode: currentMode(),
        ...overrides,
    });
    const eventIdentity = (event) => event.code || event.key;
    const release = (identity) => {
        const stroke = pressedStrokes.get(identity);
        if (stroke) {
            pressedStrokes.delete(identity);
            controller.handleKeyUp(stroke);
        }
    };
    const onKeyDown = (rawEvent) => {
        const event = rawEvent;
        if (ignoreTextEntry && isTextEntryTarget(event.target)) {
            return;
        }
        const identity = eventIdentity(event);
        if (!event.repeat) {
            // A fresh press of a key still recorded as down means its keyup was lost.
            release(identity);
        }
        const existingStroke = pressedStrokes.get(identity);
        const stroke = existingStroke ?? normalize(event);
        if (!stroke) {
            return;
        }
        if (!existingStroke) {
            pressedStrokes.set(identity, structuredClone(stroke));
        }
        const decision = controller.handleKeyDown(stroke, { repeat: Boolean(event.repeat) });
        applyConsumption(event, decision);
    };
    const onKeyUp = (rawEvent) => {
        const event = rawEvent;
        const identity = eventIdentity(event);
        const storedStroke = pressedStrokes.get(identity);
        pressedStrokes.delete(identity);
        const stroke = storedStroke ??
            normalize(event, {
                ignoreComposing: false,
                respectDefaultPrevented: false,
            });
        if (stroke) {
            applyConsumption(event, controller.handleKeyUp(stroke));
        }
        if (event.key === "Meta") {
            // macOS sends no keyup for keys released while Command is held, so none can stay held.
            for (const held of [...pressedStrokes.keys()]) {
                release(held);
            }
        }
    };
    const reset = (reason) => {
        pressedStrokes.clear();
        controller.reset(reason);
    };
    const onBlur = () => {
        if (resetOnBlur) {
            reset("blur");
        }
    };
    const onVisibilityChange = () => {
        if (resetOnHidden &&
            (visibilityTarget?.hidden === true || visibilityTarget?.visibilityState === "hidden")) {
            reset("hidden");
        }
    };
    keyTarget.addEventListener("keydown", onKeyDown);
    keyTarget.addEventListener("keyup", onKeyUp);
    focusTarget?.addEventListener("blur", onBlur);
    visibilityTarget?.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
        keyTarget.removeEventListener("keydown", onKeyDown);
        keyTarget.removeEventListener("keyup", onKeyUp);
        focusTarget?.removeEventListener("blur", onBlur);
        visibilityTarget?.removeEventListener("visibilitychange", onVisibilityChange);
        pressedStrokes.clear();
        if (resetOnDetach) {
            controller.reset("detached");
        }
    };
}
export function attachMouseRuntime(controller, options = {}) {
    const globals = globalThis;
    const target = options.target ?? globals.window;
    if (!target) {
        throw new Error("attachMouseRuntime requires a target outside a browser environment");
    }
    const focusTarget = options.focusTarget ?? globals.window;
    const visibilityTarget = options.visibilityTarget ?? globals.document;
    const ignoreTextEntry = options.ignoreTextEntry ?? false;
    const resetOnDetach = options.resetOnDetach ?? true;
    const pressed = new Map();
    const applyConsumption = (event, decision) => {
        if (!decision.consumed) {
            return;
        }
        event.preventDefault?.();
        if (options.stopPropagation) {
            event.stopPropagation?.();
        }
    };
    const onMouseDown = (rawEvent) => {
        const event = rawEvent;
        if (ignoreTextEntry && isTextEntryTarget(event.target)) {
            return;
        }
        if ((options.respectDefaultPrevented ?? true) && event.defaultPrevented) {
            return;
        }
        const stroke = mouseButtonStroke(event);
        if (!stroke) {
            return;
        }
        pressed.set(event.button, structuredClone(stroke));
        applyConsumption(event, controller.handleInputDown(stroke));
    };
    const onMouseUp = (rawEvent) => {
        const event = rawEvent;
        const stroke = pressed.get(event.button) ?? mouseButtonStroke(event);
        pressed.delete(event.button);
        if (!stroke) {
            return;
        }
        applyConsumption(event, controller.handleInputUp(stroke));
    };
    const onWheel = (rawEvent) => {
        const event = rawEvent;
        if (ignoreTextEntry && isTextEntryTarget(event.target)) {
            return;
        }
        if ((options.respectDefaultPrevented ?? true) && event.defaultPrevented) {
            return;
        }
        const stroke = wheelStroke(event);
        if (!stroke) {
            return;
        }
        const down = controller.handleInputDown(stroke);
        controller.handleInputUp(stroke);
        applyConsumption(event, down);
    };
    const releasePressed = () => {
        const strokes = [...pressed.values()];
        pressed.clear();
        for (const stroke of strokes) {
            controller.handleInputUp(stroke);
        }
    };
    const onVisibilityChange = () => {
        if (visibilityTarget?.hidden === true || visibilityTarget?.visibilityState === "hidden") {
            releasePressed();
        }
    };
    target.addEventListener("mousedown", onMouseDown);
    target.addEventListener("mouseup", onMouseUp);
    target.addEventListener("wheel", onWheel, { passive: false });
    focusTarget?.addEventListener("blur", releasePressed);
    visibilityTarget?.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
        focusTarget?.removeEventListener("blur", releasePressed);
        visibilityTarget?.removeEventListener("visibilitychange", onVisibilityChange);
        target.removeEventListener("mousedown", onMouseDown);
        target.removeEventListener("mouseup", onMouseUp);
        target.removeEventListener("wheel", onWheel, { passive: false });
        pressed.clear();
        if (resetOnDetach) {
            controller.reset("mouseDetached");
        }
    };
}
export function attachGamepadRuntime(controller, options = {}) {
    const globals = globalThis;
    const getGamepads = options.getGamepads ?? (() => globals.navigator?.getGamepads?.() ?? []);
    const scheduler = options.scheduler ?? defaultFrameScheduler(globals);
    const eventTarget = options.eventTarget ?? globals.window;
    const resetOnDetach = options.resetOnDetach ?? true;
    let bindingsRevision = controller.bindingsRevision;
    let triggers = gamepadTriggers(controller.effectiveBindings);
    const active = new Map();
    const analogSources = new Map();
    let stopped = false;
    // Defined only while a poll is scheduled; polling idles when no pad is connected.
    let frame;
    const connectedPads = (excludeIndex) => getGamepads().filter((gamepad) => gamepad !== null && gamepad.connected !== false && gamepad.index !== excludeIndex);
    const sample = (gamepads) => {
        if (bindingsRevision !== controller.bindingsRevision) {
            // The change already released every held action; keep the state of triggers that remain,
            // so a button held across it does not press again.
            bindingsRevision = controller.bindingsRevision;
            triggers = gamepadTriggers(controller.effectiveBindings);
            const remaining = new Set(triggers.map(inputStrokeIdentity));
            for (const identity of [...active.keys()]) {
                if (!remaining.has(identity)) {
                    active.delete(identity);
                }
            }
        }
        for (const trigger of triggers) {
            const identity = inputStrokeIdentity(trigger);
            const isActive = active.has(identity);
            const nextActive = gamepadStrokeActive(trigger, gamepads, isActive);
            if (!isActive && nextActive) {
                active.set(identity, structuredClone(trigger));
                controller.handleInputDown(trigger);
            }
            else if (isActive && !nextActive) {
                const stored = active.get(identity);
                active.delete(identity);
                if (stored) {
                    controller.handleInputUp(stored);
                }
            }
        }
        sampleAnalog(gamepads);
        if (options.deviceTracker && gamepads.some(gamepadHasActivity)) {
            options.deviceTracker.markActive("gamepad");
        }
    };
    const sampleAnalog = (gamepads) => {
        if (!options.analog) {
            return;
        }
        const analog = options.analog.controller;
        const seen = new Set();
        options.analog.bindings.forEach((binding, bindingIndex) => {
            for (const gamepad of gamepads) {
                if (binding.gamepad !== undefined && gamepad.index !== binding.gamepad) {
                    continue;
                }
                const sourceId = `gamepad:${gamepad.index}:${bindingIndex}`;
                seen.add(sourceId);
                analogSources.set(sourceId, binding.action);
                const deadzone = binding.deadzone ?? DEFAULT_GAMEPAD_DEADZONE;
                if ("axis" in binding) {
                    const value = applyAxis1DDeadzone(finiteAxis(gamepad.axes[binding.axis]), deadzone);
                    const curved = binding.exponent === undefined ? value : applyAxis1DCurve(value, binding.exponent);
                    analog.setAxis1D(sourceId, binding.action, scaleAxis1D(curved, binding.sensitivity ?? 1));
                }
                else {
                    const y = finiteAxis(gamepad.axes[binding.yAxis]);
                    const value = applyAxis2DDeadzone({ x: finiteAxis(gamepad.axes[binding.xAxis]), y: binding.invertY ? -y : y }, deadzone);
                    const curved = binding.exponent === undefined ? value : applyAxis2DCurve(value, binding.exponent);
                    analog.setAxis2D(sourceId, binding.action, scaleAxis2D(curved, binding.sensitivity ?? 1));
                }
            }
        });
        for (const [sourceId, action] of [...analogSources]) {
            if (!seen.has(sourceId)) {
                analogSources.delete(sourceId);
                analog.clearSource(sourceId, action);
            }
        }
    };
    const poll = () => {
        frame = undefined;
        if (stopped) {
            return;
        }
        const gamepads = connectedPads();
        sample(gamepads);
        if (gamepads.length > 0) {
            schedule();
        }
    };
    const schedule = () => {
        if (!stopped && frame === undefined) {
            frame = scheduler.requestFrame(poll);
        }
    };
    const onConnected = () => schedule();
    const onDisconnected = (event) => {
        // Release what the departed pad held now rather than on the next frame;
        // the browser may still list it until then.
        sample(connectedPads(event.gamepad?.index));
    };
    eventTarget?.addEventListener("gamepadconnected", onConnected);
    eventTarget?.addEventListener("gamepaddisconnected", onDisconnected);
    schedule();
    return () => {
        stopped = true;
        eventTarget?.removeEventListener("gamepadconnected", onConnected);
        eventTarget?.removeEventListener("gamepaddisconnected", onDisconnected);
        if (frame !== undefined) {
            scheduler.cancelFrame(frame);
            frame = undefined;
        }
        for (const stroke of active.values()) {
            controller.handleInputUp(stroke);
        }
        active.clear();
        for (const [sourceId, action] of analogSources) {
            options.analog?.controller.clearSource(sourceId, action);
        }
        analogSources.clear();
        if (resetOnDetach) {
            controller.reset("gamepadDetached");
        }
    };
}
function finiteAxis(value) {
    return value !== undefined && Number.isFinite(value) ? value : 0;
}
function gamepadHasActivity(gamepad) {
    return (gamepad.buttons.some((button) => button.pressed === true || button.value >= GAMEPAD_ACTIVITY_THRESHOLD) || gamepad.axes.some((value) => Math.abs(value) >= GAMEPAD_ACTIVITY_THRESHOLD));
}
export function gamepadStrokeActive(stroke, gamepads, wasActive = false) {
    const candidates = gamepads.filter((gamepad) => gamepad !== null &&
        gamepad.connected !== false &&
        (stroke.gamepad === undefined || gamepad.index === stroke.gamepad));
    if (stroke.device === "gamepadButton") {
        return candidates.some((gamepad) => {
            const button = gamepad.buttons[stroke.button];
            return (button !== undefined && (button.pressed === true || button.value * 100 >= stroke.threshold));
        });
    }
    return candidates.some((gamepad) => {
        const value = gamepad.axes[stroke.axis];
        if (value === undefined || !Number.isFinite(value)) {
            return false;
        }
        const signMatches = stroke.direction === "positive" ? value > 0 : value < 0;
        if (!signMatches) {
            return false;
        }
        const magnitude = Math.abs(value) * 100;
        return wasActive ? magnitude > stroke.deadzone : magnitude >= stroke.threshold;
    });
}
function gamepadTriggers(bindings) {
    const result = new Map();
    for (const binding of bindings) {
        for (const stroke of binding.sequence) {
            if ("device" in stroke &&
                (stroke.device === "gamepadButton" || stroke.device === "gamepadAxis")) {
                result.set(inputStrokeIdentity(stroke), structuredClone(stroke));
            }
        }
    }
    return [...result.keys()].sort().map((id) => result.get(id));
}
function defaultFrameScheduler(globals) {
    if (globals.requestAnimationFrame && globals.cancelAnimationFrame) {
        return {
            requestFrame: (callback) => globals.requestAnimationFrame(callback),
            cancelFrame: (handle) => globals.cancelAnimationFrame(handle),
        };
    }
    return {
        requestFrame: (callback) => globalThis.setTimeout(callback, 16),
        cancelFrame: (handle) => globalThis.clearTimeout(handle),
    };
}
function modifiersFromEvent(event) {
    const altGraph = event.getModifierState?.("AltGraph") ?? false;
    return {
        ctrl: altGraph ? false : event.ctrlKey,
        alt: altGraph ? false : event.altKey,
        shift: event.shiftKey,
        meta: event.metaKey,
        altGraph,
    };
}
