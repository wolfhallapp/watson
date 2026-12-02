"""Run: cd scripts/blink && ~/blink-venv/bin/python -m unittest   (no network, no Blink account)"""
import asyncio
import io
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import blink_ctl as c
import blink_live as v
import blink_signin as b

AM = mock.AsyncMock
HOME = {"cameras": [{"id": 5, "name": "Outdoor Driveway", "network_id": 1, "serial": "S1"}],
        "owls": [{"id": 9, "name": "Mini Room", "network_id": 1, "serial": "S9"}]}


def packet(kind, data):
    return bytes([kind]) + (0).to_bytes(4, "big") + len(data).to_bytes(4, "big") + data


class Writer:
    def __init__(self):
        self.sent = []

    def write(self, d):
        self.sent.append(d)

    async def drain(self):
        pass

    def close(self):
        pass


def copy(raw, **kw):
    async def go():
        r, w, out = asyncio.StreamReader(), Writer(), io.BytesIO()
        r.feed_data(raw)
        r.feed_eof()
        n = await v.copy(r, w, out, asyncio.Event(), **kw)
        return n, out.getvalue(), w
    return asyncio.run(go())


class Live(unittest.TestCase):
    def test_only_video_packets_come_out(self):
        n, out, w = copy(packet(0x0A, b"hi") + packet(0, b"\x47one") + packet(0x12, b"\x47no") + packet(0, b"junk") + packet(0, b"\x47two"))
        self.assertEqual((n, out), (8, b"\x47one\x47two"))
        self.assertEqual(w.sent[0][:1], b"\x0a")

    def test_stops_after_its_seconds(self):
        t = iter(range(0, 1000, 8))
        n, out, _ = copy(packet(0, b"\x47aa") * 50, seconds=20, now=lambda: next(t))
        self.assertLess(n, 10 * 3)
        self.assertGreater(n, 0)

    def test_gives_up_without_video_and_on_a_huge_packet(self):
        t = iter(range(0, 1000, 8))
        self.assertEqual(copy(packet(1, b"x") * 50, now=lambda: next(t))[0], 0)
        self.assertEqual(copy(b"\0" * 5 + (9_000_000).to_bytes(4, "big") + b"\x47")[0], 0)

    def test_only_blinks_own_video_address_kind(self):
        self.assertEqual(v.target_of({"server": "immis://a.example:443/x__y?client_id=1"}), ("a.example", 443))
        for bad in (None, {}, {"server": "rtsps://a:1/x"}, {"server": "immis://"}):
            with self.assertRaises(b.Stop):
                v.target_of(bad)

    def test_indoor_cameras_are_refused_before_live_view_starts(self):
        post = AM()
        with mock.patch.object(c, "home_of", AM(return_value=HOME)), mock.patch.object(v.api, "http_post", post):
            with self.assertRaises(b.Stop):
                asyncio.run(v.start(mock.Mock(), "Mini"))
        post.assert_not_called()

    def test_one_at_a_time(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "l"
            first = v.take(p)
            self.assertTrue(first)
            self.assertIsNone(v.take(p))
            first.close()
            again = v.take(p)
            self.assertTrue(again)
            again.close()

    def test_exit_codes_and_no_traceback(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.object(v, "LIVE_LOCK", Path(d) / "l"):
            for err, code in ((b.Stop("signin"), 4), (b.Stop("x"), 1), (RuntimeError("x"), 1)):
                with mock.patch.object(v, "run", AM(side_effect=err)), mock.patch.object(v.sys, "stdout", mock.Mock()):
                    self.assertEqual(v.main(["Driveway"]), code)
        self.assertEqual(v.main([]), 2)


if __name__ == "__main__":
    unittest.main()
