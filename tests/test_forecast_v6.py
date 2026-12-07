import pytest
from pydantic import ValidationError

from backend.forecast import ForecastInput, run_forecast


def variable(key, initial=10, drift=0, **changes):
    return dict(
        id=key,
        label=key,
        unit="人",
        initial=initial,
        drift=drift,
        source="用户给定初值",
        rate_source="每步净流量假设",
        **changes,
    )


def test_closed_form_causal_lag_and_exact_replay():
    model = ForecastInput(
        steps=4,
        variables=[variable("x", drift=2), variable("y", initial=0)],
        edges=[dict(driver="x", target="y", coefficient=0.5, source="模型设定")],
    )
    result = run_forecast(model)
    base, best, worst = result.scenarios
    assert [p.value for p in base.series["y"]] == [0, 0, 1, 3, 6]
    assert base.distribution["x"] == [18] * model.samples
    assert best.difference_from_baseline["x"] == pytest.approx(1.6)
    assert worst.series["y"][-1].value < base.series["y"][-1].value
    sensitivity = base.sensitivity[0]
    assert sensitivity.final_changes["y"] / sensitivity.drift_change == pytest.approx(
        3.0
    )
    assert (
        run_forecast(ForecastInput.model_validate_json(result.inputs.model_dump_json()))
        == result
    )


def test_actor_and_bounds_in_custom_scenario():
    model = ForecastInput(
        steps=5,
        variables=[variable("cash", initial=10, drift=-2, minimum=0, maximum=12)],
        actors=[
            dict(
                id="founder",
                label="创始人收缩支出",
                observe="cash",
                threshold=9,
                when="below",
                target="cash",
                effect=3,
                source="低库存时主动节约",
            )
        ],
        scenarios=[
            dict(
                id="cut",
                label="减少现金支出",
                adjustments={"cash": 5},
                source="用户干预",
            )
        ],
    )
    base, _, _, cut = run_forecast(model).scenarios
    assert [p.value for p in base.series["cash"]] == [10, 8, 9, 7, 8, 9]
    assert any(e.step == 2 and e.kind == "actor_on" for e in base.events)
    assert any(e.step == 3 and e.kind == "actor_off" for e in base.events)
    assert cut.distribution["cash"] == [12] * model.samples
    assert cut.events[0].kind == "bound"


def test_common_random_draws_and_quantiles():
    m = ForecastInput(
        variables=[variable("demand", drift=-1, uncertainty=2, direction=-1)],
        steps=5,
        samples=128,
        seed=782,
        step_unit="week",
    )
    result = run_forecast(m)
    base, best, _ = result.scenarios
    assert base.series["demand"][-1].p10 < base.series["demand"][-1].p90
    assert all(
        a - b == pytest.approx(1)
        for a, b in zip(base.distribution["demand"], best.distribution["demand"])
    )
    assert run_forecast(m) == result
    assert (
        run_forecast(m.model_copy(update={"seed": 90})).scenarios[0].distribution
        != base.distribution
    )


def test_decimal_drift_does_not_trigger_an_exact_threshold_early():
    m = ForecastInput(
        steps=24,
        variables=[variable("staff", initial=20, drift=-0.1)],
        actors=[
            dict(
                id="hr",
                label="招聘",
                observe="staff",
                when="below",
                threshold=18,
                target="staff",
                effect=0.2,
                source="用工假设",
            )
        ],
    )
    base = run_forecast(m).scenarios[0]
    assert next(e.step for e in base.events if e.kind == "actor_on") == 22


@pytest.mark.parametrize(
    "extra",
    [
        {"edges": [dict(driver="bad", target="ok", coefficient=0.1, source="声明")]},
        {"scenarios": [dict(id="baseline", label="重复", source="声明")]},
        {
            "actors": [
                dict(
                    id="a",
                    label="人",
                    observe="ok",
                    target="bad",
                    when="above",
                    threshold=0,
                    effect=1,
                    source="声明",
                )
            ]
        },
        {"variables": [variable("ok"), variable("ok")]},
        {"variables": [variable("ok", minimum=15)]},
        {"variables": [variable("ok", drift=float("nan"))]},
    ],
)
def test_invalid_inputs_fail_before_simulation(extra):
    with pytest.raises(ValidationError):
        ForecastInput.model_validate({"variables": [variable("ok")], **extra})
