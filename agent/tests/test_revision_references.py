import json
import unittest
from types import SimpleNamespace
from unittest.mock import Mock
from uuid import uuid4

from resume_agent.revision import revise


class RevisionReferenceTest(unittest.TestCase):
    def test_invalid_array_path_is_corrected_before_returning_patches(self):
        revision_id, section_id = str(uuid4()), str(uuid4())
        drafts = [{"sections": [{"id": section_id, "title": "Project", "text": "Before"}]}]
        facts = [{"revisionId": revision_id, "data": {"facts": ["Verified"], "label": "Project"}}]

        def reply(path):
            return json.dumps({"note": "Updated", "changes": [{
                "id": section_id, "title": "Project", "text": "Verified",
                "refs": [{"factRevisionId": revision_id, "fieldPaths": [path]}],
            }]})

        send = Mock(side_effect=[reply("/facts"), reply("/facts/0")])
        execution = SimpleNamespace(request=SimpleNamespace(operation="resume_revise"), send=send)
        result = revise(execution, "", {"draft": drafts, "fact": facts}, "")

        self.assertEqual(send.call_count, 2)
        model_input = json.loads(send.call_args_list[0].args[1])
        self.assertEqual(model_input["fact"][0]["fieldPaths"], ["/facts/0", "/label"])
        self.assertEqual(result["factRefs"][0]["fieldPaths"], ["/facts/0"])
