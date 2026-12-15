import re
from contextlib import contextmanager
from hashlib import sha256

from .tracing import capture, protect, span
from .usage import normalize


@contextmanager
def model_call(route, instructions, payload, key):
    protect(key)
    protect(route["endpoint"])
    protocol = route["protocol"]
    with span(protocol, "llm") as run:
        capture("inputs", payload)
        if run:
            metadata = run["extra"]["metadata"]
            metadata.update(protocol=protocol, ls_model_type="chat",
                            ls_provider="anthropic" if protocol == "anthropic_messages" else "openai",
                            prompt_version=sha256(instructions.encode("utf-8", "replace")).hexdigest()[:16])
            model = route["upstreamModelId"]
            if (isinstance(model, str) and re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,127}", model)
                    and not model.lower().startswith(("sk-", "lsv2_")) and "://" not in model):
                metadata["ls_model_name"] = model

        def record(response):
            capture("outputs", response if isinstance(response, dict) else {"response": response})
            if run and isinstance(response, dict):
                usage = normalize(protocol, response.get("usage"))
                if usage:
                    metadata["usage_metadata"] = usage

        yield record
