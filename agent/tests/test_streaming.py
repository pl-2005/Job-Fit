import json
import unittest
from unittest.mock import patch
from types import SimpleNamespace
from uuid import uuid4

import httpx

import live
import executions
import import_tasks
from model_settings import protocols


class StreamTest(unittest.TestCase):
    def test_protocols_and_split_utf8(self):
        for protocol, events in [
            ("openai_chat_completions", [
                {"choices": [{"delta": {"reasoning_content": "private"}}]},
                {"choices": [{"delta": {"content": "文字"}}]},
                {"choices": [{"delta": {}, "finish_reason": "stop"}]}, "[DONE]"]),
            ("openai_responses", [
                {"type": "response.output_text.delta", "delta": "文字"},
                {"type": "response.completed", "response": {"status": "completed"}}]),
            ("anthropic_messages", [
                {"type": "content_block_delta", "delta": {"type": "thinking_delta", "thinking": "private"}},
                {"type": "content_block_delta", "delta": {"type": "text_delta", "text": "文字"}},
                {"type": "message_stop"}])
        ]:
            with self.subTest(protocol=protocol):
                received = []
                self.assertEqual(self.generate(protocol, events, received), "文字")
                self.assertEqual(received, ["文字"])

    def generate(self, protocol, events, received):
        def chunks():
            for event in events:
                raw = event if isinstance(event, str) else json.dumps(event, ensure_ascii=False)
                for byte in (": ping\r\ndata: " + raw + "\r\n\r\n").encode():
                    yield bytes([byte])

        def reply(request):
            self.assertTrue(json.loads(request.content)["stream"])
            return httpx.Response(200, headers={"content-type": "text/event-stream"}, content=chunks())

        route = dict(protocol=protocol, upstreamModelId="test", endpoint="http://localhost")
        with httpx.Client(transport=httpx.MockTransport(reply)) as client:
            return protocols.generate(client, route, "fixture", "test", on_delta=received.append)

    def test_disconnect_does_not_return_even_parseable_text(self):
        received = []
        with self.assertRaises(httpx.RemoteProtocolError):
            self.generate("openai_chat_completions", [{"choices": [{"delta": {"content": "{}"}}]}], received)
        self.assertEqual(received, ["{}"])

    def test_partial_json_isolated_and_replaceable(self):
        request = SimpleNamespace(operation="resume_revise", taskId=uuid4(), unitId=uuid4(), attemptId=uuid4())
        self.addCleanup(live.discard, request.attemptId)
        preview = live.Preview(request)
        preview.delta('{"note":"正在')
        frame, = live.updates(request.taskId, 0)
        self.assertEqual(frame["items"][0]["text"], "正在")
        self.assertFalse(live.updates(uuid4(), 0))
        self.assertFalse(live.updates(request.taskId, frame["version"]))
        preview.delta('修改","changes":[{"text":"hidden"}]}')
        frame, = live.updates(request.taskId, frame["version"])
        self.assertEqual(frame["items"], [dict(title="", text="正在修改")])
        preview.start()
        self.assertFalse(live.updates(request.taskId, 0)[0]["items"])
        live.discard(request.attemptId)
        self.assertFalse(live.updates(request.taskId, 0))

    def test_ocr_reports_a_completed_page_before_the_next(self):
        request = SimpleNamespace(taskId=uuid4(), unitId=uuid4(), attemptId=uuid4(),
                                  materials=[SimpleNamespace(refId=uuid4()) for _ in range(2)])
        self.addCleanup(live.discard, request.attemptId)

        def send(_, image):
            if image == request.materials[1]:
                frame, = live.updates(request.taskId, 0)
                self.assertEqual(frame["items"], [dict(title="已识别 1 / 2 页", text="第一页")])
                return "第二页"
            return "第一页"

        output = import_tasks.ocr(SimpleNamespace(request=request, preview=live.Preview(request),
                                                  read=lambda ref: ref, send=send))
        self.assertEqual([page["text"] for page in output["pages"]], ["第一页", "第二页"])

    def test_single_json_response_from_compatible_gateway(self):
        def respond(_):
            return httpx.Response(200, json={"choices": [{"message": {"content": "完整回复"}}]})

        route = dict(protocol="openai_chat_completions", upstreamModelId="test", endpoint="http://localhost")
        with httpx.Client(transport=httpx.MockTransport(respond)) as client:
            answer = protocols.generate(client, route, "fixture", "test", on_delta=self.fail)
        self.assertEqual(answer, "完整回复")

    def test_interruption_never_saves_a_reply(self):
        request = SimpleNamespace(operation="resume_revise", attemptId=uuid4(), unitId=uuid4(), taskId=uuid4())

        def interrupted(_):
            live.Preview(request).delta('{"note":"临时回复","changes":[]}')
            raise httpx.RemoteProtocolError("no terminal event")

        with (patch.object(executions, "Execution"), patch.object(executions, "save") as save,
              patch.object(executions, "run_resume", interrupted), self.assertLogs("executions")):
            executions.run(request)
        self.assertEqual([call.args[1] for call in save.call_args_list], ["running", "unknown"])
        self.assertFalse(live.updates(request.taskId, 0))
