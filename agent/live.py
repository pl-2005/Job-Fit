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


def revision_entries(operation, data, base):
    yield "", text(data.get("note"))
    original = {row["id"]: (index, row) for index, row in enumerate(base.get("sections", []), 1)}
    for index, row in enumerate(rows(data, "changes"), 1):
        section_id = row.get("id")
        if section_id is not None:
            if not isinstance(section_id, str) or section_id not in original:
                continue
            number, section = original[section_id]
            title = text(section.get("title")) or f"第 {number} 段"
            action = "修改"
        else:
            title = text(row.get("title")) or f"建议 {index}"
            action = "新增"

        if "text" in row and row["text"] is None:
            if section_id is not None:
                yield f"删除 · {title}", ""
            continue

        body = text(row.get("text"))
        new_title = text(row.get("title"))
        position = row.get("position")
        details = []
        if section_id is not None and new_title and new_title != title:
            details.append(f"标题改为「{new_title}」")
        if type(position) is int and 1 <= position <= 100:
            details.append(f"调整至第 {position} 段")
        if body:
            details.append(body)
        if details:
            yield f"{action} · {title}", "\n".join(details)

    layout = data.get("layout")
    if operation == "pdf_adjust" and isinstance(layout, dict):
        previous = base.get("layout", {})
        for key, label, unit, minimum, maximum in (
            ("font", "字号", "pt", 9, 16),
            ("gap", "段距", "pt", 0, 32),
            ("margin", "页边距", "mm", 10, 32),
        ):
            value = layout.get(key)
            if type(value) is int and minimum <= value <= maximum and value != previous.get(key):
                before = f"{previous[key]} {unit} → " if key in previous else ""
                yield label, f"{before}{value} {unit}"


def entries(operation, data, revision_base):
    if operation in ("global_chat", "pdf_adjust", "resume_revise"):
        yield from revision_entries(operation, data, revision_base)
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
        self.revision_base = {}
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
            self.publish(entries(self.request.operation, data, self.revision_base))

    def step(self, title, body):
        self.lines.append((title, text(body)))
        self.lines = self.lines[-20:]
        self.publish(reversed(self.lines))
