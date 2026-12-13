"""Read only the provider metadata needed to select models."""
import json
from time import monotonic

import httpx

from .protocols import headers


def clean(value, limit):
    if isinstance(value, str) and value.isprintable() and len(value) <= limit:
        return value.strip()
    return ""


def echoes_key(value, key):
    return value == key or (len(key) >= 6 and key in value)


def entry(item, key):
    """提取模型选择所需字段，并过滤回显供应商密钥的目录数据。"""
    if isinstance(item, str):
        item = {"id": item}
    if not isinstance(item, dict):
        return None
    identifier = clean(item.get("id"), 200)
    if not identifier or echoes_key(identifier, key):
        return None
    label = clean(item.get("display_name"), 120) or clean(item.get("name"), 120)
    if not label or echoes_key(label, key):
        label = identifier[:120]
    limit = item.get("max_input_tokens")
    if type(limit) is not int or not 1 <= limit <= 2147483647:
        limit = None
    return dict(id=identifier, label=label, maxInputTokens=limit)


def discover(provider, key):
    """读取有限页数的供应商模型目录，按模型 ID 去重。"""
    models = {}
    cursors = set()
    params = {}
    remaining = 4 * 1024 * 1024
    deadline = monotonic() + 15
    try:
        with httpx.Client(timeout=10, trust_env=False, headers=headers(provider.protocol, key)) as client:
            for _ in range(20):
                with client.stream("GET", provider.endpoint + "/models", params=params) as response:
                    response.raise_for_status()
                    body = bytearray()
                    for chunk in response.iter_bytes():
                        remaining -= len(chunk)
                        if remaining < 0 or monotonic() > deadline:
                            return None
                        body.extend(chunk)
                page = json.loads(body)
                data = page.get("data", page.get("models")) if isinstance(page, dict) else page
                if not isinstance(data, list):
                    return None
                for item in data:
                    model = entry(item, key)
                    if model:
                        models.setdefault(model["id"], model)
                    if len(models) > 5000:
                        return None
                if not isinstance(page, dict) or not page.get("has_more"):
                    return list(models.values()) if models or not data else None
                cursor = clean(page.get("last_id"), 200)
                if not cursor or cursor in cursors:
                    return None
                cursors.add(cursor)
                params = {"after_id": cursor}
    except (httpx.HTTPError, httpx.InvalidURL, ValueError, RecursionError):
        return None
    return None
