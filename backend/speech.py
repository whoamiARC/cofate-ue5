import re


def dialogue_phrase(speech):
    """Keep short, ordinary acknowledgements out of duplicate detection."""
    phrase = "".join(char for char in speech.casefold() if char.isalnum())
    return phrase if len(phrase) >= 7 else None


def speech_duration(speech):
    """Estimate the length of an utterance at the normal dialogue pace in seconds."""
    han = len(re.findall(r"[\u3400-\u9fff]", speech))
    words = len(re.findall(r"[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*", speech))
    pauses = sum(
        0.12 if char in "，、,；;：:" else 0.20
        for char in speech if char in "，、,；;：:。！？.!?…"
    )
    return round(max(0.8, han / 5.7 + words / 3.4 + pauses), 2)
