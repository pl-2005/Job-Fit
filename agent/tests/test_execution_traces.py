import base64
import hashlib
import json
from collections import defaultdict
from types import SimpleNamespace
from typing import get_args
from unittest import TestCase
from unittest.mock import patch
from uuid import uuid4

import httpx

import executions
from observability import tracing
from observability.config import Settings


MODEL = "openai_responses"


class ExecutionTraces(TestCase):
    def run_task(self, operation, materials, models, *, params=None, tools=None):
        bodies = {}
        refs = []
        for kind, body in materials:
            if not isinstance(body, bytes):
                body = json.dumps(body).encode()
            ref_id = uuid4()
            bodies[str(ref_id)] = body
            refs.append(executions.Material(refId=ref_id, kind=kind, byteSize=len(body),
                sha256=hashlib.sha256(body).hexdigest(), mimeType="audio/wav" if kind == "media" else None))
        target = dict(protocol=MODEL, endpoint="https://model.invalid", upstreamModelId="test",
                      modelId="test", pdfVision=True, maxInputTokens=32768)
        req = executions.Submit(operation=operation, taskId=uuid4(), unitId=uuid4(), attemptId=uuid4(),
            confirmationId=uuid4(), route=target, inputHash="test", materials=refs,
            input=dict(kind=operation, params=dict(roundId=str(uuid4()), turnId=str(uuid4()),
                       materialRefId=str(refs[0].refId), **(params or {}))))
        models = iter(models)

        def respond(request):
            path = request.url.path
            if path.endswith("/responses"):
                result = next(models)
                if isinstance(result, tuple):
                    name, args = result
                    output = [dict(type="function_call", name=name, arguments=json.dumps(args))]
                else:
                    text = result if isinstance(result, str) else json.dumps(result)
                    output = [dict(content=[dict(type="output_text", text=text)])]
                return httpx.Response(200, json=dict(output=output))
            if path.endswith("/send-authorization"):
                return httpx.Response(200, json={**request.url.params, "route": target})
            if path.endswith("/tools"):
                call = json.loads(request.content)
                name, args = call["name"], call["arguments"]
                if name == "read_context" and args["source"] == "catalog":
                    data = dict(sources=["profile"])
                else:
                    data = tools[name]
                return httpx.Response(200, json=dict(callId=call["callId"], data=data, remaining=2))
            return httpx.Response(200, content=bodies[path.rsplit("/", 1)[-1]])

        traces = []
        worker = SimpleNamespace(settings=Settings("test", "https://trace.invalid", "trace-key", level="full"),
                                 submit=traces.append)
        execution_type = executions.Execution
        with (httpx.Client(transport=httpx.MockTransport(respond)) as client,
              patch.object(tracing, "_exporter", worker),
              patch.object(executions, "Execution", side_effect=lambda req, _: execution_type(req, client)),
              patch.object(executions, "route", return_value=target),
              patch.object(executions.registry, "resolve", return_value="provider-secret"),
              patch.object(executions.registry, "input_limit", return_value=32768),
              patch.object(executions, "save", side_effect=lambda req, phase, *args: phase) as save):
            executions.run(req)
        self.assertEqual(save.call_args.args[1], "completed", json.dumps(traces, default=str))
        self.assertIsNone(next(models, None), "unused model response")
        runs, = traces
        self.assertNotIn("provider-secret", json.dumps(runs, default=str))
        children = defaultdict(list)
        for run in sorted(runs, key=lambda r: r["dotted_order"]):
            children[run.get("parent_run_id")].append(run)
        root, = children[None]
        self.assertEqual(root["name"], operation)

        def tree(parent):
            return [r["name"] if r["id"] not in children else (r["name"], tree(r["id"]))
                    for r in children[parent]]

        return tree(root["id"]), runs

    def test_business_task_trees(self):
        fact_id, requirement_id = str(uuid4()), str(uuid4())
        user_input = ("user_input", dict(instruction="Help"))
        draft = ("draft", dict(sections=[], selectedFacts=0, visualCheck=True, layout=dict(font=11, gap=10, margin=17),
                              header=dict(name="Test", lines=[], showPhoto=False)))
        consultation = ("model_decision", [MODEL])
        load = ("load_context", ["read_context"])
        validation = "validate_result"
        media = b"\x89PNG synthetic media"
        png = base64.b64encode(media).decode()
        preview = dict(pageCount=1, images=[dict(page=1, png=png)], issues=[], measurements=[])
        interview_response = dict(questions=[dict(question="Project?", profileQuery="project")])
        profile = dict(matches=[dict(title="Project")], more=False)
        cases = {
            "job_analyze": ([('jd', b'Python')], [dict(tool="read_context", arguments={"source": "profile"}),
                dict(languageHint="en", requirements=[dict(category="required", quote="Python")])],
                [load, "read_material", ("LangGraph", [("analyze", [consultation, "validate_tool_request",
                    "read_context", consultation, validation])])], {"tools": {"read_context": profile}}),
            "evidence_lookup": ([('summary', [dict(id=requirement_id)])], [
                ("search_confirmed_experiences", dict(requirementId=requirement_id, keywords=["Python"])),
                dict(evidence=[], gaps=[])],
                [load, "read_material", ("LangGraph", [("decide", [consultation, "route_after_decision"]),
                    ("lookup", ["validate_tool_request", "search_confirmed_experiences"]),
                    ("decide", [consultation, validation, "route_after_decision"])])],
                {"tools": {"search_confirmed_experiences": {"matches": []}}}),
            "resume_generate": ([('fact', dict(revisionId=fact_id))], [dict(sections=[dict(text="Python",
                refs=[dict(factRevisionId=fact_id, fieldPaths=["/label"])])], missing=[])],
                [load, "read_material", ("LangGraph", [("generate", [consultation, validation])])],
                {"params": {"language": "en"}}),
            "global_chat": ([user_input], [dict(tool="search_workspace", arguments=dict(source="profile")),
                dict(tool="search_history"), dict(note="Done")],
                ["read_material", ("LangGraph", [("chat", [consultation, "validate_tool_request", "search_workspace",
                    consultation, "validate_tool_request", "search_history", consultation, validation])])],
                {"tools": {"search_workspace": profile, "search_history": profile}}),
            "resume_revise": ([user_input, draft], [dict(note="Done", changes=[])],
                ["read_material", "read_material", ("LangGraph", [("chat", [consultation, validation,
                    "validate_references", "build_patches"])])], {}),
            "chat_compress": ([user_input], [" Summary "], ["read_material", ("LangGraph",
                [("chat", [("summarize", [MODEL]), "normalize_summary"])])], {"params": dict(fromSeq="1", toSeq="2")}),
            "pdf_adjust": ([user_input, draft], [dict(tool="set_pdf_photo", arguments=dict(photoId=None)),
                dict(note="Done", changes=[], layout={"gap": 7}),
                dict(decision="retry", reason="Spacing", layout={"gap": 8}), dict(decision="accept", reason="Good")],
                ["read_material", "read_material", ("LangGraph", [("chat", [consultation, "validate_tool_request",
                    "set_pdf_photo", consultation, validation, "validate_references", "build_patches",
                    "validate_layout_changes", "read_preview", *[("review_candidate", ["render_preview",
                        ("compare_preview", [MODEL, validation])])]*2])])],
                {"tools": {"read_preview": preview, "render_preview": preview}}),
            "ocr": ([('scan', media), ('scan', media)], ["Page 1", "Page 2"],
                [load, *[("recognize_page", ["read_material", consultation, "record_transcription"])]*2], {}),
            "import_extract": ([('text', b'Python')], [dict(candidates=[])],
                [load, "read_material", ("extract_candidates", [consultation]), validation], {}),
            "interview_text": ([('interview_text', b'Project?')], [dict(questions=[dict(question="Project?",
                sources=[dict(startOffset=0, endOffset=8)])])],
                [load, "read_material", ("extract_questions", [consultation]), validation, "personalize_answers"], {}),
            "interview_media": ([('media', media)], [interview_response,
                dict(answers=[dict(index=0, suggestedAnswer="I built it.")])],
                [load, "read_material", ("extract_questions", [consultation]), validation,
                    ("personalize_answers", ["search_workspace", ("generate_suggestions", [MODEL]), validation])],
                {"tools": {"search_workspace": profile}}),
        }
        self.assertEqual(set(cases), set(get_args(executions.Purpose)))
        for operation, (materials, models, expected, options) in cases.items():
            with self.subTest(operation=operation):
                actual, runs = self.run_task(operation, materials, models, **options)
                self.assertEqual(actual, expected)
                self.assertNotIn(png, json.dumps(runs, default=str))
