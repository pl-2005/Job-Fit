"""Provider wire formats shared by capability probes, extraction and OCR."""
import base64
import json
import secrets
import struct
import zlib
from datetime import datetime, timezone

import httpx


def image_sample():
    # A fresh high-contrast code. The answer is deliberately absent from the prompt.
    glyphs = ["75557", "26227", "71747", "71717", "55711",
              "74717", "74757", "71111", "75757", "75717"]
    code = "".join(secrets.choice("0123456789") for _ in range(4))
    rows = []
    for y in range(7):
        line = [255]
        for number in code:
            bits = int(glyphs[int(number)][y-1]) if 1 <= y <= 5 else 0
            line.extend([0 if bits & bit else 255 for bit in (4, 2, 1, 0)])
        rows.extend([b"\x00" + bytes(pixel for pixel in line for _ in range(16))] * 16)

    def chunk(tag, body):
        return struct.pack(">I", len(body)) + tag + body + struct.pack(">I", zlib.crc32(tag + body))

    header = struct.pack(">IIBBBBB", 17 * 16, 7 * 16, 8, 0, 0, 0, 0)
    image = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(b"".join(rows))) + chunk(b"IEND", b"")
    return code, image


def headers(protocol, key):
    if protocol == "anthropic_messages":
        return {"x-api-key": key, "anthropic-version": "2023-06-01"}
    return {"Authorization": "Bearer " + key}


def check_connection(provider, key):
    try:
        with httpx.Client(timeout=10, trust_env=False) as client:
            response = client.get(provider.endpoint + "/models", headers=headers(provider.protocol, key))
            return response.is_success and isinstance(response.json().get("data"), list)
    except (httpx.HTTPError, ValueError, AttributeError):
        return False


def generate(client, route, key, instructions, text="", *, image=None, structured=False, tool=False):
    protocol = route["protocol"]
    payload = {"model": route["upstreamModelId"]}
    schema = {"type": "object", "properties": {"ok": {"type": "boolean"}}, "required": ["ok"],
              "additionalProperties": False}
    function = {"name": "jobfit_check", "description": "Confirm a test request", "parameters": schema}
    encoded = base64.b64encode(image).decode() if image else ""
    if protocol == "openai_responses":
        path = "/responses"
        content = [{"type": "input_image", "image_url": "data:image/png;base64," + encoded}]
        payload.update(instructions=instructions, store=False,
                       input=[{"role": "user", "content": content}] if image else text)
        if structured:
            payload["text"] = {"format": {"type": "json_object"}}
        if tool:
            payload.update(tools=[{"type": "function", **function}], tool_choice="required")
    elif protocol == "openai_chat_completions":
        path = "/chat/completions"
        content = [{"type": "image_url", "image_url": {"url": "data:image/png;base64," + encoded}}]
        payload["messages"] = [{"role": "system", "content": instructions},
                               {"role": "user", "content": content if image else text}]
        if structured:
            payload["response_format"] = {"type": "json_object"}
        if tool:
            payload.update(tools=[{"type": "function", "function": function}], tool_choice="required")
    elif protocol == "anthropic_messages":
        path = "/messages"
        content = [{"type": "image", "source": {"type": "base64", "media_type": "image/png", "data": encoded}},
                   {"type": "text", "text": "请转写这张图片。"}]
        payload.update(system=instructions, max_tokens=8192,
                       messages=[{"role": "user", "content": content if image else text}])
        if structured:
            payload["system"] += "\n只返回 JSON 对象，不要包含 Markdown 或说明。"
        if tool:
            payload.update(tools=[{"name": "jobfit_check", "description": function["description"], "input_schema": schema}],
                           tool_choice={"type": "tool", "name": "jobfit_check"})
    else:
        raise ValueError("Unsupported protocol")

    result = client.post(route["endpoint"] + path, headers=headers(protocol, key), json=payload).raise_for_status().json()
    if protocol == "openai_responses":
        if tool:
            return next(x["arguments"] for x in result["output"]
                        if x["type"] == "function_call" and x["name"] == "jobfit_check")
        return "".join(p["text"] for m in result["output"] for p in m.get("content", [])
                       if p["type"] == "output_text")
    if protocol == "openai_chat_completions":
        message = result["choices"][0]["message"]
        if tool:
            return next(x["function"]["arguments"] for x in message["tool_calls"]
                        if x["function"]["name"] == "jobfit_check")
        return message["content"]
    if tool:
        return json.dumps(next(p["input"] for p in result["content"]
                               if p["type"] == "tool_use" and p["name"] == "jobfit_check"))
    return "".join(p["text"] for p in result["content"] if p["type"] == "text")


def _probe(client, target, key, kind):
    if kind == "ocr":
        code, image = image_sample()
        answer = generate(client, target, key, "只返回图中四位数字。", image=image)
        return answer.strip() == code
    if kind == "text":
        answer = generate(client, target, key, "只回复 JOBFIT_OK", "连接测试")
        return answer.strip() == "JOBFIT_OK"
    if kind in ("structured_output", "tool_calling"):
        tool = kind == "tool_calling"
        prompt = "调用 jobfit_check，参数 ok 为 true" if tool else '只返回 JSON 对象 {"ok":true}'
        answer = generate(client, target, key, prompt, "验证能力", structured=not tool, tool=tool)
        return json.loads(answer).get("ok") is True
    return False


def probe(provider, key, model, capabilities):
    target = dict(protocol=provider.protocol, endpoint=provider.endpoint, upstreamModelId=model.upstreamModelId)
    checks = []
    with httpx.Client(timeout=20, trust_env=False) as client:
        for kind in dict.fromkeys(capabilities):
            try:
                passed = _probe(client, target, key, kind)
            except (httpx.HTTPError, ValueError, LookupError, TypeError, AttributeError, StopIteration):
                passed = False
            checks.append(dict(kind=kind, state="passed" if passed else "failed",
                               checkedAt=datetime.now(timezone.utc).isoformat(), limits={}))
    return checks
