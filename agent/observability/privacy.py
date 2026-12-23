"""Project each completed run onto the configured wire format before queueing."""
import json
import os
import re
from uuid import UUID

REDACTED = "[REDACTED]"
SECRET = (r"(?:authorization|auth|proxy[-_ ]?authorization|(?:x[-_ ]?)?api[-_ ]?key|"
          r"(?:access|refresh|id|auth|session|bearer)?[-_ ]?token|password|passwd|secret(?:[-_ ]?key)?|"
          r"cookie|session[-_ ]?id|credential[s]?|private[-_ ]?key|密码|密钥)")
FIELD = re.compile(SECRET + r"$", re.I)
ASSIGN = re.compile(r"""(?i)(\b""" + SECRET + r"""["']?\s*[:=]\s*)(?:"(?:\\.|[^"\\])*"|'[^']*'|[^\s,;}&]+)""")
AUTH = re.compile(r"(?i)\b(?:Bearer|Basic)\s+[^\s,;\"']+")
KEY = re.compile(r"(?i)\b(?:sk-[\w-]{6,}|lsv2_[\w-]+|gh[pousr]_[\w-]+|eyJ[\w-]+\.[\w-]+\.[\w-]+)")
USERINFO = re.compile(r"(?i)(\b[a-z][a-z0-9+.-]{0,24}://)[^/\s]+@")
MEDIA = re.compile(r"data:[\w.+/-]+;base64,[a-zA-Z0-9+/=\r\n]+")
PEM = re.compile(r"-----BEGIN [^-]*PRIVATE KEY-----.*?-----END [^-]*PRIVATE KEY-----", re.S)
CONTACT = re.compile(r"[\w.+-]{1,128}@[\w.-]+|\b1[3-9]\d{9}\b|\b\d{17}[\dxX]\b")


class Privacy:
    def __init__(self, settings):
        self.level = settings.level
        self.secrets = {settings.key}
        self.secrets.update(v for k, v in os.environ.items() if v and (FIELD.search(k) or k == "PGPASSWORD"))

    def text(self, value):
        for secret in sorted(self.secrets, key=len, reverse=True):
            if secret and secret in value:
                value = value.replace(secret, REDACTED)
        value = MEDIA.sub("[media]", value)
        value = USERINFO.sub(r"\1", PEM.sub(REDACTED, value))
        value = ASSIGN.sub(r"\1[REDACTED]", KEY.sub(REDACTED, AUTH.sub(REDACTED, value)))
        return CONTACT.sub(REDACTED, value) if self.level == "sanitized" else value

    def clean(self, value, *, content=False):
        if isinstance(value, dict):
            result = {}
            for k, v in value.items():
                k = str(k)
                if FIELD.search(k) or k.lower() in ("headers", "cookies"):
                    v = REDACTED
                elif content and self.level == "sanitized" and k.lower() in (
                        "name", "address", "email", "phone", "mobile", "idcard", "contacts"):
                    v = REDACTED
                elif (k == "data" and value.get("type") in ("base64", "input_audio")) or (
                        k in ("image", "png") and isinstance(v, str)):
                    v = "[media]"
                else:
                    v = self.clean(v, content=content)
                result[self.text(k)] = v
            return result
        if isinstance(value, (list, tuple)):
            return [self.clean(v, content=content) for v in value]
        if isinstance(value, bytes):
            try:
                value = value.decode("utf-8")
            except UnicodeDecodeError:
                return {"binary_bytes": len(value)}
        if isinstance(value, str):
            if value.lstrip().startswith(("{", "[")):
                try:
                    parsed = json.loads(value)
                except (ValueError, RecursionError):
                    pass
                else:
                    cleaned = self.clean(parsed, content=content)
                    if cleaned != parsed:
                        return json.dumps(cleaned, ensure_ascii=False)
            if content and self.level == "sanitized":
                return "[text]"
            return self.text(value)
        if isinstance(value, UUID):
            return str(value)
        if content and self.level == "sanitized" and isinstance(value, int) and abs(value) >= 10**9:
            return REDACTED
        if value is None or isinstance(value, (int, float, bool)):
            return value
        return "[omitted]"

    def prepare(self, runs):
        for run in runs:
            run["extra"] = self.clean(run["extra"])
            for field in ("inputs", "outputs"):
                run[field] = {} if self.level == "metadata" else self.clean(run[field], content=True)
            if run.get("error"):
                if self.level == "full":
                    run["error"] = self.clean(run["error"])
                elif len(run["error"]) > 64 or not re.fullmatch(r"\w+", run["error"]):
                    run["error"] = "execution_failed"
        return runs
