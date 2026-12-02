#!/usr/bin/env python3
"""20 seconds of live video from one OUTDOOR camera (Horace 12/2/2026), written to stdout as MPEG-TS.

  blink_live.py <camera name>

Called by server/blink-live.js only. Nothing is saved. It uses the saved sign-in token, never a password.
Blink's video server has a self-signed certificate, so its certificate is not checked here. Horace accepted that for
outdoor live view only (12/2, 1A). Every other Blink request still checks certificates.
"""
import asyncio
import fcntl
import json
import os
import signal
import ssl
import sys
import time
import urllib.parse
from pathlib import Path

from aiohttp import ClientSession, ClientTimeout
from blinkpy import api
from blinkpy.livestream import BlinkLiveStream

import blink_ctl as c
import blink_signin as b
from blink_signin import Link, Stop

SECONDS = 20
FIRST_VIDEO = 15      # give up when no video has come by then
KEEPALIVE = 10
MAX_PACKET = 2_000_000
LIVE_LOCK = Path(os.environ.get("BLINK_LIVE_LOCK_FILE", str(Path.home() / ".blink-live.lock")))


def take(path, tries=1):
    """The lock file, held, or None. blink_ctl.py's own lock is only held around Blink requests, so a disarm can run."""
    f = open(path, "w")
    for i in range(tries):
        try:
            fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
            return f
        except OSError:
            if i + 1 < tries:
                time.sleep(1)
    f.close()
    return None


def target_of(reply):
    """(host, port) of the video server, or Stop. blinkpy knows immis:// only."""
    t = urllib.parse.urlparse(str((reply or {}).get("server") or ""))
    if t.scheme != "immis" or not t.hostname or not t.port:
        raise Stop("Blink did not start live view.")
    return t.hostname, t.port


async def start(auth, name):
    cam = c.outdoor(await c.home_of(auth), name)
    if not cam.get("serial"):
        raise Stop("No live view for that camera.")
    link = Link(auth)
    url = f"{link.urls.base_url}/api/v6/accounts/{link.account_id}/networks/{cam['network_id']}/cameras/{cam['id']}/liveview"
    reply = await api.http_post(link, url, data=json.dumps({"intent": "liveview", "motion_event_start_time": None}))
    return cam, reply


async def copy(reader, writer, out, stop, seconds=SECONDS, first_video=FIRST_VIDEO, now=time.monotonic):
    """Copies video packets to out for `seconds` from the first one. Returns the bytes written."""
    total, first, keep, seq, began = 0, None, None, 0, now()
    while not stop.is_set():
        t = now()
        if (first is None and t - began > first_video) or (first is not None and t - first >= seconds):
            break
        if keep is None or t - keep > KEEPALIVE:
            seq, keep = seq + 1, t
            writer.write(b"\x0a" + seq.to_bytes(4, "big") + b"\0\0\0\0")
            await writer.drain()
        try:
            head = await asyncio.wait_for(reader.readexactly(9), 5)
            size = int.from_bytes(head[5:9], "big")
            if size > MAX_PACKET:
                break
            data = await asyncio.wait_for(reader.readexactly(size), 5) if size else b""
        except (asyncio.TimeoutError, asyncio.IncompleteReadError):
            break
        if head[0] == 0 and data[:1] == b"\x47":
            first = first or now()
            out.write(data)
            out.flush()
            total += len(data)
    return total


async def run(name, out):
    stop = asyncio.Event()
    async with ClientSession(timeout=ClientTimeout(total=30)) as session:
        lock = take(c.LOCK)
        if not lock:
            raise Stop("Blink is already busy with another request.")
        try:
            auth = b.Auth(b.load(), no_prompt=True, session=session)
            cam, reply = await start(auth, name)
        finally:
            lock.close()
        loop, me, writer = asyncio.get_running_loop(), asyncio.current_task(), None
        for s in (signal.SIGTERM, signal.SIGINT):
            loop.add_signal_handler(s, lambda: (stop.set(), me.cancel()))
        try:
            host, port = target_of(reply)
            ctx = ssl.create_default_context()
            ctx.check_hostname = False
            ctx.verify_mode = ssl.CERT_NONE
            reader, writer = await asyncio.wait_for(asyncio.open_connection(host, port, ssl=ctx), 20)
            writer.write(BlinkLiveStream(type("Cam", (), {"serial": cam["serial"]})(), reply).get_auth_header())
            await writer.drain()
            return await copy(reader, writer, out, stop)
        except (asyncio.CancelledError, BrokenPipeError):
            return 0
        finally:
            for s in (signal.SIGTERM, signal.SIGINT):
                loop.remove_signal_handler(s)
            if writer:
                writer.close()
            await finish(session, cam, reply)


async def finish(session, cam, reply):
    """Tells Blink the live view is over. The token may have been renewed by another request meanwhile."""
    lock = take(c.LOCK, tries=5)
    try:
        if lock and (reply or {}).get("command_id"):
            auth = b.Auth(b.load(), no_prompt=True, session=session)
            await c.fresh(auth)
            await api.request_command_done(Link(auth), cam["network_id"], reply["command_id"])
    except Exception:
        pass  # Blink ends it once the connection is gone
    finally:
        if lock:
            lock.close()


def main(argv):
    b.quiet()
    if len(argv) != 1:
        return 2
    lock = take(LIVE_LOCK)
    if not lock:
        return 3
    try:
        return 0 if asyncio.run(run(argv[0], sys.stdout.buffer)) else 1
    except Stop as e:
        return 4 if str(e) == "signin" or str(e).startswith(("Not signed in", "The saved token")) else 1
    except Exception:  # never a traceback
        return 1
    finally:
        lock.close()


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
