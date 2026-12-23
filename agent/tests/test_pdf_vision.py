import base64
import json
import unittest
from types import SimpleNamespace
from unittest.mock import Mock
from uuid import uuid4

from model_settings import protocols
from resume_agent.revision import revise


class PdfVisionTest(unittest.TestCase):
    def setUp(self):
        self.layout = dict(gap=10, margin=17, font=11)
        self.docs = dict(user_input=[dict(instruction="调整第 3 页")], draft=[
            dict(selectedFacts=0, sections=[], layout=self.layout, visualCheck=True)])
        request = SimpleNamespace(operation="pdf_adjust", taskId=uuid4(), unitId=uuid4(), route={"pdfVision": True},
                                  confirmationId=uuid4(), input={"params": {"turnId": str(uuid4())}})
        self.exec = SimpleNamespace(request=request, preview=Mock(), client=Mock(), send=Mock(),
                                    url="http://local", limit=32768)
        self.calls = []
        self.blocking = False

        def post(url, json, timeout):
            self.assertEqual(url, "http://local/tools")
            self.assertEqual(json["roundId"], request.input["params"]["turnId"])
            self.assertEqual(json["arguments"]["page"], 3)
            self.calls.append(json)
            data = dict(pageCount=4, issues=[{"severity": "blocking"}] if self.blocking else [],
                        measurements=[dict(page=i, blocks=[[1]]) for i in range(1, 5)],
                        images=[dict(page=i, png=base64.b64encode(bytes([i, len(self.calls)])).decode())
                                for i in (1, 3, 4)])
            response = Mock()
            response.raise_for_status.return_value.json.return_value = dict(callId=json["callId"], data=data)
            return response
        self.exec.client.post.side_effect = post

    def run_review(self, *verdicts):
        self.exec.send.side_effect = [json.dumps(v) for v in (
            dict(note="初稿", layout={"gap": 7}, changes=[]), *verdicts)]
        return revise(self.exec, "", self.docs, "")

    def test_iterate_with_exact_candidate_images(self):
        result = self.run_review(dict(decision="retry", reason="留白", layout={"gap": 8}),
                                 dict(decision="accept", reason="合适"))
        self.assertEqual([c["name"] for c in self.calls], ["read_preview", "render_preview", "render_preview"])
        self.assertEqual(self.calls[-1]["arguments"]["layout"], result["layoutAfter"])
        self.assertEqual(result["layoutAfter"]["gap"], 8)
        self.assertEqual(self.layout["gap"], 10)
        self.assertIn("合适", result["note"])
        self.assertIn("段距 8 pt", result["note"])
        self.assertNotIn("初稿", result["note"])
        final = self.exec.send.call_args
        self.assertEqual(final.kwargs["image"], [bytes([i, n]) for n in (1, 3) for i in (1, 3, 4)])
        self.assertNotIn("blocks", json.loads(final.args[1])["after"]["pages"][1])

    def test_header_and_template_review_is_atomic(self):
        self.docs["draft"][0].update(header=dict(name="原名", lines=[], showPhoto=False),
                                     templateId="old", templates={"single": "new"})
        self.exec.send.side_effect = [json.dumps(r) for r in (
            dict(note="改顶栏", changes=[], header=dict(name="测试"), template="single"),
            dict(decision="reject", reason="溢出"))]
        result = revise(self.exec, "", self.docs, "")
        self.assertEqual(self.calls[-1]["arguments"]["headerAfter"]["name"], "测试")
        self.assertEqual(self.calls[-1]["arguments"]["templateAfter"], "new")
        self.assertNotIn("templateAfter", result)
        self.assertNotIn("headerAfter", result)

    def test_reject_or_block_retains_original(self):
        for decision in ("reject", "accept"):
            self.blocking = decision == "accept"
            result = self.run_review(dict(decision=decision, reason="无法通过"))
            self.assertEqual(result["layoutAfter"], self.layout)
            self.assertEqual(result["patches"], [])

    def test_combined_edit_renders_the_patches_submitted_for_confirmation(self):
        section = dict(id=str(uuid4()), title="项目", text="项目描述")
        self.docs["draft"][0]["sections"] = [dict(id=section["id"], title="项目", length=4)]
        self.docs["user_input"][0]["instruction"] = "第三页精简文字并调整段距"
        render = self.exec.client.post.side_effect

        def post(url, json, **kwargs):
            if json["name"] != "read_draft":
                return render(url, json, **kwargs)
            response = Mock()
            response.raise_for_status.return_value.json.return_value = dict(
                callId=json["callId"], remaining=6, data=dict(matches=[section], more=False))
            return response

        self.exec.client.post.side_effect = post
        self.exec.send.side_effect = [json.dumps(v) for v in (
            dict(tool="read_draft", arguments={}),
            dict(note="精简", layout={"gap": 6}, changes=[dict(section, text="描述")]),
            dict(decision="accept", reason="间距合适"))]
        result = revise(self.exec, "", self.docs, "")
        self.assertEqual(self.calls[-1]["arguments"]["patches"], result["patches"])
        self.assertEqual(result["patches"][0]["after"]["text"], "描述")
        self.assertEqual(result["layoutAfter"]["gap"], 6)

    def test_retry_limit_never_publishes_unreviewed_changes(self):
        result = self.run_review(dict(decision="retry", reason="留白", layout={"gap": 8}),
                                 dict(decision="retry", reason="仍有留白", layout={"gap": 9}))
        self.assertEqual(len(self.calls), 3)
        self.assertEqual(result["layoutAfter"], self.layout)

    def test_visual_question_reads_images_on_demand(self):
        self.exec.send.side_effect = [json.dumps(dict(tool="read_preview", arguments={})),
                                      json.dumps(dict(note="留白合适", changes=[]))]
        revise(self.exec, "", self.docs, "")
        first, second = self.exec.send.call_args_list
        self.assertIn("read_preview", first.args[0])
        self.assertNotIn("image", first.kwargs)
        self.assertEqual(len(second.kwargs["image"]), 3)
        self.assertEqual([c["name"] for c in self.calls], ["read_preview"])

    def test_text_only_does_not_upload_pages(self):
        self.docs["user_input"][0]["instruction"] = "解释一下什么是动词"
        self.exec.send.return_value = json.dumps(dict(note="说明", changes=[]))
        revise(self.exec, "", self.docs, "")
        self.assertFalse(self.calls)
        self.assertNotIn("image", self.exec.send.call_args.kwargs)

    def test_restricted_scope_keeps_text_path(self):
        del self.docs["draft"][0]["visualCheck"]
        self.run_review()
        self.assertFalse(self.calls)
        self.assertNotIn("image", self.exec.send.call_args.kwargs)

    def test_missing_capability_stops_before_render(self):
        self.exec.request.route.clear()
        self.run_review()
        self.assertNotIn("read_preview", self.exec.send.call_args.args[0])
        self.assertFalse(self.calls)

    def test_protocols_include_text_with_multiple_images(self):
        for name, response in [
            ("openai_responses", {"output": [{"content": [{"type": "output_text", "text": "{}"}]}]}),
            ("openai_chat_completions", {"choices": [{"message": {"content": "{}"}}]}),
            ("anthropic_messages", {"content": [{"type": "text", "text": "{}"}]})
        ]:
            client = Mock()
            client.post.return_value.raise_for_status.return_value.json.return_value = response
            route = dict(protocol=name, upstreamModelId="test", endpoint="http://local")
            protocols.generate(client, route, "fixture", "instruction", "context", image=[b"a", b"b"], structured=True)
            payload = client.post.call_args.kwargs["json"]
            parts = (payload.get("input") or payload["messages"])[-1]["content"]
            self.assertEqual(len(parts), 3)
            self.assertEqual(parts[-1]["text"], "context")
            self.assertIn("YQ==", json.dumps(parts[0]))
            self.assertIn("Yg==", json.dumps(parts[1]))
            protocols.generate(client, route, "fixture", "查看照片", "context",
                               image=[bytes.fromhex("ffd8ff"), b"RIFF1234WEBP"], structured=True)
            payload = client.post.call_args.kwargs["json"]
            parts = (payload.get("input") or payload["messages"])[-1]["content"]
            self.assertIn("image/jpeg", json.dumps(parts[0]))
            self.assertIn("image/webp", json.dumps(parts[1]))

