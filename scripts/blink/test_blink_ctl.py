"""Run: cd scripts/blink && ~/blink-venv/bin/python -m unittest   (no network, no Blink account)"""
import fcntl
import io
import json
import os
import tempfile
import time
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

import blink_ctl as c
import blink_signin as b

AM = mock.AsyncMock
JPG = b"\xff\xd8\xff" + b"0" * 50
TOOK = {"id": 7, "network_id": 1}


def home(armed=True, thumb="/api/v3/t?ts=1&ext="):
    return {"networks": [{"id": 1, "name": "Home", "armed": armed}],
            "sync_modules": [{"name": "Hub", "status": "online"}],
            "cameras": [{"id": 5, "name": "Outdoor Yard", "network_id": 1, "status": "done", "battery": "ok",
                         "enabled": True, "thumbnail": thumb},
                        {"id": 6, "name": "Outdoor Drive", "network_id": 1, "status": "offline", "enabled": False,
                         "thumbnail": "/x"}],
            "owls": [{"id": 9, "name": "Mini Room", "network_id": 1, "status": "online", "enabled": False}]}


class Resp:
    def __init__(self, status=200, body=None, data=b""):
        self.status, self._b, self._d = status, body, data

    async def json(self):
        return self._b

    async def read(self):
        return self._d


class FakeSession:
    async def __aenter__(self):
        return mock.Mock()

    async def __aexit__(self, *a):
        return False


def homes(*hs):
    return AM(side_effect=[Resp(200, h) for h in hs])


class T(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.file = Path(self.dir.name) / "blink-auth.json"
        self.write(3000)
        self.ps = [mock.patch.object(b, "AUTH_FILE", self.file), mock.patch.object(c, "LOCK", Path(self.dir.name) / "lock"),
                   mock.patch.object(c, "CMD_POLL", 0), mock.patch.object(c, "ClientSession", lambda **k: FakeSession())]
        for p in self.ps:
            p.start()

    def tearDown(self):
        for p in self.ps:
            p.stop()
        self.dir.cleanup()

    def write(self, left):
        self.file.write_text(json.dumps({"token": "AT", "refresh_token": "RT", "hardware_id": "X", "region_id": "u001",
                                         "host": "h", "account_id": 42, "expires_in": 3600,
                                         "expiration_date": time.time() + left}))

    def go(self, argv, **patches):
        base = {"oauth_refresh_token": AM(side_effect=AssertionError("no refresh expected")),
                "oauth_signin": AM(side_effect=AssertionError("never sign in")),
                "http_post": AM(side_effect=AssertionError("no change expected")), "http_get": AM(),
                "request_command_status": AM(return_value={"complete": True, "status_code": 908})}
        base.update(patches)
        out = io.StringIO()
        with mock.patch.multiple(c.api, **base), redirect_stdout(out):
            c.main(argv)
        return json.loads(out.getvalue())

    def test_status_lists_everything_and_changes_nothing(self):
        r = self.go(["status"], request_homescreen=homes(home()))
        self.assertTrue(r["ok"])
        self.assertEqual([x["where"] for x in r["cameras"]], ["outdoor", "outdoor", "indoor"])
        self.assertEqual([x["online"] for x in r["cameras"]], [True, False, True])
        self.assertNotIn("thumbnail", json.dumps(r))

    def test_disarm_posts_once_and_confirms(self):
        post = AM(return_value=TOOK)
        r = self.go(["disarm"], request_homescreen=homes(home(True), home(False)), http_post=post)
        self.assertEqual((r["armed"], r["confirmed"]), (False, True))
        self.assertEqual(post.await_count, 1)
        self.assertTrue(post.await_args.args[1].endswith("/accounts/42/networks/1/state/disarm"))

    def test_not_confirmed_when_it_did_not_take(self):
        r = self.go(["arm"], request_homescreen=homes(home(False), home(False)), http_post=AM(return_value=TOOK))
        self.assertFalse(r["confirmed"])

    def test_already_armed_sends_nothing(self):
        self.assertTrue(self.go(["arm"], request_homescreen=homes(home(True)))["already"])

    def test_two_systems_changes_nothing(self):
        h = home()
        h["networks"].append({"id": 2, "name": "B", "armed": True})
        self.assertFalse(self.go(["disarm"], request_homescreen=homes(h))["ok"])

    def test_snapshot_saves_a_new_outdoor_picture(self):
        dest, post = Path(self.dir.name) / "s" / "yard-1.jpg", AM(return_value=TOOK)
        r = self.go(["snapshot", "yard", str(dest)], http_post=post, http_get=AM(return_value=Resp(200, data=JPG)),
                    request_homescreen=homes(home(), home(thumb="/api/v3/t?ts=2&ext=")))
        self.assertTrue(r["ok"], r)
        self.assertEqual(dest.read_bytes(), JPG)
        self.assertTrue(post.await_args.args[1].endswith("/network/1/camera/5/thumbnail"))

    def test_indoor_picture_is_refused_before_anything_is_asked(self):
        r = self.go(["snapshot", "mini room", "/nope/x.jpg"], request_homescreen=homes(home()))
        self.assertIn("outdoor cameras only", r["error"])

    def test_old_picture_or_wrong_link_saves_nothing(self):
        dest = Path(self.dir.name) / "x.jpg"
        for h2 in (home(), home(thumb="https://evil.test/x"), home(thumb="//evil.test/x")):
            r = self.go(["snapshot", "yard", str(dest)], request_homescreen=homes(home(), h2), http_post=AM(return_value=TOOK))
            self.assertFalse(r["ok"])
        self.assertFalse(dest.exists())

    def test_not_a_picture_saves_nothing(self):
        dest = Path(self.dir.name) / "x.jpg"
        r = self.go(["snapshot", "yard", str(dest)], http_post=AM(return_value=TOOK),
                    http_get=AM(return_value=Resp(200, data=b"<html>")), request_homescreen=homes(home(), home(thumb="/n?ts=2&ext=")))
        self.assertFalse(r["ok"])
        self.assertFalse(dest.exists())

    def test_ambiguous_name_asks(self):
        r = self.go(["snapshot", "outdoor", "/nope/x.jpg"], request_homescreen=homes(home()))
        self.assertIn("Which outdoor camera", r["error"])

    def test_401_refreshes_once_then_asks_for_signin(self):
        ref = AM(return_value=None)
        r = self.go(["status"], request_homescreen=AM(return_value=Resp(401)), oauth_refresh_token=ref)
        self.assertTrue(r["signin"])
        self.assertEqual(ref.await_count, 1)

    def test_old_token_refreshes_and_saves_the_new_one(self):
        self.write(10)
        r = self.go(["status"], request_homescreen=homes(home()),
                    oauth_refresh_token=AM(return_value={"access_token": "A2", "refresh_token": "R2", "expires_in": 3600}))
        self.assertTrue(r["ok"])
        self.assertEqual(json.loads(self.file.read_text())["refresh_token"], "R2")

    def test_no_token_says_sign_in(self):
        os.unlink(self.file)
        self.assertTrue(self.go(["status"])["signin"])

    def test_one_run_at_a_time(self):
        with open(c.LOCK, "w") as f:
            fcntl.flock(f, fcntl.LOCK_EX)
            self.assertIn("busy", self.go(["status"])["error"])

    def test_unknown_command(self):
        self.assertFalse(self.go(["erase"])["ok"])


if __name__ == "__main__":
    unittest.main()
