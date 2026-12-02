"""Run: cd scripts/blink && ~/blink-venv/bin/python -m unittest   (no network, no Blink account)"""
import asyncio
import io
import json
import logging
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

import blink_signin as b

SECRET = "hunter2-TEST"
MAIL = "someone@example.test"
HOME = {"networks": [{"id": 1, "name": "Home", "armed": True}],
        "sync_modules": [{"name": "Hub", "status": "online", "network_id": 1, "serial": "SERIAL9"}],
        "cameras": [{"name": "Outside 1", "status": "done", "battery": "ok", "enabled": True, "network_id": 1,
                     "type": "catalina", "thumbnail": "/media/x"}],
        "owls": [{"name": "Indoor", "status": "online", "enabled": False, "network_id": 7, "type": "owl"}]}
TOK = {"access_token": "AT", "refresh_token": "RT", "expires_in": 3600}
AM = mock.AsyncMock


class Resp:
    def __init__(self, status=200, body=None):
        self.status, self._b = status, body

    async def json(self):
        return self._b


class T(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.file = Path(self.dir.name) / "blink-auth.json"
        self.p = mock.patch.object(b, "AUTH_FILE", self.file)
        self.p.start()

    def tearDown(self):
        self.p.stop()
        self.dir.cleanup()

    def run_signin(self, signin="SUCCESS", code_ok=True, answers=(MAIL, "123456")):
        it = iter(answers)
        self.sent = []
        self.signins = AM(return_value=signin)

        async def verify(auth, csrf, code):
            self.sent.append(code)
            return code_ok

        async def hs(link, **k):
            self.assertEqual(link.account_id, 42)
            self.assertIn("rest-u001", link.urls.base_url)
            return Resp(200, HOME)

        with mock.patch.multiple(
                b.api, oauth_authorize_request=AM(return_value=True), oauth_get_signin_page=AM(return_value="csrf"),
                oauth_signin=self.signins, oauth_verify_2fa=verify, oauth_get_authorization_code=AM(return_value="code"),
                oauth_exchange_code_for_token=AM(return_value=dict(TOK)),
                request_tier=AM(return_value={"tier": "u001", "account_id": 42}), request_homescreen=hs), \
                redirect_stdout(io.StringIO()):
            return asyncio.run(b.do_signin(mock.Mock(), ask=lambda p: next(it), secret=lambda p: SECRET))

    def test_signin_saves_only_the_token(self):
        lines = self.run_signin()
        raw = self.file.read_text()
        self.assertNotIn(SECRET, raw)
        self.assertNotIn(MAIL, raw)
        self.assertEqual(set(json.loads(raw)), set(b.KEEP))
        self.assertEqual(json.loads(raw)["refresh_token"], "RT")
        self.assertEqual(len(lines), 3)

    def test_code_asked_when_needed_and_not_saved(self):
        self.run_signin(signin="2FA_REQUIRED")
        self.assertEqual(self.sent, ["123456"])
        self.assertNotIn("123456", self.file.read_text())

    def test_wrong_code_stops_after_two_and_saves_nothing(self):
        with self.assertRaises(b.Stop):
            self.run_signin(signin="2FA_REQUIRED", code_ok=False, answers=(MAIL, "1", "2", "3"))
        self.assertEqual(self.sent, ["1", "2"])
        self.assertFalse(self.file.exists())

    def test_refused_signin_is_one_try_and_saves_nothing(self):
        with self.assertRaises(b.Stop) as c:
            self.run_signin(signin=None)
        self.assertEqual(self.signins.await_count, 1)
        self.assertFalse(self.file.exists())
        self.assertNotIn(SECRET, str(c.exception))

    def test_lines_have_no_ids_or_links(self):
        text = "\n".join(b.rows(HOME))
        for bad in ("SERIAL9", "/media/x"):
            self.assertNotIn(bad, text)
        self.assertIn("Outside 1 (catalina): done, battery ok, motion on, armed", text)
        self.assertIn("motion off, armed: unknown", text)

    def test_status_needs_a_saved_token(self):
        with self.assertRaises(b.Stop):
            asyncio.run(b.do_status(mock.Mock()))

    def test_status_uses_the_token_only_and_keeps_the_new_one(self):
        self.run_signin()
        with mock.patch.multiple(b.api, oauth_refresh_token=AM(return_value={**TOK, "refresh_token": "RT2"}),
                                 oauth_signin=AM(side_effect=AssertionError), request_homescreen=AM(return_value=Resp(200, HOME))):
            self.assertEqual(len(asyncio.run(b.do_status(mock.Mock()))), 3)
        self.assertEqual(json.loads(self.file.read_text())["refresh_token"], "RT2")

    def test_dead_token_says_sign_in_again_and_never_posts_a_password(self):
        self.run_signin()
        with mock.patch.multiple(b.api, oauth_refresh_token=AM(return_value=None), oauth_signin=AM(side_effect=AssertionError)):
            with self.assertRaises(b.Stop):
                asyncio.run(b.do_status(mock.Mock()))

    def test_log_reason_drops_the_reply_body(self):
        why = b.quiet()
        logging.getLogger("blinkpy.api").error("OAuth signin failed: status=%s body=%s", 401, "private body")
        self.assertEqual(why.reason, "Blink answered 401")

    def test_signin_refuses_without_a_terminal(self):
        with mock.patch.object(b.sys, "stdin", io.StringIO("")), redirect_stdout(io.StringIO()) as o:
            self.assertEqual(asyncio.run(b.main(["x", "signin"])), 2)
        self.assertIn("own terminal", o.getvalue())


if __name__ == "__main__":
    unittest.main()
