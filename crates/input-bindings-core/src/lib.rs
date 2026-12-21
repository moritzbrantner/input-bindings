mod analog;
mod conflict;
mod context_stack;
mod gamepad;
mod gesture;
mod model;
mod persistence;
mod platform;
mod press_gesture;
mod profile;
mod registry;
mod repair;
mod resolve;
mod runtime;

pub use conflict::{Conflict, ConflictKind, ContextOverlap, analyze_conflicts};
pub use context_stack::{
    ContextLayer, ResolutionBarrierTrace, ResolutionCandidateMatch, ResolutionCandidateStatus,
    ResolutionCandidateTrace, ResolutionTrace, explain_resolution_with_context_stack,
    reachable_bindings_with_context_stack, resolve_with_context_stack,
};
pub use gesture::{GestureResolution, gesture_match_candidates, resolve_gesture};
pub use model::{
    AxisDirection, Binding, CompassDirection, DeviceStroke, GestureMatch, GestureOrientation,
    InputStroke, KeyMatch, KeyStroke, Modifiers, PinchDirection, WheelDirection, WhenExpr,
};
pub use persistence::{
    ConfigurationDiagnostic, ConfigurationDiagnosticKind, ConfigurationDiagnosticSeverity,
    EffectiveBindingLayer, EffectiveBindingProvenance, EffectiveBindingWithProvenance,
    MigrationRule, MigrationStep, PORTABLE_CONFIGURATION_SCHEMA_VERSION, PortableBindingPatch,
    PortableConfigurationReport, PortableConfigurationV1, PresetDefinition,
    canonicalize_portable_configuration, portable_configuration_from_profile,
    profile_from_portable_configuration, resolve_portable_configuration,
};
pub use platform::{
    BrowserFamily, PlatformConflictDiagnostic, PlatformConflictEnvironment, PlatformConflictKind,
    PlatformConflictRule, PlatformConflictSeverity, PlatformConflictSource, PlatformFamily,
    analyze_platform_conflicts,
};
pub use press_gesture::{
    DEFAULT_PRESS_DRAG_THRESHOLD_PX, PressGestureCancelReason, PressGestureEvent,
    PressGestureOptions, PressGestureOptionsError, PressGesturePhase, PressGestureSnapshot,
    PressGestureTracker, PressPoint, PressSample,
};
pub use profile::{
    BindingPatch, Profile, ProfileApplication, ProfileDiagnostic, ProfileDiagnosticKind,
    apply_profile, profile_from_bindings,
};
pub use registry::{
    ActionDefinition, ActionRegistry, CompiledActionRegistry, DeviceClass, Provenance,
    RegistryValidationReport, RepeatPolicy, ValidationDiagnostic, ValidationDiagnosticKind,
    compile_action_registry, validate_compiled_registry, validate_registry,
};
pub use repair::{
    ConflictDisposition, ConflictRepair, ConflictRepairKeepReason, ConflictRepairPlan,
    apply_conflict_repair, plan_conflict_repairs,
};
pub use resolve::{Resolution, resolve};
pub use runtime::{
    DEFAULT_CHORD_TIMEOUT_MS, InputRuntime, InputRuntimeOptions, RuntimeActionPhase,
    RuntimeConsumePolicy, RuntimeDecision, RuntimeDecisionKind, RuntimeDecisionReason,
    RuntimeDispatch, RuntimeDispatchReason, RuntimeExplanation, SemanticControlSnapshot,
    SemanticControlState,
};

pub use analog::{
    AnalogActionKind, AnalogDispatch, AnalogDispatchReason, AnalogError, AnalogInputController,
    AnalogValue, Axis2D, apply_axis_1d_curve, apply_axis_1d_deadzone, apply_axis_2d_curve,
    apply_axis_2d_deadzone, normalize_axis_1d, normalize_axis_2d, rotate_axis_2d, scale_axis_1d,
    scale_axis_2d, smooth_axis_1d, smooth_axis_2d,
};
pub use gamepad::{
    GamepadAnalogBinding, GamepadAnalogPoller, GamepadAxes, GamepadButton, GamepadPoller,
    GamepadSnapshot, gamepad_stroke_active,
};
