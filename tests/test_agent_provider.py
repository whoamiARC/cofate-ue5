import json
import os

import pytest

from backend import deepseek
from backend.life import execute, snapshot, timestamp


def test_provider_context_and_validation(monkeypatch):
    state = snapshot()
    first, other = state["agents"][:2]
    other["memory"].append({"text": "仅限该人物的记忆"})
    monkeypatch.setenv("DEEPSEEK_API_KEY", "test-only-secret")

    def post(json):
        assert json["response_format"] == {"type": "json_object"}
        assert "仅限该人物的记忆" not in json["messages"][-1]["content"]

        class Response:
            def raise_for_status(self):
                pass

            def json(self):
                return {
                    "choices": [
                        {
                            "message": {
                                "content": '{"action":"walk_to","target":"unreachable"}'
                            }
                        }
                    ]
                }

        return Response().json()["choices"][0]["message"]["content"]

    monkeypatch.setattr(deepseek.ModelGateway, "complete", post)
    validated = deepseek.decide(first, state)
    before = json.dumps(state)
    with pytest.raises(ValueError):
        execute(state, first["id"], validated, "provider-contract-test", timestamp())
    assert json.dumps(state) == before


@pytest.mark.skipif(
    not os.getenv("COFATE_LIVE_AI_TEST") or not os.getenv("DEEPSEEK_API_KEY"),
    reason="需要后端密钥并开启 COFATE_LIVE_AI_TEST",
)
def test_live_deepseek_decision():
    state = snapshot()
    actor = state["agents"][0]
    intent = deepseek.decide(actor, state)
    event = execute(state, actor["id"], intent, "DeepSeek", timestamp())
    assert event["actor"] == actor["id"]
