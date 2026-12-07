"""Keep explicitly selected looks and give duplicates unused faces on the same cast."""


def distinct_appearances(agents):
    requested = [agent.get("appearance") for agent in agents]
    requested = [look if type(look) is int and 0 <= look < 8 else 0 for look in requested]
    used = set(requested)
    seen = set()
    for appearance in requested:
        if appearance not in seen:
            seen.add(appearance)
            yield appearance
            continue
        group_start = (appearance // 4) * 4
        alternate = next((slot for slot in range(group_start, group_start + 4) if slot not in used), appearance)
        used.add(alternate)
        yield alternate
