import json

from pydantic import ValidationError

from .gateway import ModelGateway
from .life import SPOTS, Intent


def decide(actor, state):
    nearby = [
        {
            "id": a["id"],
            "name": a["name"],
            "action": a["action"],
            "position": a["position"],
        }
        for a in state["agents"]
        if a["id"] != actor["id"]
    ]
    context = {
        "self": {**actor, "memory": actor["memory"][-8:]},
        "roommates": nearby,
        "rule": state["rule"],
        "walk_targets": list(SPOTS),
    }
    prompt = (
        "你是大学宿舍中的这个人物。根据自身目标、所观察的行动和本人的记忆，选择一个合理的下一步。"
        "可以主动交谈或回应。避免重复上一步。仅输出 JSON。例 "
        '{"action":"idle","target":"","speech":"","emotion":"平静","plan":"整理思路"}。'
        "动作仅 idle walk_to sit_down stand_up turn_to talk listen smile。walk_to 的 target 是 walk_targets 中的地点。"
        "talk/listen/turn_to 的 target 是室友 id，只有 talk 有非空中文 speech。其他字段遵守示例。"
    )
    prompt += (
        "如果想边转身边说话，只选择 talk。其余动作请直接省略 speech 字段。"
        "target 必须从当前上下文逐字复制；人物目标用室友 id，不用姓名。"
    )
    if nearby:
        prompt += " 合规对话格式：" + json.dumps(
            {
                "action": "talk",
                "target": nearby[0]["id"],
                "speech": "（自行生成台词）",
                "emotion": "（人物情绪）",
                "plan": "（当前计划）",
            },
            ensure_ascii=False,
        )
    request = {
        "response_format": {"type": "json_object"},
        "thinking": {"type": "disabled"},
        "max_tokens": 600,
        "messages": [
            {"role": "system", "content": prompt},
            {"role": "user", "content": json.dumps(context, ensure_ascii=False)},
        ],
    }
    for attempt in range(2):
        content = ModelGateway.complete(request)
        try:
            return Intent.model_validate_json(content)
        except ValidationError as exc:
            if attempt:
                raise
            reasons = [
                e["msg"] for e in exc.errors(include_input=False, include_url=False)
            ]
            request["messages"].extend(
                [
                    {"role": "assistant", "content": content},
                    {
                        "role": "user",
                        "content": "该行为未执行。请根据校验结果只返回一个修正后的 JSON："
                        + "；".join(reasons),
                    },
                ]
            )
