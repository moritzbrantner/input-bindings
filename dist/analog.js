const ZERO_AXIS_2D = { x: 0, y: 0 };
/**
 * Routes continuous sources to semantic analog actions.
 *
 * This deliberately sits beside the discrete InputRuntimeController. Continuous
 * values are not synthesized into InputStroke values or chord semantics.
 * Multiple sources for the same action are combined in stable source-id order
 * and clamped to the normalized [-1, 1] range.
 */
export class AnalogInputController {
    actions;
    onDispatch;
    contributions = new Map();
    lastValues = new Map();
    constructor(options) {
        const actions = new Map();
        for (const action of options.actions) {
            if (!action.id.trim()) {
                throw new Error("Analog action ids must not be empty");
            }
            if (actions.has(action.id)) {
                throw new Error(`Duplicate analog action id: ${action.id}`);
            }
            actions.set(action.id, structuredClone(action));
            this.contributions.set(action.id, new Map());
        }
        this.actions = actions;
        this.onDispatch = options.onDispatch;
    }
    setAxis1D(sourceId, action, value) {
        this.assertSourceId(sourceId);
        this.assertActionKind(action, "axis1D");
        this.contributions.get(action)?.set(sourceId, normalizeAxis1D(value));
        return this.emitIfChanged(action, "update");
    }
    setAxis2D(sourceId, action, value) {
        this.assertSourceId(sourceId);
        this.assertActionKind(action, "axis2D");
        this.contributions.get(action)?.set(sourceId, normalizeAxis2D(value));
        return this.emitIfChanged(action, "update");
    }
    clearSource(sourceId, action) {
        this.assertSourceId(sourceId);
        const affected = [];
        for (const [id, sources] of this.contributions) {
            if ((action === undefined || action === id) && sources.delete(sourceId)) {
                affected.push(id);
            }
        }
        return affected.sort().flatMap((actionId) => {
            const dispatch = this.emitIfChanged(actionId, "release");
            return dispatch ? [dispatch] : [];
        });
    }
    reset() {
        const actions = [];
        for (const [id, sources] of this.contributions) {
            if (sources.size > 0) {
                sources.clear();
                actions.push(id);
            }
        }
        return actions.sort().flatMap((action) => {
            const dispatch = this.emitIfChanged(action, "reset");
            return dispatch ? [dispatch] : [];
        });
    }
    value(action) {
        const definition = this.actions.get(action);
        if (!definition) {
            throw new Error(`Unknown analog action: ${action}`);
        }
        return structuredClone(this.aggregate(action, definition.kind).value);
    }
    assertSourceId(sourceId) {
        if (!sourceId.trim()) {
            throw new Error("Analog source ids must not be empty");
        }
    }
    assertActionKind(action, kind) {
        const definition = this.actions.get(action);
        if (!definition) {
            throw new Error(`Unknown analog action: ${action}`);
        }
        if (definition.kind !== kind) {
            throw new Error(`Analog action ${action} expects ${definition.kind}, received ${kind}`);
        }
    }
    emitIfChanged(action, reason) {
        const definition = this.actions.get(action);
        if (!definition) {
            return undefined;
        }
        const aggregate = this.aggregate(action, definition.kind);
        const previous = this.lastValues.get(action);
        if (previous !== undefined && analogValueEquals(previous, aggregate.value)) {
            return undefined;
        }
        this.lastValues.set(action, structuredClone(aggregate.value));
        const dispatch = definition.kind === "axis1D"
            ? {
                action,
                kind: "axis1D",
                value: aggregate.value,
                sourceIds: aggregate.sourceIds,
                reason,
            }
            : {
                action,
                kind: "axis2D",
                value: aggregate.value,
                sourceIds: aggregate.sourceIds,
                reason,
            };
        this.onDispatch?.(structuredClone(dispatch));
        return dispatch;
    }
    aggregate(action, kind) {
        const sources = this.contributions.get(action);
        const sourceIds = [];
        let x = 0;
        let y = 0;
        if (sources) {
            // The default UTF-16 order matches Rust's code_unit_order across locales.
            for (const id of [...sources.keys()].sort()) {
                const value = sources.get(id);
                if (value === undefined || isZeroValue(value)) {
                    continue;
                }
                sourceIds.push(id);
                if (typeof value === "number") {
                    x += value;
                }
                else {
                    x += value.x;
                    y += value.y;
                }
            }
        }
        return { value: kind === "axis1D" ? normalizeAxis1D(x) : normalizeAxis2D({ x, y }), sourceIds };
    }
}
export function normalizeAxis1D(value) {
    if (!Number.isFinite(value)) {
        return 0;
    }
    return clamp(value, -1, 1);
}
export function normalizeAxis2D(value) {
    const x = Number.isFinite(value.x) ? value.x : 0;
    const y = Number.isFinite(value.y) ? value.y : 0;
    const magnitude = Math.hypot(x, y);
    if (magnitude <= 1 || magnitude === 0) {
        return { x, y };
    }
    return { x: x / magnitude, y: y / magnitude };
}
export function applyAxis1DDeadzone(value, deadzone) {
    const normalized = normalizeAxis1D(value);
    const threshold = clamp(deadzone, 0, 0.999999);
    const magnitude = Math.abs(normalized);
    if (magnitude <= threshold) {
        return 0;
    }
    const remapped = (magnitude - threshold) / (1 - threshold);
    return Math.sign(normalized) * remapped;
}
export function applyAxis2DDeadzone(value, deadzone) {
    const normalized = normalizeAxis2D(value);
    const magnitude = Math.hypot(normalized.x, normalized.y);
    const threshold = clamp(deadzone, 0, 0.999999);
    if (magnitude <= threshold || magnitude === 0) {
        return { ...ZERO_AXIS_2D };
    }
    const remapped = (magnitude - threshold) / (1 - threshold);
    return {
        x: (normalized.x / magnitude) * remapped,
        y: (normalized.y / magnitude) * remapped,
    };
}
/** Power response after deadzone remapping. Invalid exponents keep the linear response. */
export function applyAxis1DCurve(value, exponent) {
    const x = normalizeAxis1D(value);
    return Number.isFinite(exponent) && exponent > 0 ? Math.sign(x) * Math.abs(x) ** exponent : x;
}
/** Curve the magnitude without distorting stick direction. */
export function applyAxis2DCurve(value, exponent) {
    const { x, y } = normalizeAxis2D(value);
    const magnitude = Math.hypot(x, y);
    if (magnitude === 0 || exponent === 1 || !Number.isFinite(exponent) || exponent <= 0) {
        return { x, y };
    }
    const response = Math.min(1, magnitude) ** exponent;
    return { x: (x / magnitude) * response, y: (y / magnitude) * response };
}
export function scaleAxis1D(value, sensitivity) {
    const scale = Number.isFinite(sensitivity) ? sensitivity : 1;
    return normalizeAxis1D(value * scale);
}
export function scaleAxis2D(value, sensitivity) {
    const scale = Number.isFinite(sensitivity) ? sensitivity : 1;
    return normalizeAxis2D({ x: value.x * scale, y: value.y * scale });
}
export function smoothAxis1D(previous, next, response) {
    const alpha = clamp(response, 0, 1);
    return normalizeAxis1D(previous + (next - previous) * alpha);
}
export function smoothAxis2D(previous, next, response) {
    const alpha = clamp(response, 0, 1);
    return normalizeAxis2D({
        x: previous.x + (next.x - previous.x) * alpha,
        y: previous.y + (next.y - previous.y) * alpha,
    });
}
export function rotateAxis2D(value, degrees) {
    if (!Number.isFinite(degrees)) {
        return normalizeAxis2D(value);
    }
    const radians = (degrees * Math.PI) / 180;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    return normalizeAxis2D({
        x: value.x * cos - value.y * sin,
        y: value.x * sin + value.y * cos,
    });
}
function analogValueEquals(left, right) {
    if (typeof left === "number" || typeof right === "number") {
        return typeof left === "number" && typeof right === "number" && Object.is(left, right);
    }
    return Object.is(left.x, right.x) && Object.is(left.y, right.y);
}
function isZeroValue(value) {
    return typeof value === "number"
        ? Object.is(value, 0) || Object.is(value, -0)
        : (Object.is(value.x, 0) || Object.is(value.x, -0)) &&
            (Object.is(value.y, 0) || Object.is(value.y, -0));
}
function clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
}
