import json
import unittest
from types import SimpleNamespace
from unittest.mock import Mock
from uuid import uuid4

from resume_agent.revision import revise


class ChatToolTest(unittest.TestCase):
    def setUp(self):
        self.section = dict(id=str(uuid4()), title="项目", text="原文")
        self.fact = dict(revisionId=str(uuid4()), data={"facts": ["已核实"]})
        self.docs = dict(user_input=[{"instruction": "改写"}], draft=[dict(
            selectedFacts=1, sections=[dict(id=self.section["id"], title="项目", length=2)])])
        request = SimpleNamespace(operation="resume_revise", taskId=uuid4(), unitId=uuid4(),
                                  confirmationId=uuid4(), input={"params": {"turnId": str(uuid4())}})
        self.execution = SimpleNamespace(request=request, url="http://local", limit=32768, client=Mock(), send=Mock())

        def post(url, json):
            self.assertEqual(url, "http://local/tools")
            self.assertEqual(json["roundId"], request.input["params"]["turnId"])
            rows = {"read_draft": [self.section], "selected_facts": [self.fact], "search_history": [],
                    "search_workspace": [{"source": json["arguments"].get("source")}]}
            response = Mock()
            response.raise_for_status.return_value.json.return_value = dict(
                callId=json["callId"], remaining=7, data=dict(matches=rows[json["name"]], more=False))
            return response

        self.execution.client.post.side_effect = post

    def run_chat(self, *replies):
        self.execution.send.side_effect = [json.dumps(r) for r in replies]
        return revise(self.execution, "", self.docs, "")

    def test_outline_then_section_then_confirmed_fact(self):
        result = self.run_chat(dict(tool="read_draft", arguments=dict(sectionIds=[self.section["id"]])),
                               dict(tool="selected_facts", arguments=dict(query="已核实")),
                               dict(note="完成", changes=[dict(id=self.section["id"], title="项目", text="已核实",
                                    refs=[dict(factRevisionId=self.fact["revisionId"], fieldPaths=["/facts/0"])])]))
        calls = self.execution.send.call_args_list
        self.assertNotIn("原文", calls[0].args[1])
        self.assertIn("原文", calls[1].args[1])
        self.assertNotIn("已核实", calls[1].args[1])
        self.assertIn("/facts/0", calls[2].args[1])
        self.assertEqual(result["patches"][0]["before"], self.section)
        self.assertEqual(len(result["factRefs"]), 1)

    def test_unread_section_cannot_be_deleted(self):
        with self.assertRaisesRegex(ValueError, "not fully read"):
            self.run_chat(dict(note="删", changes=[dict(id=self.section["id"], text=None)]))

    def test_regenerates_invalid_json_after_tool_lookup(self):
        final = json.dumps(dict(note="完成", changes=[
            dict(id=self.section["id"], title="项目", text="改写正文")]))
        self.execution.send.side_effect = [
            json.dumps(dict(tool="read_draft")),
            json.dumps(dict(tool="search_workspace", arguments=dict(source="profile"))),
            final + "\n\n补充说明。",
            final,
        ]

        result = revise(self.execution, "", self.docs, "")

        self.assertEqual(result["patches"][0]["after"]["text"], "改写正文")
        self.assertEqual([c.kwargs["json"]["name"] for c in self.execution.client.post.call_args_list],
                         ["read_draft", "search_workspace"])
        original, correction = self.execution.send.call_args_list[-2:]
        self.assertEqual(original.args[1], correction.args[1])
        self.assertTrue(correction.kwargs["structured"])

    def test_repeated_invalid_json_never_dispatches_a_tool(self):
        malformed = json.dumps(dict(tool="read_draft")) + "\n" + json.dumps(dict(tool="search_history"))
        self.execution.send.side_effect = [malformed, malformed]

        with self.assertRaises(json.JSONDecodeError):
            revise(self.execution, "", self.docs, "")

        self.assertEqual(self.execution.send.call_count, 2)
        self.execution.client.post.assert_not_called()

    def test_pdf_header_and_template_without_body(self):
        self.execution.request.operation = "pdf_adjust"
        self.docs["user_input"][0].update(sources=["identity", "profile"])
        header = dict(name="测试", lines=["开发"], showPhoto=True)
        self.docs["draft"][0].update(layout=dict(gap=9, font=11), header=header, hasPhoto=True,
                                     templateId="old", templates={"columns": "new"})
        lines = ["开发 | 13800000000 | test@example.com"]
        result = self.run_chat(dict(tool="search_workspace", arguments=dict(source="identity")),
                               dict(note="联系方式放在意向旁", changes=[], header=dict(lines=lines),
                                    template="columns", layout=dict(lineHeight=135)))
        prompt = self.execution.send.call_args.args[0]
        self.assertIn("identity", prompt)
        self.assertNotIn("applications", prompt)
        self.assertEqual(result["headerAfter"], {**header, "lines": lines})
        self.assertEqual(result["templateAfter"], "new")
        self.assertEqual(result["layoutAfter"]["lineHeight"], 135)
        self.assertEqual(result["patches"], [])
        self.assertEqual(header["lines"], ["开发"])

    def test_pdf_partial_cannot_change_header(self):
        self.execution.request.operation = "pdf_adjust"
        self.docs["user_input"][0]["partial"] = True
        self.docs["draft"][0].update(layout=dict(gap=9, font=11))
        with self.assertRaisesRegex(ValueError, "body-only"):
            self.run_chat(dict(note="越界", changes=[], header=dict(name="测试")))

    def test_pdf_layout_needs_no_body(self):
        self.execution.request.operation = "pdf_adjust"
        self.docs["draft"][0]["layout"] = dict(gap=9, font=11)
        result = self.run_chat(dict(note="缩小段距", changes=[], layout=dict(gap=5)))
        self.assertEqual(result["layoutAfter"], dict(gap=5, font=11))
        self.execution.client.post.assert_not_called()

    def test_pdf_redraft_uses_current_body_even_for_an_existing_failed_turn(self):
        self.execution.request.operation = "pdf_adjust"
        self.docs["draft"][0].update(layout=dict(gap=9, font=11), selectedFacts=0)
        self.docs["user_input"][0] = dict(intent="regenerate", instruction="根据所选资料重新起草当前稿")
        result = self.run_chat(dict(tool="read_draft", arguments=dict(limit=10)),
                               dict(note="完成", changes=[dict(id=self.section["id"], title="项目", text="改写正文")]))
        prompt = self.execution.send.call_args_list[0].args[0]
        self.assertIn("正文的依据仍仅限当前稿", prompt)
        self.assertNotIn("selected_facts", prompt)
        self.assertEqual(result["patches"][0]["before"], self.section)
        self.assertEqual(result["patches"][0]["after"]["text"], "改写正文")
        self.assertEqual(result["layoutBefore"], result["layoutAfter"])

    def test_global_history_and_revision_bound_draft(self):
        self.execution.request.operation = "global_chat"
        self.docs.pop("draft")
        result = self.run_chat(dict(tool="search_history", arguments=dict(query="之前")), dict(note="未找到"))
        self.assertEqual(result, {"note": "未找到"})
        self.assertIn("read_draft", self.execution.send.call_args.args[0])
        # A global turn has no current draft baseline, so reading body text requires revisionId.
        before = self.execution.client.post.call_count
        result = self.run_chat(dict(tool="read_draft"), dict(note="请提供修订"))
        self.assertEqual(result, {"note": "请提供修订"})
        self.assertEqual(self.execution.client.post.call_count, before)
        revision = str(uuid4())
        result = self.run_chat(dict(tool="read_draft", arguments=dict(revisionId=revision)),
                               dict(note="已读取"))
        self.assertEqual(result, {"note": "已读取"})
        self.assertEqual(self.execution.client.post.call_args.kwargs["json"]["arguments"]["revisionId"], revision)
        with self.assertRaisesRegex(ValueError, "unavailable"):
            self.run_chat(dict(tool="selected_facts"))

    def test_search_workspace_accepts_new_business_sources(self):
        self.execution.request.operation = "global_chat"
        self.docs.pop("draft")
        for source in ("analyses", "resume_items", "interview_materials"):
            result = self.run_chat(dict(tool="search_workspace", arguments=dict(source=source)),
                                   dict(note="完成"))
            self.assertEqual(result, {"note": "完成"})

    def test_write_only_with_global_server_catalog(self):
        action = dict(name="update_job", id=str(uuid4()), values={"expectedVersion": 2, "notes": "回访"})
        final = dict(note="更新备注", writes=[action])
        with self.assertRaisesRegex(ValueError, "invalid write"):
            self.run_chat(final)
        self.execution.request.operation = "global_chat"
        with self.assertRaisesRegex(ValueError, "undeclared"):
            self.run_chat(final)

        def catalog(url, json):
            response = Mock()
            tools = {"update_job": {"target": "id", "fields": "expectedVersion notes"}}
            response.raise_for_status.return_value.json.return_value = dict(
                callId=json["callId"], remaining=7, data=dict(tools=tools))
            return response

        self.execution.client.post.side_effect = catalog
        lookup = dict(tool="write_tools", arguments=dict(module="jobs"))
        self.assertEqual(self.run_chat(lookup, final), final)
        for field in ("confirmed", "sql", "expectedConfigRevision"):
            with self.assertRaisesRegex(ValueError, "undeclared"):
                self.run_chat(lookup, dict(note="越权", writes=[dict(action, values={field: True})]))

    def test_no_model_supplied_session_or_sql(self):
        result = self.run_chat(dict(tool="search_history", arguments=dict(sessionId=str(uuid4()), sql="select 1")),
                               dict(note="未查", changes=[]))
        self.execution.client.post.assert_not_called()
        self.assertEqual(result["patches"], [])

    def test_read_draft_global_revision_and_pdf_operations(self):
        self.execution.request.operation = "pdf_adjust"
        self.docs["draft"][0]["layout"] = dict(gap=9, font=11)
        result = self.run_chat(dict(tool="read_draft", arguments=dict(sectionIds=[self.section["id"]])),
                               dict(note="完成", changes=[]))
        self.assertEqual(result["patches"], [])
        self.assertEqual(result["layoutAfter"], dict(gap=9, font=11))
        self.execution.client.post.assert_called_once()

    def test_local_call_bound_even_if_service_keeps_returning_seven(self):
        self.run_chat(*([dict(tool="search_history")] * 8), dict(note="完成", changes=[]))
        self.assertEqual(self.execution.client.post.call_count, 8)
        self.assertEqual(json.loads(self.execution.send.call_args.args[1])["remaining"], 0)
