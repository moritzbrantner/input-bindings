//! Continuous semantic input. Mouse deltas, sticks and sensors remain separate
//! contributions until aggregation. No clock or device API is required.

use crate::resolve::code_unit_order;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Axis2D {
    pub x: f64,
    pub y: f64,
}

fn finite(value: f64, fallback: f64) -> f64 {
    if value.is_finite() { value } else { fallback }
}

pub fn normalize_axis_1d(value: f64) -> f64 {
    finite(value, 0.0).clamp(-1.0, 1.0)
}

pub fn normalize_axis_2d(value: Axis2D) -> Axis2D {
    let x = finite(value.x, 0.0);
    let y = finite(value.y, 0.0);
    let magnitude = x.hypot(y).max(1.0);
    Axis2D {
        x: x / magnitude,
        y: y / magnitude,
    }
}

pub fn apply_axis_1d_deadzone(value: f64, deadzone: f64) -> f64 {
    let value = normalize_axis_1d(value);
    let threshold = deadzone.clamp(0.0, 0.999999);
    if value.abs() <= threshold {
        return 0.0;
    }
    value.signum() * ((value.abs() - threshold) / (1.0 - threshold))
}

pub fn apply_axis_2d_deadzone(value: Axis2D, deadzone: f64) -> Axis2D {
    let Axis2D { x, y } = normalize_axis_2d(value);
    let magnitude = x.hypot(y);
    let threshold = deadzone.clamp(0.0, 0.999999);
    if magnitude <= threshold || magnitude == 0.0 {
        return Axis2D::default();
    }
    let remapped = (magnitude - threshold) / (1.0 - threshold);
    Axis2D {
        x: x / magnitude * remapped,
        y: y / magnitude * remapped,
    }
}

/// Power response after deadzone remapping. Invalid exponents keep the linear response.
pub fn apply_axis_1d_curve(value: f64, exponent: f64) -> f64 {
    let x = normalize_axis_1d(value);
    if exponent.is_finite() && exponent > 0.0 {
        x.signum() * x.abs().powf(exponent)
    } else {
        x
    }
}

/// Curve the magnitude without distorting stick direction.
pub fn apply_axis_2d_curve(value: Axis2D, exponent: f64) -> Axis2D {
    let value = normalize_axis_2d(value);
    let magnitude = value.x.hypot(value.y);
    if magnitude == 0.0 || exponent == 1.0 || !exponent.is_finite() || exponent <= 0.0 {
        return value;
    }
    let response = magnitude.min(1.0).powf(exponent);
    Axis2D {
        x: value.x / magnitude * response,
        y: value.y / magnitude * response,
    }
}

pub fn scale_axis_1d(value: f64, sensitivity: f64) -> f64 {
    normalize_axis_1d(value * finite(sensitivity, 1.0))
}

pub fn scale_axis_2d(value: Axis2D, sensitivity: f64) -> Axis2D {
    let scale = finite(sensitivity, 1.0);
    normalize_axis_2d(Axis2D {
        x: value.x * scale,
        y: value.y * scale,
    })
}

pub fn smooth_axis_1d(previous: f64, next: f64, response: f64) -> f64 {
    normalize_axis_1d(previous + (next - previous) * response.clamp(0.0, 1.0))
}

pub fn smooth_axis_2d(previous: Axis2D, next: Axis2D, response: f64) -> Axis2D {
    let alpha = response.clamp(0.0, 1.0);
    normalize_axis_2d(Axis2D {
        x: previous.x + (next.x - previous.x) * alpha,
        y: previous.y + (next.y - previous.y) * alpha,
    })
}

pub fn rotate_axis_2d(value: Axis2D, degrees: f64) -> Axis2D {
    let (sin, cos) = finite(degrees, 0.0).to_radians().sin_cos();
    normalize_axis_2d(Axis2D {
        x: value.x * cos - value.y * sin,
        y: value.x * sin + value.y * cos,
    })
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum AnalogActionKind {
    Axis1D,
    Axis2D,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", content = "value", rename_all = "camelCase")]
pub enum AnalogValue {
    Axis1D(f64),
    Axis2D(Axis2D),
}

impl AnalogValue {
    pub fn kind(self) -> AnalogActionKind {
        match self {
            Self::Axis1D(_) => AnalogActionKind::Axis1D,
            Self::Axis2D(_) => AnalogActionKind::Axis2D,
        }
    }

    fn normalized(self) -> Self {
        match self {
            Self::Axis1D(v) => Self::Axis1D(normalize_axis_1d(v)),
            Self::Axis2D(v) => Self::Axis2D(normalize_axis_2d(v)),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AnalogDispatchReason {
    Update,
    Release,
    Reset,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalogDispatch {
    pub action: String,
    #[serde(flatten)]
    pub value: AnalogValue,
    pub source_ids: Vec<String>,
    pub reason: AnalogDispatchReason,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum AnalogError {
    EmptyAction,
    DuplicateAction(String),
    EmptySource,
    UnknownAction(String),
    WrongKind {
        action: String,
        expected: AnalogActionKind,
        received: AnalogActionKind,
    },
}

impl std::fmt::Display for AnalogError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::EmptyAction => write!(f, "analog action ids must not be empty"),
            Self::DuplicateAction(id) => write!(f, "duplicate analog action: {id}"),
            Self::EmptySource => write!(f, "analog source ids must not be empty"),
            Self::UnknownAction(id) => write!(f, "unknown analog action: {id}"),
            Self::WrongKind {
                action,
                expected,
                received,
            } => write!(f, "{action} expects {expected:?}, received {received:?}"),
        }
    }
}
impl std::error::Error for AnalogError {}

#[derive(Debug)]
struct Action {
    kind: AnalogActionKind,
    // Small per-action list, retained in the browser's UTF-16 code-unit order.
    sources: Vec<(String, AnalogValue)>,
    last: Option<AnalogValue>,
}

impl Action {
    fn find(&self, source: &str) -> Result<usize, usize> {
        self.sources
            .binary_search_by(|(id, _)| code_unit_order(id, source))
    }

    fn release(&mut self, id: &str, source: &str) -> Option<AnalogDispatch> {
        let index = self.find(source).ok()?;
        self.sources.remove(index);
        self.emit(id, AnalogDispatchReason::Release)
    }

    fn aggregate(&self) -> AnalogValue {
        let mut sum = Axis2D::default();
        for (_, value) in &self.sources {
            match value {
                AnalogValue::Axis1D(x) => sum.x += x,
                AnalogValue::Axis2D(v) => {
                    sum.x += v.x;
                    sum.y += v.y;
                }
            }
        }
        match self.kind {
            AnalogActionKind::Axis1D => AnalogValue::Axis1D(normalize_axis_1d(sum.x)),
            AnalogActionKind::Axis2D => AnalogValue::Axis2D(normalize_axis_2d(sum)),
        }
    }

    fn emit(&mut self, id: &str, reason: AnalogDispatchReason) -> Option<AnalogDispatch> {
        let value = self.aggregate();
        if self.last == Some(value) {
            return None;
        }
        self.last = Some(value);
        let source_ids = self
            .sources
            .iter()
            .filter(|(_, v)| match v {
                AnalogValue::Axis1D(x) => *x != 0.0,
                AnalogValue::Axis2D(v) => *v != Axis2D::default(),
            })
            .map(|(id, _)| id.clone())
            .collect();
        Some(AnalogDispatch {
            action: id.to_owned(),
            value,
            source_ids,
            reason,
        })
    }
}

/// Each source holds its latest value until replaced, cleared or reset.
/// The first sample emits a dispatch. Later samples emit only on aggregate changes.
///
/// ```
/// use input_bindings_core::{AnalogActionKind, AnalogInputController, AnalogValue, Axis2D};
/// let mut input = AnalogInputController::new([("look", AnalogActionKind::Axis2D)])?;
/// let delta = Axis2D { x: 0.25, y: -0.5 };
/// input.set("mouse", "look", AnalogValue::Axis2D(delta))?;
/// assert_eq!(input.value("look")?, AnalogValue::Axis2D(delta));
/// // Clear the frame delta without disturbing other sources such as a stick.
/// input.clear_source("mouse", Some("look"))?;
/// # Ok::<(), input_bindings_core::AnalogError>(())
/// ```
#[derive(Debug)]
pub struct AnalogInputController {
    actions: BTreeMap<String, Action>,
}

impl AnalogInputController {
    pub fn new<S: Into<String>>(
        definitions: impl IntoIterator<Item = (S, AnalogActionKind)>,
    ) -> Result<Self, AnalogError> {
        let mut actions = BTreeMap::new();
        for (id, kind) in definitions {
            let id = id.into();
            if id.trim().is_empty() {
                return Err(AnalogError::EmptyAction);
            }
            if actions.contains_key(&id) {
                return Err(AnalogError::DuplicateAction(id));
            }
            actions.insert(
                id,
                Action {
                    kind,
                    sources: Vec::new(),
                    last: None,
                },
            );
        }
        Ok(Self { actions })
    }

    pub fn value(&self, action: &str) -> Result<AnalogValue, AnalogError> {
        self.actions
            .get(action)
            .map(Action::aggregate)
            .ok_or_else(|| AnalogError::UnknownAction(action.into()))
    }

    pub(crate) fn check_kind(
        &self,
        action: &str,
        received: AnalogActionKind,
    ) -> Result<(), AnalogError> {
        let expected = self
            .actions
            .get(action)
            .ok_or_else(|| AnalogError::UnknownAction(action.into()))?
            .kind;
        if received != expected {
            return Err(AnalogError::WrongKind {
                action: action.into(),
                expected,
                received,
            });
        }
        Ok(())
    }

    pub fn set(
        &mut self,
        source: &str,
        action: &str,
        value: AnalogValue,
    ) -> Result<Option<AnalogDispatch>, AnalogError> {
        if source.trim().is_empty() {
            return Err(AnalogError::EmptySource);
        }
        self.check_kind(action, value.kind())?;
        let state = self
            .actions
            .get_mut(action)
            .ok_or_else(|| AnalogError::UnknownAction(action.into()))?;
        let value = value.normalized();
        match state.find(source) {
            Ok(i) if state.sources[i].1 == value => return Ok(None),
            Ok(i) => state.sources[i].1 = value,
            Err(i) => state.sources.insert(i, (source.into(), value)),
        }
        Ok(state.emit(action, AnalogDispatchReason::Update))
    }

    /// Clear one source on one action, or across every action when omitted.
    pub fn clear_source(
        &mut self,
        source: &str,
        action: Option<&str>,
    ) -> Result<Vec<AnalogDispatch>, AnalogError> {
        if source.trim().is_empty() {
            return Err(AnalogError::EmptySource);
        }
        let mut dispatches = Vec::new();
        if let Some(id) = action {
            if let Some(state) = self.actions.get_mut(id) {
                dispatches.extend(state.release(id, source));
            }
            return Ok(dispatches);
        }
        for (id, state) in &mut self.actions {
            dispatches.extend(state.release(id, source));
        }
        dispatches.sort_by(|a, b| code_unit_order(&a.action, &b.action));
        Ok(dispatches)
    }

    pub fn reset(&mut self) -> Vec<AnalogDispatch> {
        let mut dispatches = Vec::new();
        for (id, state) in &mut self.actions {
            if !state.sources.is_empty() {
                state.sources.clear();
                dispatches.extend(state.emit(id, AnalogDispatchReason::Reset));
            }
        }
        dispatches.sort_by(|a, b| code_unit_order(&a.action, &b.action));
        dispatches
    }
}
