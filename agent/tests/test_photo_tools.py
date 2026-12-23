import base64
import json
import unittest
from types import SimpleNamespace
from unittest.mock import Mock
from uuid import uuid4

from resume_agent.revision import revise


class Photos(unittest.TestCase):
    def setUp(self):
        self.id = str(uuid4())
        self.image = b"photo-fixture"
        req = SimpleNamespace(operation="global_chat", route={"imageVision": True}, taskId=uuid4(), unitId=uuid4(),
                              confirmationId=uuid4(), input={"params": {"turnId": str(uuid4())}})
        self.ex = SimpleNamespace(request=req, url="http://local", limit=32768, client=Mock(), send=Mock())
        self.docs = dict(user_input=[{"instruction": "我保存了哪些个人照片？"}])
        self.calls = []

        def post(url, json):
            self.calls.append(json["name"])
            data = dict(matches=[dict(id=self.id, label="证件照")], total=1, more=False)
            if json["name"] == "read_photo":
                data = dict(photoId=self.id, image=base64.b64encode(self.image).decode())
            response = Mock()
            response.raise_for_status.return_value.json.return_value = dict(
                data=data, callId=json["callId"], remaining=8-len(self.calls))
            return response
        self.ex.client.post.side_effect = post

    def run_turn(self, *actions):
        self.ex.send.side_effect = [json.dumps(act) for act in actions]
        return revise(self.ex, "", self.docs, "")

    def test_explicit_page_size(self):
        self.run_turn(dict(tool="list_photos", arguments=dict(limit=5)), dict(note="完成"))
        self.assertEqual(self.ex.client.post.call_args.kwargs["json"]["arguments"]["limit"], 5)

    def test_list_only_and_visual_read(self):
        self.run_turn(dict(tool="list_photos"), dict(note="证件照"))
        self.assertEqual(self.calls, ["list_photos"])
        self.assertNotIn("image", self.ex.send.call_args.kwargs)
        self.run_turn(dict(tool="list_photos"), dict(tool="read_photo", arguments=dict(photoId=self.id)),
                      dict(note="检查完成"))
        self.assertEqual(self.ex.send.call_args.kwargs["image"], [self.image])
        self.assertNotIn(base64.b64encode(self.image).decode(), self.ex.send.call_args.args[1])

    def test_no_vision_or_unlisted_id(self):
        self.run_turn(dict(tool="read_photo", arguments=dict(photoId=str(uuid4()))), dict(note="未选择"))
        self.assertFalse(self.calls)
        self.ex.request.route = {}
        self.run_turn(dict(tool="list_photos"), dict(note="证件照"))
        self.assertNotIn("read_photo", self.ex.send.call_args.args[0])

    def test_add_replace_remove_and_restore(self):
        self.ex.request.operation = "pdf_adjust"
        header = dict(name="姓名", lines=[], showPhoto=False, photoId=None)
        self.docs["draft"] = [dict(sections=[], selectedFacts=0, header=header, hasPhoto=False,
                                   layout=dict(font=11, gap=10, margin=17))]
        for photo in (self.id, str(uuid4())):
            self.id = photo
            result = self.run_turn(dict(tool="list_photos"),
                                   dict(tool="set_pdf_photo", arguments=dict(photoId=photo)), dict(note="换照", changes=[]))
            self.assertEqual(result["headerAfter"], {**header, "photoId": photo, "showPhoto": True})
            header.update(result["headerAfter"])
        result = self.run_turn(dict(tool="set_pdf_photo", arguments=dict(photoId=None)), dict(note="移除", changes=[]))
        self.assertFalse(result["headerAfter"]["showPhoto"])
        self.docs["draft"][0]["hasPhoto"] = True
        result = self.run_turn(dict(tool="set_pdf_photo", arguments=dict(photoId="original")), dict(note="还原", changes=[]))
        self.assertIsNone(result["headerAfter"]["photoId"])
        self.assertTrue(result["headerAfter"]["showPhoto"])
        self.assertEqual(self.calls, ["list_photos", "list_photos"])
