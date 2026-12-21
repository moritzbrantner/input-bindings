//! Poll caller-owned snapshots. Pass the complete connected set each frame,
//! including an empty slice after the last disconnect.

use crate::{
    AnalogActionKind, AnalogDispatch, AnalogError, AnalogInputController, AnalogValue, Axis2D,
    AxisDirection, Binding, DeviceStroke, InputRuntime, InputStroke, RuntimeDecision,
    apply_axis_1d_curve, apply_axis_1d_deadzone, apply_axis_2d_curve, apply_axis_2d_deadzone,
    scale_axis_1d, scale_axis_2d,
};
use serde::Deserialize;
use std::collections::BTreeMap;

#[derive(Clone, Copy, Debug, Default, PartialEq, Deserialize)]
pub struct GamepadButton {
    pub value: f64,
    #[serde(default)]
    pub pressed: bool,
}

/// A connected device exposed in standard button and axis order.
/// Reuse its vectors between frames. Omit disconnected pads from the slice.
#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
pub struct GamepadSnapshot {
    pub index: u8,
    pub buttons: Vec<GamepadButton>,
    pub axes: Vec<f64>,
}

impl GamepadSnapshot {
    fn axis(&self, index: u8) -> f64 {
        self.axes
            .get(usize::from(index))
            .copied()
            .filter(|v| v.is_finite())
            .unwrap_or_default()
    }
}

// Matches inputStrokeIdentity. Sorting these keys once preserves the browser's
// simultaneous-edge order, including multi-digit indices and wildcard pads.
fn identity(stroke: &DeviceStroke) -> Option<String> {
    let pad = |index: &Option<u8>| index.map_or_else(|| "any".to_owned(), |id| id.to_string());
    match stroke {
        DeviceStroke::GamepadButton {
            button,
            threshold,
            gamepad,
        } => Some(format!(
            "gamepadButton:{}:{button}:{threshold}",
            pad(gamepad)
        )),
        DeviceStroke::GamepadAxis {
            axis,
            direction,
            threshold,
            deadzone,
            gamepad,
        } => {
            let sign = match direction {
                AxisDirection::Positive => "positive",
                AxisDirection::Negative => "negative",
            };
            Some(format!(
                "gamepadAxis:{}:{axis}:{sign}:{threshold}:{deadzone}",
                pad(gamepad)
            ))
        }
        _ => None,
    }
}

/// A wildcard stroke remains held while any matching pad satisfies its release threshold.
pub fn gamepad_stroke_active(
    stroke: &DeviceStroke,
    pads: &[GamepadSnapshot],
    was_active: bool,
) -> bool {
    pads.iter().any(|pad| match stroke {
        DeviceStroke::GamepadButton {
            button,
            threshold,
            gamepad,
        } => {
            gamepad.is_none_or(|id| id == pad.index)
                && pad
                    .buttons
                    .get(usize::from(*button))
                    .is_some_and(|b| b.pressed || b.value * 100.0 >= f64::from(*threshold))
        }
        DeviceStroke::GamepadAxis {
            axis,
            direction,
            threshold,
            deadzone,
            gamepad,
        } => {
            if gamepad.is_some_and(|id| id != pad.index) {
                return false;
            }
            let value = pad.axis(*axis);
            let magnitude = 100.0
                * match direction {
                    AxisDirection::Positive => value,
                    AxisDirection::Negative => -value,
                };
            magnitude > 0.0
                && if was_active {
                    magnitude > f64::from(*deadzone)
                } else {
                    magnitude >= f64::from(*threshold)
                }
        }
        _ => false,
    })
}

/// Discrete button and axis edges. Construct from the runtime's effective
/// bindings, and rebuild after a profile or configuration change.
#[derive(Debug)]
pub struct GamepadPoller {
    triggers: Vec<(DeviceStroke, bool)>,
}

impl GamepadPoller {
    pub fn new(bindings: &[Binding]) -> Self {
        let mut unique = BTreeMap::new();
        for stroke in bindings.iter().flat_map(|binding| &binding.sequence) {
            if let InputStroke::Device(device) = stroke
                && let Some(key) = identity(device)
            {
                unique.entry(key).or_insert_with(|| (device.clone(), false));
            }
        }
        Self {
            triggers: unique.into_values().collect(),
        }
    }

    /// Deliver only edges, through the ordinary chord, context and release
    /// machinery. Call InputRuntime::advance separately for idle timeouts.
    pub fn poll(
        &mut self,
        pads: &[GamepadSnapshot],
        runtime: &mut InputRuntime,
        now_ms: u64,
    ) -> Vec<RuntimeDecision> {
        let mut decisions = Vec::new();
        for (stroke, held) in &mut self.triggers {
            let active = gamepad_stroke_active(stroke, pads, *held);
            if active != *held {
                let input = InputStroke::Device(stroke.clone());
                if active {
                    decisions.extend(runtime.input_down(input, false, now_ms));
                } else {
                    decisions.extend(runtime.input_up(&input, now_ms));
                }
                *held = active;
            }
        }
        decisions
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(untagged, rename_all_fields = "camelCase")]
pub enum GamepadAxes {
    Scalar {
        axis: u8,
    },
    Stick {
        x_axis: u8,
        y_axis: u8,
        #[serde(default)]
        invert_y: bool,
    },
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
pub struct GamepadAnalogBinding {
    pub action: String,
    pub gamepad: Option<u8>,
    /// Defaults to 0.15. Sticks use a radial dead zone.
    pub deadzone: Option<f64>,
    /// Optional power curve on the remapped magnitude.
    pub exponent: Option<f64>,
    /// Applied after the response curve, defaults to one.
    pub sensitivity: Option<f64>,
    #[serde(flatten)]
    pub axes: GamepadAxes,
}

impl GamepadAnalogBinding {
    fn sample(&self, pad: &GamepadSnapshot) -> AnalogValue {
        let deadzone = self.deadzone.unwrap_or(0.15);
        let sensitivity = self.sensitivity.unwrap_or(1.0);
        match self.axes {
            GamepadAxes::Scalar { axis } => {
                let value = apply_axis_1d_deadzone(pad.axis(axis), deadzone);
                let curved = self
                    .exponent
                    .map_or(value, |e| apply_axis_1d_curve(value, e));
                AnalogValue::Axis1D(scale_axis_1d(curved, sensitivity))
            }
            GamepadAxes::Stick {
                x_axis,
                y_axis,
                invert_y,
            } => {
                let y = pad.axis(y_axis);
                let value = Axis2D {
                    x: pad.axis(x_axis),
                    y: if invert_y { -y } else { y },
                };
                let value = apply_axis_2d_deadzone(value, deadzone);
                let curved = self
                    .exponent
                    .map_or(value, |e| apply_axis_2d_curve(value, e));
                AnalogValue::Axis2D(scale_axis_2d(curved, sensitivity))
            }
        }
    }
}

/// Continuous input adapter. Give each poller a single controller for its
/// lifetime. Poll with an empty slice before replacing it to release pad sources.
#[derive(Debug)]
pub struct GamepadAnalogPoller {
    bindings: Vec<GamepadAnalogBinding>,
    sources: BTreeMap<(u8, usize), String>,
    release_order: Vec<(u8, usize)>,
}

impl GamepadAnalogPoller {
    pub fn new(bindings: Vec<GamepadAnalogBinding>) -> Self {
        Self {
            bindings,
            sources: BTreeMap::new(),
            release_order: Vec::new(),
        }
    }

    pub fn poll(
        &mut self,
        pads: &[GamepadSnapshot],
        controller: &mut AnalogInputController,
    ) -> Result<Vec<AnalogDispatch>, AnalogError> {
        // Reject incompatible mappings before changing any contribution.
        for binding in &self.bindings {
            let kind = match binding.axes {
                GamepadAxes::Scalar { .. } => AnalogActionKind::Axis1D,
                GamepadAxes::Stick { .. } => AnalogActionKind::Axis2D,
            };
            controller.check_kind(&binding.action, kind)?;
        }
        let mut dispatches = Vec::new();
        for (index, binding) in self.bindings.iter().enumerate() {
            for pad in pads {
                if binding.gamepad.is_some_and(|id| id != pad.index) {
                    continue;
                }
                let key = (pad.index, index);
                let source = self.sources.entry(key).or_insert_with(|| {
                    self.release_order.push(key);
                    format!("gamepad:{}:{index}", pad.index)
                });
                dispatches.extend(controller.set(source, &binding.action, binding.sample(pad))?);
            }
        }
        // Release in first-seen order, matching the web adapter's Map iteration.
        let mut connected = [false; 256];
        for pad in pads {
            connected[usize::from(pad.index)] = true;
        }
        for &(pad, index) in &self.release_order {
            if !connected[usize::from(pad)]
                && let Some(id) = self.sources.remove(&(pad, index))
            {
                dispatches
                    .extend(controller.clear_source(&id, Some(&self.bindings[index].action))?);
            }
        }
        self.release_order
            .retain(|&(pad, _)| connected[usize::from(pad)]);
        Ok(dispatches)
    }
}
