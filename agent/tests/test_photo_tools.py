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
        self.docs = dict(user_input=[{"instruction": "列出照片文件名"}])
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
        self.docs["user_input"][0]["instruction"] = "我保存了哪些个人照片？"
        self.run_turn(dict(tool="list_photos"),
                      dict(note="检查完成"))
        self.assertEqual(self.ex.send.call_args.kwargs["image"], [self.image])
        self.assertNotIn(base64.b64encode(self.image).decode(), self.ex.send.call_args.args[1])

    def test_metadata_only_and_proactive_fallback(self):
        for text in ("我有几张照片？", "只列文件名", "照片的尺寸是多少？"):
            self.docs["user_input"][0]["instruction"] = text
            self.run_turn(dict(tool="list_photos"), dict(note="完成"))
            self.assertNotIn("read_photo", self.ex.send.call_args.args[0])
        self.docs["user_input"][0]["instruction"] = "推荐一张最适合简历的照片"
        self.run_turn(dict(note="不知道"), dict(note="已核对"))
        self.assertEqual(self.calls[-2:], ["list_photos", "read_photo"])

    def test_gallery_reads_all_pages_in_bounded_batches(self):
        ids = [str(uuid4()) for _ in range(11)]
        self.docs["user_input"][0]["instruction"] = "我保存了哪些个人照片？"

        def post(url, json):
            args = json["arguments"]
            if json["name"] == "read_photo":
                self.calls.append(args["photoId"])
                data = dict(photoId=args["photoId"], image=base64.b64encode(self.image).decode())
            else:
                offset = args.get("offset", 0)
                data = dict(matches=[dict(id=id) for id in ids[offset:offset+10]], total=11, more=offset == 0)
            response = Mock()
            response.raise_for_status.return_value.json.return_value = dict(data=data, callId=json["callId"], remaining=6)
            return response

        self.ex.client.post.side_effect = post
        self.run_turn(dict(tool="list_photos"), dict(descriptions=["白底"]*4), dict(descriptions=["蓝底"]*4),
                      dict(note="共11张"))
        self.assertEqual(self.calls, ids)
        self.assertEqual([len(c.kwargs.get("image", [])) for c in self.ex.send.call_args_list], [0, 4, 4, 3])
        seen = [e for e in json.loads(self.ex.send.call_args.args[1])["toolsUsed"] if e["tool"] == "read_photo"]
        self.assertEqual([e.get("description") for e in seen[:8]], ["白底"]*4+["蓝底"]*4)
        self.assertEqual([e["imageIndex"] for e in seen[8:]], [1, 2, 3])

    def test_no_vision_or_unlisted_id(self):
        self.docs["user_input"][0]["instruction"] = "看看指定照片"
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
