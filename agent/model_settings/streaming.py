"""Read supplier SSE through its terminal event before accepting the result."""
import json

import httpx


def events(response):
    fields = []
    for line in response.iter_lines():
        if line.startswith("data:"):
            fields.append(line[5:].lstrip(" "))
        elif not line and fields:
            yield "\n".join(fields)
            fields.clear()
    if fields:
        yield "\n".join(fields)


def consume(response, protocol, emit):
    pieces = []
    usage = {}
    finished = False
    for data in events(response):
        if data == "[DONE]":
            if protocol == "openai_chat_completions" and finished:
                break
            raise httpx.RemoteProtocolError("Missing finish event")
        event = json.loads(data)
        kind = event.get("type")
        if event.get("error") or kind in ("error", "response.failed", "response.incomplete"):
            raise ValueError("Provider interrupted generation")
        delta = None
        if protocol == "openai_responses":
            if kind == "response.completed":
                result = event["response"]
                if result.get("status", "completed") != "completed":
                    raise ValueError("Incomplete response")
                if result.get("output"):
                    return result
                usage = result.get("usage")
                finished = True
                break
            if kind == "response.output_text.delta":
                delta = event["delta"]
        elif protocol == "openai_chat_completions":
            if event.get("usage"):
                usage = event["usage"]
            for choice in event.get("choices", []):
                if choice.get("index", 0) != 0:
                    continue
                reason = choice.get("finish_reason")
                if reason and reason != "stop":
                    raise ValueError("Incomplete chat completion")
                finished |= reason == "stop"
                delta = (choice.get("delta") or {}).get("content")
        else:
            if kind == "message_start":
                usage.update(event["message"].get("usage") or {})
            elif kind == "message_delta":
                usage.update(event.get("usage") or {})
                if event["delta"].get("stop_reason") in ("max_tokens", "refusal", "model_context_window_exceeded"):
                    raise ValueError("Incomplete message")
            elif kind == "content_block_delta" and event["delta"]["type"] == "text_delta":
                delta = event["delta"]["text"]
            elif kind == "message_stop":
                finished = True
                break
        if delta:
            pieces.append(delta)
            emit(delta)
    if not finished:
        raise httpx.RemoteProtocolError("Stream ended before completion")
    text = "".join(pieces)
    if protocol == "openai_responses":
        return dict(output=[dict(content=[dict(type="output_text", text=text)])], usage=usage)
    if protocol == "openai_chat_completions":
        return dict(choices=[dict(message=dict(content=text), finish_reason="stop")], usage=usage)
    return dict(content=[dict(type="text", text=text)], usage=usage)


def request(client, url, headers, payload, timeout, protocol, emit):
    with client.stream("POST", url, headers=headers, json=payload, timeout=timeout) as response:
        if response.is_error:
            response.read()
        response.raise_for_status()
        if "text/event-stream" in response.headers.get("content-type", "").lower():
            return consume(response, protocol, emit)
        # Some compatible gateways accept stream=true but still return a single JSON response.
        response.read()
        return response.json()
