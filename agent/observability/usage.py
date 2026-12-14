"""Normalize non-streaming usage. Missing or malformed counters are unknown, not zero."""


def normalize(protocol, usage):
    if not isinstance(usage, dict):
        return None

    def count(key, default=None):
        value = usage.get(key, default)
        return value if type(value) is int and 0 <= value < 2**60 else None

    if protocol == "openai_chat_completions":
        incoming, outgoing = count("prompt_tokens"), count("completion_tokens")
    else:
        incoming, outgoing = count("input_tokens"), count("output_tokens")
    if incoming is None or outgoing is None:
        return None
    details = {}
    if protocol == "anthropic_messages":
        for field, name in (("cache_read_input_tokens", "cache_read"),
                            ("cache_creation_input_tokens", "cache_creation")):
            tokens = count(field, 0)
            if tokens is None:
                return None
            if tokens:
                incoming += tokens
                details[name] = tokens
    else:
        data = usage.get("prompt_tokens_details") or usage.get("input_tokens_details")
        cached = data.get("cached_tokens") if isinstance(data, dict) else None
        if type(cached) is int and 0 < cached <= incoming:
            details["cache_read"] = cached
    result = dict(input_tokens=incoming, output_tokens=outgoing, total_tokens=incoming + outgoing)
    if details:
        result["input_token_details"] = details
    return result
