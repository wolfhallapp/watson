#!/usr/bin/env python3
"""Blink sign-in test (stage 1, Horace 12/1/2026). Read only: no pictures, no arm/disarm, no clips.

  blink_signin.py signin   Horace types his email, password and code here, in his own terminal.
  blink_signin.py status   Uses the saved token only (never asks for a password).

Only the sign-in token is saved (data/blink-auth.json, git-ignored). The email, password and code never are.
One sign-in attempt per run and no automatic retries: Blink can suspend accounts for unusual traffic.
Runs in its own venv: ~/blink-venv (blinkpy 0.25.9, unofficial).
"""
import asyncio
import json
import logging
import os
import sys
from getpass import getpass
from pathlib import Path

from aiohttp import ClientSession, ClientTimeout
from blinkpy import api
from blinkpy.auth import Auth, BlinkTwoFARequiredError
from blinkpy.helpers.util import BlinkURLHandler

AUTH_FILE = Path(os.environ.get("BLINK_AUTH_FILE", "/mnt/c/Users/Owner/Documents/watson/data/blink-auth.json"))
# The only fields that may reach the disk. Not username, password, 2fa_code or anything else.
KEEP = ("token", "expires_in", "expiration_date", "refresh_token", "host", "region_id", "client_id",
        "account_id", "user_id", "hardware_id")
CODE_TRIES = 2


class Stop(Exception):
    """A plain message for Horace; the run ends."""


class Why(logging.Handler):
    """blinkpy logs whole replies. Keep only a short reason, never a body, and print nothing itself."""

    def __init__(self):
        super().__init__(logging.ERROR)
        self.reason = ""

    def emit(self, record):
        msg = str(record.msg)
        if msg.startswith(("OAuth signin failed", "OAuth token refresh failed")) and record.args:
            first = record.args[0] if isinstance(record.args, tuple) else record.args
            self.reason = f"Blink answered {first}"
        elif msg.startswith(("OAuth authorization request failed", "Failed to get CSRF token",
                             "Failed to get authorization code", "Failed to exchange code")):
            self.reason = msg


def quiet():
    why = Why()
    log = logging.getLogger("blinkpy")
    log.handlers = [why]
    log.propagate = False
    log.setLevel(logging.ERROR)
    return why


def save(auth, path=None):
    path = path or AUTH_FILE
    attrs = auth.login_attributes
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        json.dump({k: attrs.get(k) for k in KEEP}, f, indent=1)
    os.replace(tmp, path)


def load(path=None):
    path = path or AUTH_FILE
    try:
        d = json.loads(path.read_text())
    except FileNotFoundError:
        raise Stop("Not signed in yet. Run signin first.")
    except ValueError:
        raise Stop("The saved token file is damaged. Run signin again.")
    if not isinstance(d, dict) or not d.get("refresh_token") or not d.get("hardware_id"):
        raise Stop("The saved token is missing. Run signin again.")
    return {k: d.get(k) for k in KEEP}


class Link:
    """What api.request_homescreen needs, without Blink.start() (which also asks for clips and camera details)."""

    def __init__(self, auth):
        self.auth = auth
        self.urls = BlinkURLHandler(auth.region_id)
        self.account_id = auth.account_id


async def homescreen(auth):
    if not auth.token or not auth.region_id or not auth.account_id:
        raise Stop("Signed in, but Blink did not say which server holds the account. Stop here and tell Claude.")
    resp = await api.request_homescreen(Link(auth))
    if resp is None or resp.status != 200:
        raise Stop(f"Signed in, but the camera list failed ({getattr(resp, 'status', 'no answer')}).")
    return await resp.json()


def rows(home):
    """Plain lines: names, armed, online, battery. No ids, serials, addresses or picture links."""
    nets = {n.get("id"): n for n in home.get("networks") or []}

    def armed(nid):
        a = nets.get(nid, {}).get("armed")
        return "armed" if a is True else "disarmed" if a is False else "armed: unknown"

    out = []
    for s in home.get("sync_modules") or []:
        out.append(f"Hub     {s.get('name', '?')}: {s.get('status', '?')}, {armed(s.get('network_id'))}")
    for key, kind in (("cameras", "Camera"), ("owls", "Indoor"), ("doorbells", "Doorbell")):
        for c in home.get(key) or []:
            bits = [str(c.get("status", "?"))]
            if c.get("battery"):
                bits.append(f"battery {c['battery']}")
            if "enabled" in c:
                bits.append("motion on" if c["enabled"] else "motion off")
            bits.append(armed(c.get("network_id")))
            out.append(f"{kind:<8} {c.get('name', '?')} ({c.get('type', '?')}): {', '.join(bits)}")
    return out


async def do_signin(session, ask=input, secret=getpass):
    why = quiet()
    email = ask("Blink email: ").strip()
    password = secret("Blink password (hidden): ")
    if not email or not password:
        raise Stop("Nothing typed, so nothing was sent.")
    auth = Auth({"username": email, "password": password}, no_prompt=True, session=session)
    try:
        try:
            auth.validate_login()
            ok = await auth._oauth_login_flow()
        except BlinkTwoFARequiredError:
            ok = False
            for _ in range(CODE_TRIES):
                code = ask("Code from Blink (text or email): ").strip()
                if not code:
                    break
                ok = await auth.complete_2fa_login(code)
                if ok:
                    break
                print("That code did not work.")
            if not ok and not why.reason:
                why.reason = "the code was not accepted"
    finally:
        auth.data.pop("password", None)
        auth.data.pop("username", None)
        password = email = None
    if not ok:
        raise Stop(f"Blink did not let the sign-in through ({why.reason or 'no reason given'}). "
                   "Nothing was saved. Please do not keep trying; tell Claude what this line says.")
    save(auth)
    return rows(await homescreen(auth))


async def do_status(session):
    why = quiet()
    auth = Auth(load(), no_prompt=True, session=session)
    data = await api.oauth_refresh_token(auth, auth.refresh_token, auth.hardware_id)
    if not data:
        raise Stop(f"The saved sign-in no longer works ({why.reason or 'no reason given'}). Run signin again.")
    if not data.get("refresh_token"):
        data["refresh_token"] = auth.refresh_token
    await auth._process_token_data(data)
    save(auth)  # Blink may hand out a new refresh token each time
    return rows(await homescreen(auth))


async def main(argv):
    if argv[1:] not in (["signin"], ["status"]):
        print(__doc__)
        return 2
    if argv[1] == "signin" and not sys.stdin.isatty():
        print("Run signin in your own terminal window, so only you type the password.")
        return 2
    try:
        async with ClientSession(timeout=ClientTimeout(total=30)) as session:
            lines = await (do_signin if argv[1] == "signin" else do_status)(session)
    except Stop as e:
        print(e)
        return 1
    except Exception as e:  # never a traceback: it could show what was typed
        print(f"Could not finish ({type(e).__name__}). Tell Claude this line.")
        return 1
    print("Signed in. Your Blink cameras:" if lines else "Signed in, but Blink listed no cameras.")
    for line in lines:
        print("  " + line)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(asyncio.run(main(sys.argv)))
    except KeyboardInterrupt:
        print("\nStopped.")
        sys.exit(1)
