use input_bindings_core::{
    ActionRegistry, AnalogActionKind, AnalogDispatch, AnalogError, AnalogInputController,
    AnalogValue, Axis2D, GamepadAnalogBinding, GamepadAnalogPoller, GamepadPoller, GamepadSnapshot,
    InputRuntime, RuntimeActionPhase, apply_axis_1d_deadzone, apply_axis_2d_curve,
    apply_axis_2d_deadzone, normalize_axis_2d, rotate_axis_2d, scale_axis_1d, smooth_axis_1d,
    smooth_axis_2d,
};
use serde::Deserialize;

#[derive(Deserialize)]
struct Fixture {
    registry: ActionRegistry,
    actions: Vec<Action>,
    bindings: Vec<GamepadAnalogBinding>,
    steps: Vec<Step>,
}

#[derive(Deserialize)]
struct Action {
    id: String,
    kind: AnalogActionKind,
}

#[derive(Deserialize)]
struct Step {
    #[serde(flatten)]
    operation: Operation,
    #[serde(default)]
    digital: Vec<(String, RuntimeActionPhase)>,
    #[serde(default)]
    analog: Vec<AnalogDispatch>,
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
enum Operation {
    Poll {
        pads: Vec<GamepadSnapshot>,
    },
    Set {
        source: String,
        action: String,
        #[serde(flatten)]
        value: AnalogValue,
    },
    Clear {
        source: String,
    },
    Reset,
}

fn fixture() -> Fixture {
    serde_json::from_str(include_str!("../../../fixtures/analog-gamepad.json")).unwrap()
}

#[test]
fn shared_gamepad_and_mixed_source_trace() {
    let f = fixture();
    let mut runtime = InputRuntime::new(f.registry, None, Default::default());
    let mut digital = GamepadPoller::new(runtime.effective_bindings());
    let mut analog =
        AnalogInputController::new(f.actions.into_iter().map(|a| (a.id, a.kind))).unwrap();
    let mut axes = GamepadAnalogPoller::new(f.bindings);
    for (i, step) in f.steps.into_iter().enumerate() {
        let mut edges = Vec::new();
        let changes = match step.operation {
            Operation::Poll { pads } => {
                edges.extend(
                    digital
                        .poll(&pads, &mut runtime, i as u64)
                        .into_iter()
                        .flat_map(|d| d.dispatches)
                        .map(|d| (d.action, d.phase)),
                );
                axes.poll(&pads, &mut analog).unwrap()
            }
            Operation::Set {
                source,
                action,
                value,
            } => analog
                .set(&source, &action, value)
                .unwrap()
                .into_iter()
                .collect(),
            Operation::Clear { source } => analog.clear_source(&source, None).unwrap(),
            Operation::Reset => analog.reset(),
        };
        assert_eq!(edges, step.digital, "digital step {i}");
        assert_eq!(changes, step.analog, "analog step {i}");
    }
}

#[test]
fn invalid_mappings_do_not_partially_update_an_action() {
    let f = fixture();
    let mut axes = GamepadAnalogPoller::new(f.bindings);
    let mut controller = AnalogInputController::new([
        ("look", AnalogActionKind::Axis2D),
        ("zoom", AnalogActionKind::Axis2D),
    ])
    .unwrap();
    let pad = GamepadSnapshot {
        index: 2,
        axes: vec![0.0, 1.0],
        ..Default::default()
    };
    assert!(matches!(
        axes.poll(&[pad], &mut controller),
        Err(AnalogError::WrongKind { .. })
    ));
    assert_eq!(
        controller.value("look").unwrap(),
        AnalogValue::Axis2D(Axis2D::default())
    );
    assert!(controller.reset().is_empty());
}

#[test]
fn processors_preserve_direction_and_bound_magnitude() {
    let diagonal = Axis2D { x: 0.3, y: -0.4 };
    let curved = apply_axis_2d_curve(diagonal, 2.0);
    assert_eq!(curved, Axis2D { x: 0.15, y: -0.2 });
    assert_eq!(apply_axis_2d_deadzone(diagonal, 0.5), Axis2D::default());
    assert_eq!(apply_axis_1d_deadzone(-0.75, 0.5), -0.5);
    assert_eq!(scale_axis_1d(0.75, 2.0), 1.0);
    assert_eq!(smooth_axis_1d(-1.0, 1.0, 0.25), -0.5);
    assert_eq!(smooth_axis_2d(Axis2D::default(), diagonal, 0.5), curved);
    let rotated = rotate_axis_2d(diagonal, 90.0);
    assert!((rotated.x - 0.4).abs() < 1e-12 && (rotated.y - 0.3).abs() < 1e-12);
    assert_eq!(
        normalize_axis_2d(Axis2D {
            x: f64::NAN,
            y: 2.0
        }),
        Axis2D { x: 0.0, y: 1.0 }
    );
}
