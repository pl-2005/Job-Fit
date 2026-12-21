import json
import unittest
from types import SimpleNamespace
from unittest.mock import Mock
from uuid import uuid4

import httpx

from interview import analyze


class InterviewTest(unittest.TestCase):
    def execution(self, rows, media=False):
        ref = SimpleNamespace(refId=uuid4(), kind="media" if media else "interview_text", mimeType="audio/wav")
        execution = Mock(url="http://local/test")
        execution.request = SimpleNamespace(materials=[ref], taskId=uuid4(), unitId=uuid4(), confirmationId=uuid4(),
            operation="interview_media" if media else "interview_text",
            input={"params": dict(roundId=str(uuid4()), materialRefId=str(ref.refId))})
        execution.read.return_value = "面试记录".encode()
        if not media:
            for row in rows:
                row.setdefault("sources", [dict(startOffset=0, endOffset=2)])
        execution.send.return_value = json.dumps(dict(questions=rows))
        return execution

    def test_technical_and_blank(self):
        execution = self.execution([dict(question="如何去重？", suggestedAnswer="用唯一约束。"),
                                    dict(question="还有问题吗？", suggestedAnswer=" 无建议 ")])
        rows = analyze(execution)["questions"]
        self.assertEqual(rows[0]["suggestedAnswer"], "用唯一约束。")
        self.assertIsNone(rows[1]["suggestedAnswer"])
        self.assertIsNone(rows[0]["answerSummary"])
        execution.client.post.assert_not_called()
        execution.send.assert_called_once()

    def test_personal_media(self):
        execution = self.execution([dict(question="项目职责？", profileQuery="project"),
                                    dict(question="项目结果？", profileQuery="project"),
                                    dict(question="如何去重？", suggestedAnswer="唯一约束")], media=True)

        def lookup(url, json):
            self.assertEqual(json["arguments"], dict(source="profile", query="project"))
            self.assertEqual(json["roundId"], execution.request.input["params"]["roundId"])
            return httpx.Response(200, request=httpx.Request("POST", url),
                                  json=dict(callId=json["callId"], data=dict(matches=[dict(role="开发")])))

        execution.client.post.side_effect = lookup
        execution.send.side_effect = [execution.send.return_value, json.dumps(dict(answers=[
            dict(index=0, suggestedAnswer="我负责开发。"), dict(index=1, suggestedAnswer=None),
            dict(index=2, suggestedAnswer="错误覆盖")]))]
        rows = analyze(execution)["questions"]
        execution.client.post.assert_called_once()
        self.assertNotIn("media", execution.send.call_args.kwargs)
        self.assertIn("开发", execution.send.call_args.args[1])
        self.assertNotIn("profileQuery", rows[0])
        self.assertEqual([r["suggestedAnswer"] for r in rows], ["我负责开发。", None, "唯一约束"])

    def test_lookup_unavailable(self):
        execution = self.execution([dict(question="项目职责？", profileQuery="project")])
        execution.client.post.side_effect = httpx.ConnectError("offline")
        self.assertIsNone(analyze(execution)["questions"][0]["suggestedAnswer"])
        execution.send.assert_called_once()

    def test_invalid_source_before_lookup(self):
        execution = self.execution([dict(question="项目职责？", profileQuery="project", sources=[])])
        with self.assertRaises(ValueError):
            analyze(execution)
        execution.client.post.assert_not_called()
