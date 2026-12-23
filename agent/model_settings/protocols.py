"""Provider wire formats shared by capability probes, extraction and OCR."""
import base64
from pathlib import Path
import json
import logging
import secrets
import struct
import time
import zlib
from datetime import datetime, timezone
from time import monotonic

import httpx

from . import streaming

if "." in __package__:
    from ..observability import capture, model_call, span
else:
    from observability import capture, model_call, span

log = logging.getLogger(__name__)

# Attempts per capability. Providers intermittently answer with a transient
# error or a malformed output; retrying turns those into a stable result.
ATTEMPTS = 3
ATTEMPT_TIMEOUT = 20.0
TOTAL_TIMEOUT = 80.0
RETRY_STATUS = {408, 425, 429, 500, 502, 503, 504}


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


def generate(client, route, key, instructions, text="", *, image=None, media=None, structured=False, tool=False,
             timeout=None, on_delta=None):
    """按选定协议发送模型请求，并提取调用方所需的文本、结构化内容或工具参数。"""
    protocol = route["protocol"]
    payload = {"model": route["upstreamModelId"]}
    schema = {"type": "object", "properties": {"ok": {"type": "boolean"}}, "required": ["ok"],
              "additionalProperties": False}
    function = {"name": "jobfit_check", "description": "Confirm a test request", "parameters": schema}
    functions = tool if isinstance(tool, list) else [function]
    choice = "auto" if isinstance(tool, list) else "required"
    images = image if isinstance(image, list) else [image] if image else []
    encoded = [base64.b64encode(raw).decode("ascii") for raw in images]
    types = ["image/jpeg" if raw.startswith(b"\xff\xd8") else "image/webp" if raw.startswith(b"RIFF")
             else "image/png" for raw in images]
    if protocol == "openai_responses":
        path = "/responses"
        content = [{"type": "input_image", "image_url": "data:" + mime + ";base64," + png} for mime, png in zip(types, encoded)]
        if text:
            content.append({"type": "input_text", "text": text})
        payload.update(instructions=instructions, store=False,
                       input=[{"role": "user", "content": content}] if image else text)
        if structured:
            payload["text"] = {"format": {"type": "json_object"}}
        if tool:
            payload.update(tools=[{"type": "function", **f} for f in functions], tool_choice=choice,
                           parallel_tool_calls=False)
    elif protocol == "openai_chat_completions":
        path = "/chat/completions"
        content = [{"type": "image_url", "image_url": {"url": "data:" + mime + ";base64," + png}} for mime, png in zip(types, encoded)]
        if text:
            content.append({"type": "text", "text": text})
        payload["messages"] = [{"role": "system", "content": instructions},
                               {"role": "user", "content": content if image else text}]
        if structured:
            payload["response_format"] = {"type": "json_object"}
        if tool:
            payload.update(tools=[{"type": "function", "function": f} for f in functions], tool_choice=choice)
    elif protocol == "anthropic_messages":
        path = "/messages"
        content = [{"type": "image", "source": {"type": "base64", "media_type": mime, "data": png}}
                   for mime, png in zip(types, encoded)]
        content.append({"type": "text", "text": text or "请转写这张图片。"})
        payload.update(system=instructions, max_tokens=8192,
                       messages=[{"role": "user", "content": content if image else text}])
        if structured:
            payload["system"] += "\n只返回 JSON 对象，不要包含 Markdown 或说明。"
        if tool:
            payload.update(tools=[{"name": f["name"], "description": f["description"],
                                   "input_schema": f["parameters"]} for f in functions],
                           tool_choice={"type": "auto", "disable_parallel_tool_use": True}
                           if choice == "auto" else {"type": "tool", "name": "jobfit_check"})
    else:
        raise ValueError("Unsupported protocol")

    # 兼容端点的多模态扩展必须先通过相同载荷格式的音轨测试。
    if media:
        mime, raw = media
        data = base64.b64encode(raw).decode("ascii")
        kind = mime.split("/")[0]
        if protocol == "anthropic_messages":
            part = {"type": kind, "source": {"type": "base64", "media_type": mime, "data": data}}
        else:
            url = "data:" + mime + ";base64," + data
            if kind == "audio":
                fmt = {"audio/mpeg": "mp3", "audio/mp4": "m4a"}.get(mime, "wav")
                # Responses 平铺字段，Chat Completions 包在 input_audio 内；两者的 data 都须是 Data URI。
                part = ({"type": "input_audio", "data": url, "format": fmt} if protocol == "openai_responses"
                        else {"type": "input_audio", "input_audio": {"data": url, "format": fmt}})
            else:
                part = ({"type": "input_video", "video_url": url} if protocol == "openai_responses"
                        else {"type": "video_url", "video_url": {"url": url}})
        if protocol == "openai_responses":
            payload["input"] = [{"role": "user", "content": [part, *content]}]
        else:
            payload["messages"][-1]["content"] = [part, *content] if text else [part]
    if on_delta is not None:
        payload["stream"] = True
        if protocol == "openai_chat_completions":
            payload["stream_options"] = {"include_usage": True}
    with model_call(route, instructions, payload, key) as record:
        if on_delta is not None:
            result = streaming.request(client, route["endpoint"] + path, headers(protocol, key),
                                       payload, timeout, protocol, on_delta)
            record(result)
            return _parse(result, protocol, tool, functions)
        result = client.post(route["endpoint"] + path, headers=headers(protocol, key), json=payload,
                             timeout=timeout).raise_for_status()
        try:
            result = result.json()
        except ValueError:
            record(result.text)
            raise
        record(result)
        return _parse(result, protocol, tool, functions)


def _parse(result, protocol, tool, functions):
    if isinstance(tool, list):
        if protocol == "openai_responses":
            calls = [x for x in result["output"] if x.get("type") == "function_call"]
        elif protocol == "openai_chat_completions":
            calls = [x["function"] for x in result["choices"][0]["message"].get("tool_calls") or []]
        else:
            calls = [x for x in result["content"] if x["type"] == "tool_use"]
        if calls:
            call = calls[0]
            if call["name"] not in {f["name"] for f in functions}:
                raise ValueError("unknown tool")
            return call["name"], call["input"] if "input" in call else json.loads(call["arguments"])
        tool = False
    if protocol == "openai_responses":
        if tool:
            return next(x["arguments"] for x in result["output"]
                        if x["type"] == "function_call" and x["name"] == "jobfit_check")
        # 思考模型的 reasoning 项会把 content 置为 null，不能直接迭代。
        return "".join(p["text"] for m in result["output"] for p in (m.get("content") or [])
                       if p["type"] == "output_text")
    if protocol == "openai_chat_completions":
        message = result["choices"][0]["message"]
        if tool:
            return next(x["function"]["arguments"] for x in message["tool_calls"]
                        if x["function"]["name"] == "jobfit_check")
        return message["content"] or ""
    if tool:
        return json.dumps(next(p["input"] for p in result["content"]
                               if p["type"] == "tool_use" and p["name"] == "jobfit_check"))
    return "".join(p["text"] for p in result["content"] if p["type"] == "text")


def _digits(text):
    return "".join(ch for ch in text if ch in "0123456789")


def _probe(client, target, key, kind, timeout):
    if kind in ("audio", "video"):
        mime, ext = ("audio/wav", "wav") if kind == "audio" else ("video/mp4", "mp4")
        data = Path(__file__).with_name("check." + ext).read_bytes()
        answer = generate(client, target, key, "仅返回音轨中说出的四个数字，使用阿拉伯数字，不要空格或标点。",
                          media=(mime, data), timeout=timeout)
        return _digits(answer) == "7385"
    if kind == "ocr":
        code, image = image_sample()
        answer = generate(client, target, key, "只返回图中四位数字。", image=image, timeout=timeout)
        return _digits(answer) == code
    if kind == "text":
        answer = generate(client, target, key, "只回复 JOBFIT_OK", "连接测试", timeout=timeout)
        return answer.strip() == "JOBFIT_OK"
    if kind in ("structured_output", "tool_calling"):
        tool = kind == "tool_calling"
        prompt = "调用 jobfit_check，参数 ok 为 true" if tool else '只返回 JSON 对象 {"ok":true}'
        answer = generate(client, target, key, prompt, "验证能力", structured=not tool, tool=tool,
                          timeout=timeout)
        return json.loads(answer).get("ok") is True
    return False


def permanent(error):
    # A 4xx such as 401 or 400 will not improve on retry; transport errors,
    # rate limits, server errors and unexpected payloads may.
    return (isinstance(error, httpx.HTTPStatusError)
            and error.response.status_code not in RETRY_STATUS)


def retry_after(error):
    if isinstance(error, httpx.HTTPStatusError) and error.response.status_code == 429:
        try:
            return min(max(float(error.response.headers.get("Retry-After", "")), 0), 5)
        except (TypeError, ValueError):
            return None
    return None


def describe(error):
    if isinstance(error, httpx.HTTPStatusError):
        return "HTTP " + str(error.response.status_code)
    return type(error).__name__ if error else "unexpected response"


def check(client, target, key, kind, deadline):
    """在剩余时间预算内探测一项能力，并按错误类型决定是否重试。"""
    # Retry a failed sample with a fresh one. The OCR sample is regenerated, so
    # an unlucky code does not fail the capability.
    if monotonic() >= deadline:
        return False, TimeoutError("capability check deadline reached")
    error = None
    for attempt in range(ATTEMPTS):
        remaining = deadline - monotonic()
        if remaining <= 0:
            break
        try:
            if _probe(client, target, key, kind, min(ATTEMPT_TIMEOUT, remaining)):
                return True, error
            error = None
        except (httpx.HTTPError, ValueError, LookupError, TypeError, AttributeError, StopIteration) as exc:
            error = exc
            if permanent(exc):
                break
        if attempt + 1 == ATTEMPTS:
            break
        pause = retry_after(error) if error else None
        pause = 0.4 * (2 ** attempt) if pause is None else pause
        if monotonic() + pause >= deadline:
            break
        time.sleep(pause)
    return False, error


@span("model_probe", root=True)
def probe(provider, key, model, capabilities):
    """在共享时间预算内验证选定的模型能力，并汇总各项能力的状态。"""
    target = dict(protocol=provider.protocol, endpoint=provider.endpoint, upstreamModelId=model.upstreamModelId)
    capture("inputs", {"protocol": provider.protocol, "model": model.upstreamModelId, "capabilities": capabilities})
    checks = []
    deadline = monotonic() + TOTAL_TIMEOUT
    with httpx.Client(timeout=ATTEMPT_TIMEOUT, trust_env=False) as client:
        for kind in dict.fromkeys(capabilities):
            with span("verify_capability") as run:
                capture("inputs", {"capability": kind})
                passed, error = check(client, target, key, kind, deadline)
                capture("outputs", {"passed": passed})
                if run:
                    run["extra"]["metadata"]["capability"] = kind
                    if not passed:
                        run["error"] = "verification_failed"
            if not passed:
                log.warning("capability probe %s failed: %s", kind, describe(error))
            checks.append(dict(kind=kind, state="passed" if passed else "failed",
                               checkedAt=datetime.now(timezone.utc).isoformat(), limits={}))
    capture("outputs", {"checks": checks})
    return checks
