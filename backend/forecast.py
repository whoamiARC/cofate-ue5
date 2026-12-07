"""Reproducible, discrete-time stock-and-flow scenarios with threshold agents."""

import math
import random
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class Schema(BaseModel):
    model_config = ConfigDict(
        extra="forbid", allow_inf_nan=False, str_strip_whitespace=True
    )


Key = Annotated[str, Field(min_length=1, max_length=60)]
Label = Annotated[str, Field(min_length=1, max_length=120)]
Source = Annotated[str, Field(min_length=1, max_length=600)]
Number = Annotated[float, Field(ge=-1e15, le=1e15)]
Nonnegative = Annotated[float, Field(ge=0, le=1e15)]


class Variable(Schema):
    id: Key
    label: Label
    unit: Label
    initial: Number
    drift: Number = 0
    source: Source
    provenance: Literal["FACT", "ASSUMPTION", "MODEL GENERATED"] = "ASSUMPTION"
    rate_source: Source
    uncertainty: Nonnegative = 0
    # User may set the favorable/adverse shock explicitly in units per step.
    scenario_spread: Nonnegative | None = None
    direction: Literal[-1, 1] = 1
    minimum: Number | None = None
    maximum: Number | None = None

    @model_validator(mode="after")
    def bounds(self):
        if self.minimum is not None and self.initial < self.minimum:
            raise ValueError("变量初始值低于下限")
        if self.maximum is not None and self.initial > self.maximum:
            raise ValueError("变量初始值高于上限")
        return self


class CausalEdge(Schema):
    driver: Key
    target: Key
    coefficient: Number
    source: Source


class AgentPolicy(Schema):
    id: Key
    label: Label
    observe: Key
    threshold: Number
    when: Literal["below", "above"]
    target: Key
    effect: Number
    source: Source


class Scenario(Schema):
    id: Key
    label: Label
    adjustments: dict[Key, Number] = Field(default_factory=dict, max_length=32)
    source: Source


class ForecastInput(Schema):
    steps: int = Field(default=30, ge=1, le=366)
    step_unit: Literal["hour", "day", "week", "month", "year"] = "day"
    seed: int = Field(default=42, ge=0, le=2**32 - 1)
    samples: int = Field(default=64, ge=8, le=256)
    variables: list[Variable] = Field(min_length=1, max_length=32)
    actors: list[AgentPolicy] = Field(default_factory=list, max_length=120)
    edges: list[CausalEdge] = Field(default_factory=list, max_length=80)
    scenarios: list[Scenario] = Field(default_factory=list, max_length=6)

    @model_validator(mode="after")
    def references(self):
        variables = {v.id for v in self.variables}
        if len(variables) != len(self.variables) or len(
            {a.id for a in self.actors}
        ) != len(self.actors):
            raise ValueError("变量和参与者各自需要唯一编号")
        ids = {s.id for s in self.scenarios}
        if len(ids) != len(self.scenarios) or ids & {
            "baseline",
            "optimistic",
            "pessimistic",
        }:
            raise ValueError("自定义情景编号重复或与内置情景冲突")
        for edge in self.edges:
            if not {edge.driver, edge.target} <= variables:
                raise ValueError("影响关系引用了未知变量")
        for actor in self.actors:
            if not {actor.observe, actor.target} <= variables:
                raise ValueError("参与者规则引用了未知变量")
        if any(s.adjustments.keys() - variables for s in self.scenarios):
            raise ValueError("情景引用了未知变量")
        work = (
            self.steps
            * (self.samples + len(variables) + 1)
            * (3 + len(ids))
            * (len(variables) + len(self.edges) + len(self.actors))
        )
        if work > 6_000_000:
            raise ValueError("本次计算规模过大，请减少样本数、时间步或参与者")
        return self


class Point(Schema):
    step: int
    value: float
    p10: float
    p50: float
    p90: float


class ForecastEvent(Schema):
    step: int
    kind: Literal["actor_on", "actor_off", "turn", "bound"]
    target: str
    text: str
    source: str


class Sensitivity(Schema):
    variable: str
    drift_change: float
    final_changes: dict[str, float]


class ScenarioResult(Scenario):
    series: dict[str, list[Point]]
    events: list[ForecastEvent]
    # Final per-draw values; consumers can construct their own histogram.
    distribution: dict[str, list[float]]
    sensitivity: list[Sensitivity]
    difference_from_baseline: dict[str, float]


class ForecastResult(Schema):
    version: Literal["stock-flow-v1"] = "stock-flow-v1"
    inputs: ForecastInput
    method: list[str]
    sources: list[str]
    scenarios: list[ScenarioResult]


def scenarios_for(data):
    cases = [
        Scenario(id="baseline", label="基准", source="采用各变量的已声明净流量与规则")
    ]
    for key, label, sign in (("optimistic", "乐观", 1), ("pessimistic", "悲观", -1)):
        adjustments = {}
        for v in data.variables:
            spread = (
                v.scenario_spread
                if v.scenario_spread is not None
                else abs(v.drift) * 0.2
            )
            adjustments[v.id] = sign * v.direction * spread
        cases.append(
            Scenario(
                id=key,
                label=label,
                adjustments=adjustments,
                source="情景假设：按变量有利方向调整每步净流量。未指定幅度时取原净流量绝对值的 20%。",
            )
        )
    return cases + data.scenarios


def trajectory(data, adjustments, noise=None, events=None):
    stocks = {v.id: v.initial for v in data.variables}
    initial = stocks.copy()
    path = [stocks]
    previous_actors = set()
    last_direction = {}
    for step in range(1, data.steps + 1):
        rates = {v.id: v.drift + adjustments.get(v.id, 0) for v in data.variables}
        for edge in data.edges:
            rates[edge.target] += (
                stocks[edge.driver] - initial[edge.driver]
            ) * edge.coefficient
        active = set()
        for actor in data.actors:
            observation = stocks[actor.observe]
            enabled = (
                observation < actor.threshold
                if actor.when == "below"
                else observation > actor.threshold
            )
            # Repeated decimal net flows can land a few ULPs beyond an exact threshold.
            if math.isclose(observation, actor.threshold, rel_tol=1e-13, abs_tol=1e-14):
                enabled = False
            if enabled:
                active.add(actor.id)
                rates[actor.target] += actor.effect
            if events is not None and enabled != (actor.id in previous_actors):
                events.append(
                    ForecastEvent(
                        step=step,
                        kind="actor_on" if enabled else "actor_off",
                        target=actor.target,
                        text=actor.label + ("开始行动" if enabled else "结束行动"),
                        source=actor.source,
                    )
                )
        previous_actors = active
        updated = {}
        for v in data.variables:
            value = stocks[v.id] + rates[v.id]
            if noise is not None and v.uncertainty:
                value += noise.gauss(0, v.uncertainty)
            if not math.isfinite(value):
                raise ValueError(f"{v.label} 的计算发散，请检查反馈强度或时间步")
            if v.minimum is not None:
                value = max(v.minimum, value)
            if v.maximum is not None:
                value = min(v.maximum, value)
            if abs(value) > 1e100:
                raise ValueError(f"{v.label} 超过数值计算范围")
            updated[v.id] = value
            if events is not None and value != stocks[v.id]:
                direction = 1 if value > stocks[v.id] else -1
                if v.id in last_direction and direction != last_direction[v.id]:
                    events.append(
                        ForecastEvent(
                            step=step,
                            kind="turn",
                            target=v.id,
                            text=v.label
                            + ("开始上升" if direction > 0 else "开始下降"),
                            source=v.rate_source,
                        )
                    )
                if value in (v.minimum, v.maximum):
                    events.append(
                        ForecastEvent(
                            step=step,
                            kind="bound",
                            target=v.id,
                            text=v.label + "达到约束边界",
                            source=v.rate_source,
                        )
                    )
                last_direction[v.id] = direction
        stocks = updated
        path.append(stocks)
    return path


def quantile(ordered, q):
    i = (len(ordered) - 1) * q
    lo = math.floor(i)
    return ordered[lo] + (ordered[math.ceil(i)] - ordered[lo]) * (i - lo)


def run_forecast(data: ForecastInput) -> ForecastResult:
    outputs = []
    baseline = {}
    methods = ["离散存量与流量", "情景对比", "蒙特卡洛条件区间", "单因素敏感性分析"]
    if data.actors:
        methods.append("参与者阈值行为规则")
    if data.edges:
        methods.append("因果图的一步滞后反馈")
    for case in scenarios_for(data):
        events = []
        central = trajectory(data, case.adjustments, events=events)
        # Paired draws keep random fluctuations comparable between scenarios.
        rng = random.Random(data.seed)
        samples = (
            [trajectory(data, case.adjustments, rng) for _ in range(data.samples)]
            if any(v.uncertainty for v in data.variables)
            else [central] * data.samples
        )
        if not baseline:
            baseline = central[-1]
        series, distribution, sensitivity = {}, {}, []
        for v in data.variables:
            points = []
            for step, state in enumerate(central):
                ordered = sorted(path[step][v.id] for path in samples)
                points.append(
                    Point(
                        step=step,
                        value=state[v.id],
                        p10=quantile(ordered, 0.1),
                        p50=quantile(ordered, 0.5),
                        p90=quantile(ordered, 0.9),
                    )
                )
            series[v.id] = points
            distribution[v.id] = [path[-1][v.id] for path in samples]
            bump = max(
                abs(v.drift + case.adjustments.get(v.id, 0)) * 0.01,
                v.uncertainty * 0.01,
                1e-6,
            )
            adjusted = dict(case.adjustments)
            adjusted[v.id] = adjusted.get(v.id, 0) + bump
            final = trajectory(data, adjusted)[-1]
            sensitivity.append(
                Sensitivity(
                    variable=v.id,
                    drift_change=bump,
                    final_changes={
                        k: value - central[-1][k] for k, value in final.items()
                    },
                )
            )
        outputs.append(
            ScenarioResult(
                **case.model_dump(),
                series=series,
                events=events,
                distribution=distribution,
                sensitivity=sensitivity,
                difference_from_baseline={
                    k: value - baseline[k] for k, value in central[-1].items()
                },
            )
        )
    sources = [source for v in data.variables for source in (v.source, v.rate_source)]
    sources.extend(item.source for item in [*data.actors, *data.edges, *outputs])
    return ForecastResult(
        inputs=data,
        method=methods,
        sources=list(dict.fromkeys(sources)),
        scenarios=outputs,
    )
