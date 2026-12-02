#!/usr/bin/env python3
"""Blink control for the Oracle (stage 2, Horace 12/1/2026). Prints one JSON line. Called by server/blink.js only.

  blink_ctl.py status                    cameras, hub, battery, armed (all cameras)
  blink_ctl.py arm | disarm              the whole Blink system (it covers every camera at once)
  blink_ctl.py snapshot <name> <file>    a new picture, OUTDOOR cameras only (Horace, 3B), saved to <file>

Uses the saved sign-in token only; it never has a password and never signs in. One run at a time.
"""
import asyncio
import fcntl
import json
import os
import sys
import time
from pathlib import Path

from aiohttp import ClientSession, ClientTimeout
from blinkpy import api

import blink_signin as b
from blink_signin import Link, Stop

MARGIN = 300       # refresh the token when it has less than this many seconds left
CMD_POLL = 3       # seconds between "is it done yet" checks
CMD_TRIES = 15     # about 45 seconds
MAX_IMAGE = 8_000_000
LOCK = Path(os.environ.get("BLINK_LOCK_FILE", str(Path.home() / ".blink.lock")))


async def fresh(auth, force=False):
    if not force and auth.token and auth.expiration_date and auth.expiration_date - time.time() > MARGIN:
        return
    data = await api.oauth_refresh_token(auth, auth.refresh_token, auth.hardware_id)
    if not data:
        raise Stop("signin")
    if not data.get("refresh_token"):
        data["refresh_token"] = auth.refresh_token
    await auth._process_token_data(data)
    b.save(auth)


async def home_of(auth):
    """The camera list. One token refresh if Blink says the token is no good; never a sign-in."""
    for again in (False, True):
        await fresh(auth, force=again)
        resp = await api.request_homescreen(Link(auth))
        if resp is not None and resp.status == 200:
            return await resp.json()
        if resp is None or resp.status != 401:
            break
    raise Stop(f"Blink did not give the camera list ({getattr(resp, 'status', 'no answer')}).")


def system(home):
    nets = home.get("networks") or []
    if len(nets) != 1:
        raise Stop(f"Expected one Blink system and found {len(nets)}, so nothing was changed.")
    return nets[0]


def summary(home):
    nets = home.get("networks") or []
    out = {"systems": [{"name": n.get("name"), "armed": n.get("armed")} for n in nets],
           "hubs": [{"name": s.get("name"), "status": s.get("status")} for s in home.get("sync_modules") or []],
           "cameras": []}
    for key, where in (("cameras", "outdoor"), ("owls", "indoor"), ("doorbells", "doorbell")):
        for c in home.get(key) or []:
            st = c.get("status")
            online = True if st in ("done", "online") else False if st == "offline" else None
            out["cameras"].append({"name": c.get("name"), "where": where, "online": online,
                                   "battery": c.get("battery"), "motion": c.get("enabled")})
    return out


async def wait(link, reply):
    """True/False from Blink, or None when it did not say in time."""
    cid, nid = (reply or {}).get("id"), (reply or {}).get("network_id")
    if not cid or not nid:
        return None
    for _ in range(CMD_TRIES):
        st = await api.request_command_status(link, nid, cid)
        if st and st.get("status_code", 908) != 908:
            return False
        if st and st.get("complete"):
            return True
        await asyncio.sleep(CMD_POLL)
    return None


async def set_armed(auth, want):
    net = system(await home_of(auth))
    if net.get("armed") is want:
        return {"armed": want, "already": True, "confirmed": True}
    link = Link(auth)
    word = "arm" if want else "disarm"
    url = f"{link.urls.base_url}/api/v1/accounts/{link.account_id}/networks/{net['id']}/state/{word}"
    reply = await api.http_post(link, url)
    if not reply:
        raise Stop(f"Blink did not take the {word} command. Check the Blink app.")
    done = await wait(link, reply)
    now = system(await home_of(auth)).get("armed")
    return {"armed": now, "already": False, "confirmed": done is not False and now is want}


def norm(s):
    return " ".join(str(s or "").lower().split())


def outdoor(home, name):
    cams, want = home.get("cameras") or [], norm(name)
    hits = [c for c in cams if norm(c.get("name")) == want] or [c for c in cams if want and want in norm(c.get("name"))]
    if len(hits) == 1:
        return hits[0]
    if not hits and any(want and want in norm(c.get("name")) for c in home.get("owls") or []):
        raise Stop("Pictures are outdoor cameras only.")
    raise Stop("Which outdoor camera? " + ", ".join(str(c.get("name")) for c in cams))


async def snapshot(auth, name, dest):
    cam = outdoor(await home_of(auth), name)
    before, link = cam.get("thumbnail"), Link(auth)
    reply = await api.http_post(link, f"{link.urls.base_url}{SNAP_PATH.format(network=cam['network_id'], camera=cam['id'])}")
    if not reply:
        raise Stop("Blink did not take the picture request.")
    if await wait(link, reply) is False:
        raise Stop("The camera could not take a picture.")
    after = next((c for c in (await home_of(auth)).get("cameras") or [] if c.get("id") == cam["id"]), cam)
    thumb = after.get("thumbnail")
    if not isinstance(thumb, str) or not thumb.startswith("/") or thumb.startswith("//"):
        raise Stop("Blink gave no picture link.")
    if thumb == before:
        raise Stop("Blink did not make a new picture, so nothing was saved.")
    url = link.urls.base_url + (thumb if thumb.endswith(("&ext=", ".jpg")) else thumb + ".jpg")
    resp = await api.http_get(link, url, stream=True, json=False)
    if resp is None or resp.status != 200:
        raise Stop(f"The picture did not download ({getattr(resp, 'status', 'no answer')}).")
    data = await resp.read()
    if data[:2] != b"\xff\xd8" or len(data) > MAX_IMAGE:
        raise Stop("Blink sent something that is not a picture.")
    dest = Path(dest)
    dest.parent.mkdir(parents=True, exist_ok=True)
    with os.fdopen(os.open(dest, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb") as f:
        f.write(data)
    return {"camera": cam.get("name"), "bytes": len(data)}


SNAP_PATH = "/network/{network}/camera/{camera}/thumbnail"  # blinkpy 0.25.9, camera type "default", action "snap"


async def run(argv):
    cmd = argv[0] if argv else ""
    if not ((cmd in ("status", "arm", "disarm") and len(argv) == 1) or (cmd == "snapshot" and len(argv) == 3)):
        raise Stop("Unknown command.")
    async with ClientSession(timeout=ClientTimeout(total=30)) as session:
        auth = b.Auth(b.load(), no_prompt=True, session=session)
        if cmd == "status":
            return summary(await home_of(auth))
        if cmd == "snapshot":
            return await snapshot(auth, argv[1], argv[2])
        return await set_armed(auth, cmd == "arm")


def main(argv):
    b.quiet()
    with open(LOCK, "w") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            print(json.dumps({"ok": False, "error": "Blink is already busy with another request."}))
            return 1
        try:
            print(json.dumps({"ok": True, **asyncio.run(run(argv))}))
            return 0
        except Stop as e:
            msg = str(e)
            if msg == "signin" or msg.startswith(("Not signed in", "The saved token")):
                print(json.dumps({"ok": False, "signin": True,
                                  "error": "The Blink sign-in no longer works. Horace needs to sign in again himself."}))
            else:
                print(json.dumps({"ok": False, "error": msg}))
        except Exception as e:  # never a traceback
            print(json.dumps({"ok": False, "error": f"Blink could not finish ({type(e).__name__})."}))
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
