"""Stream a structured social decision. Only validated, complete turns enter the world."""

import json
from typing import get_args

from pydantic import ValidationError

from .construction import context as construction_context, validate_turn
from .experience import MemoryEngine
from .gateway import ModelGateway
from .social import ACTS, SocialIntent, SocialInteractionEngine
from .speech import dialogue_phrase


def stream_json(request):
    return ModelGateway.complete(request)


def reason(a, state):
    c = state["conversation"]
    peers = [p for p in c["participants"] if p != a["id"]]
    aliases = {person: "p" + str(i + 1) for i, person in enumerate(peers)}
    aliases[a["id"]] = "self"
    targets = {aliases[person]: person for person in peers}
    recent = [
        e
        for e in c["turn_history"]
        if a["id"] in e.get("audience", [e["actor"], e["target"]])
    ][-6:]
    visible = [
        {"id": aliases[p["id"]], "name": p["name"], "action": p["action"]}
        for p in state["agents"]
        if p["id"] in peers
    ]
    if "participant" in peers:
        visible.append({"id": aliases["participant"], "name": "给你留言的参与者"})
    offer = c.get("offer")
    visible_offer = (
        None
        if not offer
        else {
            "kind": offer["kind"],
            "from": aliases.get(offer["from"]),
            "to": aliases.get(offer["to"]),
        }
    )
    recollections = MemoryEngine.recall(a, peers)
    building = construction_context(state, a)
    worksite = c.get("worksite")
    build_acts = []
    if building and building["can_answer"]:
        build_acts = ["accept_build", "decline_build"]
    elif building and not building["offer"] and building["vacant_plots"] and "participant" not in peers:
        build_acts = ["propose_build"]
    # The model needs observed facts and turn order, not database identifiers.
    for memory in recollections["working"]:
        memory.pop("id", None)
        for k in ("actor", "target"):
            if k in memory:
                memory[k] = aliases.get(memory[k], "其他室友")
    ctx = {
        "name": a["name"],
        "identity": a.get("identity"),
        "background": a.get("background"),
        "resources": a.get("resources"),
        "action_rules": a.get("rules"),
        "scene": a.get("scene_name", "大学宿舍"),
        "self_model": a.get("self_model"),
        "recent_reflection": a.get("reflection"),
        "summary": a.get("memory_summary"),
        "personality": a["personality"],
        "traits": a["traits"],
        "style": a["speech_style"],
        "mood": a["emotion"],
        "goals": a["goal"],
        "needs": a["needs"],
        "activity": a["activity"],
        "interests": a["interests"],
        "peers": visible,
        "allowed_targets": list(targets),
        "available_invitations": {} if worksite else {
            name: SocialInteractionEngine.available_invitations(a, peer, a["life_at"])
            for name, peer in targets.items()
        },
        "allowed_acts": [
            act
            for act in get_args(ACTS)
            if not act.endswith("_build")
            and (not worksite or act not in ("invite", "accept", "decline"))
            and (act not in ("accept", "decline") or offer and offer["to"] == a["id"])
        ] + build_acts,
        "recent_feelings": [
            {
                "who": aliases.get(m["who"], "室友"),
                "feeling": m["feeling"],
                "act": m["act"],
            }
            for m in a.get("emotional_memory", [])
            if m["who"] in peers
        ][-3:],
        "room_rule": state["rule"],
        "topic": c["topic"],
        "turns": [
            {
                "speaker": aliases.get(e["actor"], "其他室友"),
                "act": e["act"],
                "speech": e["speech"],
            }
            for e in recent
        ],
        "offer": visible_offer,
        "my_recollections": recollections,
        "my_relationships": {
            aliases[p]: {
                k: v for k, v in a["relations"].get(p, {}).items() if k != "last_event"
            }
            for p in peers
        },
    }
    if building:
        ctx["construction"] = building
    if worksite:
        project = state["construction"]["buildings"][worksite]
        ctx["worksite"] = {"plot": worksite, "building": project["kind"],
                           "progress_percent": round(project["progress"] * 100)}
    prompt = (
        "你是住在这个场景里的当事人。像面对面聊天一样说话，接住刚听到的具体一句，按身份、熟悉程度和当时情绪措辞。"
        "通常只说一个意思，约 8 到 30 个汉字；允许半句、简短附和、停顿或没说完的话。只有确实需要解释才说两句。"
        "同辈可以随意，陌生人可以礼貌。可自然用‘啊’‘嗯’或省略主语；别每句都放语气词，也别每句都反问。"
        "别念心理活动、计划、角色设定、旁白或括号里的动作，也别用助手口吻。比如对方问‘充电线在你那儿吗’，室友可以回‘在，压我书底下了。你拿吧。’"
        "从当前行动或一件亲历的事出发；双方已经知道的事不用再说。不要杜撰自己刚打了游戏、吃了东西或做了世界中没有记录的操作。"
        "身边有人有空时，可以就眼前的物件、正在做的事或共同经历说一两句。已经聊起来且对方提出了具体问题时，先把话接住，再决定要不要结束。"
        "若提出一起学习、打游戏、吃饭，必须用 invite 及 invitation 让引擎执行；如果真的同意参与，用 accept；拒绝用 decline。"
        "专注自己的任务时可以不加入。若告辞或回去做事，请用 end 或 silent，不要反复道别后又接话。"
        "不要总打招呼、介绍自己或轮流总结，不要套用固定句式。可简短、反问、打断、玩笑、换题、拒绝、沉默、结束。"
        "发起者可谈刚做的事、具体兴趣，或邀请共同活动。只有被邀请时才接受或拒绝；不必总同意。"
        "available_invitations 按对象列出还能邀请的活动。近期已约过的事情不要换种说法再邀，也不用延续它作话题。"
        "对方已经答过的不要重问。约好后就执行，也可以就眼前小事聊下去。有话就接，确实不想聊才用 silent。"
        "想回去做自己的事时在最后一句附 return_to_activity:true。没有实际行动邀请时，谢绝闲聊可用 end。"
        "返回一个 JSON，act 必须从 allowed_acts 里逐字选，target 必须逐字复制 allowed_targets 中一个 ID。"
        "speech 是自然中文原话，silent 必须为空。topic 可简述话题。若 act=invite 必须另给 invitation：gaming/studying/eating。"
        "若经历确实改变了长期目标可给 new_goal。示例结构 "
        + json.dumps(
            {"act": "reply", "target": aliases[peers[0]], "speech": "行，我一会儿过去。"},
            ensure_ascii=False,
        )
    )
    if building:
        prompt += (
            "开拓谷地里可以合作建设。根据现有房屋、可用材料、角色目标和同伴的需要，考虑先商量最有用的一栋。"
            "如果双方需要住处且资源允许，可以提议建设住宅。提出建设时用 propose_build，"
            "build_kind 与 plot 必须从 construction.available_recipes 和 vacant_plots 选择，"
            "台词说明选址、用途或分工，但不要说已经开工。"
            "收到建设提案时，确实愿意参加才用 accept_build，拒绝用 decline_build，答复建设时省略 build_kind 和 plot。"
            "只要提议获同伴接受，系统才消耗材料并安排两人到现场，绝不要在对白里编造建成或资源变化。"
        )
    if worksite:
        prompt += (
            "你们正在同一处工地一起做事，工作不会因说话而停下。围绕实际进度、怎么配合或具体遇到的问题简短交谈。"
            "也可以自然聊到身边的小事。按 worksite 提供的进度说，别提前宣称完工，也别约离开工地。"
        )
    request = {
        "stream": True,
        "response_format": {"type": "json_object"},
        "thinking": {"type": "disabled"},
        "max_tokens": 280,
        "messages": [
            {"role": "system", "content": prompt},
            {"role": "user", "content": json.dumps(ctx, ensure_ascii=False)},
        ],
    }
    for attempt in range(2):
        raw = stream_json(request)
        try:
            intent = SocialIntent.model_validate_json(raw)
            if intent.act not in ctx["allowed_acts"]:
                raise ValueError("当前无对应操作，请遵循 allowed_acts")
            if intent.target not in targets:
                raise ValueError("target 必须是 allowed_targets 中的 ID")
            intent.target = targets[intent.target]
            validate_turn(state, a, intent)
            if (
                intent.act == "invite"
                and intent.invitation
                not in SocialInteractionEngine.available_invitations(
                    a, intent.target, a["life_at"]
                )
            ):
                raise ValueError(
                    "此活动已有约定或刚被拒绝，请查看 available_invitations"
                )
            if intent.act in ("accept", "decline") and (
                c.get("offer", {}).get("to") != a["id"]
                or intent.target != c["offer"]["from"]
            ):
                raise ValueError("仅向实际邀请你的人回应邀请")
            phrase = dialogue_phrase(intent.speech)
            if phrase and any(
                e.get("actor") == a["id"] and dialogue_phrase(e.get("speech", "")) == phrase
                for e in a["memory"][-12:]
            ):
                raise ValueError("这句话刚说过，请依据当前情境重新决定")
            return intent
        except (ValidationError, ValueError) as exc:
            if attempt:
                raise
            request["messages"].extend(
                [
                    {"role": "assistant", "content": raw},
                    {
                        "role": "user",
                        "content": "此意图未执行。请修正：" + str(exc)[:400],
                    },
                ]
            )
