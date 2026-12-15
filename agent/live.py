"""Transient, replaceable previews. Only validated execution results enter storage."""
from threading import Lock
from time import monotonic_ns

from pydantic_core import from_json

_lock = Lock()
_active = {}


def updates(task, after):
    with _lock:
        return [item for item in _active.values() if item["taskId"] == task and item["version"] > after]


def discard(attempt):
    with _lock:
        _active.pop(attempt, None)


def text(value):
    return value[:12000] if isinstance(value, str) else ""


def rows(data, key):
    items = data.get(key)
    if isinstance(items, list):
        yield from (item for item in items if isinstance(item, dict))


def entries(operation, data):
    if operation in ("pdf_adjust", "resume_revise"):
        yield "", text(data.get("note"))
    elif operation == "resume_generate":
        for row in rows(data, "sections"):
            yield text(row.get("title")), text(row.get("text"))
    elif operation == "job_analyze":
        labels = {"required":"必需", "preferred":"加分", "responsibility":"职责", "unclear":"存疑"}
        for row in rows(data, "requirements"):
            if quote := text(row.get("quote")):
                yield labels.get(text(row.get("category")), "岗位要求"), quote
    elif operation == "import_extract":
        for row in rows(data, "candidates"):
            fields = row.get("data")
            if isinstance(fields, dict):
                values = [text(value) for value in fields.values() if isinstance(value, str)]
                facts = fields.get("facts")
                if isinstance(facts, list):
                    values.extend(text(fact) for fact in facts)
                yield "候选资料", " · ".join(filter(None, values))
    elif operation.startswith("interview_"):
        for row in rows(data, "questions"):
            parts = [text(row.get(k)) for k in ("answerSummary", "evaluation", "suggestedAnswer")]
            yield text(row.get("question")), "\n".join(filter(None, parts))


class Preview:
    def __init__(self, request):
        self.request = request
        self.lines = []
        self.buffer = ""
        self.last_size = 0

    def publish(self, items):
        request = self.request
        preview = []
        remaining = 48000
        for title, body in items:
            if not (title or body):
                continue
            title = title[:255]
            body = body[:remaining]
            preview.append(dict(title=title, text=body))
            remaining -= len(title) + len(body)
            if remaining <= 0 or len(preview) >= 200:
                break
        with _lock:
            previous = _active.get(request.attemptId)
            if preview == (previous["items"] if previous else []):
                return
            _active[request.attemptId] = dict(taskId=request.taskId, unitId=request.unitId,
                attemptId=request.attemptId, version=monotonic_ns(), items=preview)

    def start(self):
        if self.buffer:
            self.publish([])
        self.buffer = ""
        self.last_size = 0

    def delta(self, piece):
        if len(self.buffer) >= 500000:
            return
        self.buffer += piece
        if len(self.buffer) > 12000 and len(self.buffer) - self.last_size < 128 and "}" not in piece:
            return
        self.last_size = len(self.buffer)
        try:
            data = from_json(self.buffer, allow_partial="trailing-strings")
        except ValueError:
            return
        if isinstance(data, dict):
            self.publish(entries(self.request.operation, data))

    def step(self, title, body):
        self.lines.append((title, text(body)))
        self.lines = self.lines[-20:]
        self.publish(reversed(self.lines))
