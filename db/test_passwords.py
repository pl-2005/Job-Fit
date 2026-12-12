import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

import passwords


class PasswordTests(unittest.TestCase):
    def test_random_and_cancel(self):
        with patch("builtins.input", return_value="2"):
            values = passwords.prompt([passwords.DOCKER, *passwords.ROLES])
        self.assertEqual(len(set(values.values())), 3)
        with patch("builtins.input", return_value="q"), self.assertRaises(SystemExit):
            passwords.prompt(passwords.ROLES)

    def test_confirm_custom(self):
        with patch("builtins.input", return_value="1"), patch.object(
            passwords, "getpass", side_effect=["first", "wrong", "a$#=1", "a$#=1"]
        ):
            self.assertEqual(passwords.prompt(["BUSINESS_PASSWORD"]), {"BUSINESS_PASSWORD": "a$#=1"})

    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.env = Path(directory.name) / ".env"
        self.original = "POSTGRES_PASSWORD=keep\nBUSINESS_PASSWORD=one\nAGENT_PASSWORD='two'\n# keep\n"
        self.env.write_text(self.original)
        self.new = {"BUSINESS_PASSWORD": "three", "AGENT_PASSWORD": "four"}

    def test_rotate_preserves_other_settings(self):
        with patch.object(passwords, "prompt", return_value=self.new), patch.object(
            passwords, "connect"
        ) as connect:
            passwords.rotate(self.env)
        self.assertEqual(connect.call_count, 4)
        self.assertEqual(self.env.read_text(), self.original.replace("one", "'three'").replace("two", "four"))
        self.assertFalse(self.env.with_name(".env.pending").exists())

    def test_failed_second_verification_restores_both_logins(self):
        business, agent = MagicMock(), MagicMock()
        with patch.object(passwords, "prompt", return_value=self.new), patch.object(
            passwords, "connect", side_effect=[business, agent, MagicMock(), passwords.psycopg.Error()]
        ), self.assertRaises(passwords.psycopg.Error):
            passwords.rotate(self.env)
        business.__enter__().pgconn.change_password.assert_called_with(b"jobfit_business", b"one")
        agent.__enter__().pgconn.change_password.assert_called_with(b"jobfit_agent", b"two")
        self.assertEqual(self.env.read_text(), self.original)
        self.assertFalse(self.env.with_name(".env.pending").exists())
