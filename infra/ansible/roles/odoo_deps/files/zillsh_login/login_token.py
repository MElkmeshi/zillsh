"""Zillsh's login links, checked without Odoo, so that their unit test
(infra/ansible/tests/test_zillsh_login.py) runs anywhere Python and
cryptography do.

A link is /zillsh/login?token=<payload>.<signature>, both parts base64url
without padding. The payload is a JSON object: i, the instance's id; d, the
database; l, the user's login; e, the expiry in Unix seconds, a whole number;
n, the nonce, 16 to 64 of A-Z a-z 0-9 _ -. The signature is Ed25519 over the
payload's bytes exactly as they arrive, made by Zillsh's own key and checked
with its public key, odoo.conf's zillsh_login_public_key (base64 of the raw 32
bytes). The signature is checked before anything is read from the payload.

Every refusal raises Refused: a reason for Odoo's log, which never holds the
token, its payload or the login, and one plain sentence for the browser,
which never repeats the request.
"""

import base64
import fcntl
import json
import logging
import os
import re
import time

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

# Seconds a link lives, as Zillsh signs it, and the clock difference allowed
# between Zillsh and the server, each way.
LIFETIME = 60
SKEW = 30
# Seconds a request tries for the nonce file's lock before its link is refused.
LOCK_WAIT = 10
# Far longer than any link Zillsh makes (about 300 characters).
MAX_TOKEN = 2048

BASE64URL = re.compile(r"[A-Za-z0-9_-]+")
NONCE = re.compile(r"[A-Za-z0-9_-]{16,64}")
# A line of the nonce file: until when the nonce is kept, in Unix seconds, and the nonce.
NONCE_ENTRY = re.compile(r"([0-9]{1,12}) ([A-Za-z0-9_-]{16,64})")
# Base64 of exactly 32 bytes, in its one canonical spelling.
PUBLIC_KEY = re.compile(r"[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=")
# The query of a request for /zillsh/login in a request line ("GET /zillsh/login?token=… HTTP/1.1"),
# its slash percent-encoded or not.
LOGIN_QUERY = re.compile(r"(/zillsh(?:/|%2[Ff])login)\?[^\s\"]*")

NOT_ENABLED = "This instance does not accept login links from Zillsh."
INVALID = "This login link is not valid."
EXPIRED = "This login link has expired."
USED = "This login link has already been used."
UNAVAILABLE = "This login link could not be checked."
NO_USER = "The user of this login link cannot log in."


class Refused(Exception):
    """A link refused: reason for the log, sentence for the browser."""

    def __init__(self, reason, sentence):
        super().__init__(reason)
        self.reason = reason
        self.sentence = sentence


def _base64url(text):
    if not BASE64URL.fullmatch(text) or len(text) % 4 == 1:
        raise Refused("malformed token", INVALID)
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def public_key(text):
    """odoo.conf's zillsh_login_public_key, as a key to verify with."""
    if not isinstance(text, str) or not PUBLIC_KEY.fullmatch(text.strip()):
        raise Refused("odoo.conf has no zillsh_login_public_key, or not base64 of 32 bytes", NOT_ENABLED)
    return Ed25519PublicKey.from_public_bytes(base64.b64decode(text.strip()))


def check(token, key, instance_id, database, now):
    """The link's payload, a dict, once its signature, instance, database and
    expiry are right; Refused otherwise. key and instance_id are odoo.conf's
    zillsh_login_public_key and zillsh_instance_id, database the one the
    request is served from, now the time in Unix seconds. The nonce is
    recorded by use_nonce."""
    verifier = public_key(key)
    if not isinstance(instance_id, str) or not instance_id.strip():
        raise Refused("odoo.conf has no zillsh_instance_id", NOT_ENABLED)
    if not isinstance(token, str) or not token:
        raise Refused("no token", INVALID)
    if len(token) > MAX_TOKEN or token.count(".") != 1:
        raise Refused("malformed token", INVALID)
    payload_text, signature_text = token.split(".")
    payload, signature = _base64url(payload_text), _base64url(signature_text)
    if len(signature) != 64:
        raise Refused("malformed token", INVALID)
    try:
        verifier.verify(signature, payload)
    except InvalidSignature:
        raise Refused("bad signature", INVALID) from None
    try:
        claims = json.loads(payload.decode("utf-8"))
    except (ValueError, RecursionError):
        raise Refused("malformed payload", INVALID) from None
    if not (
        isinstance(claims, dict)
        and all(isinstance(claims.get(name), str) for name in "idln")
        and type(claims.get("e")) is int  # noqa: E721 - not a bool
    ):
        raise Refused("malformed payload", INVALID)
    if claims["i"] != instance_id.strip():
        raise Refused("link for another instance", INVALID)
    if claims["d"] != database:
        raise Refused("link for another database", INVALID)
    if not NONCE.fullmatch(claims["n"]):
        raise Refused("malformed nonce", INVALID)
    if now > claims["e"] + SKEW:
        raise Refused("expired", EXPIRED)
    # Zillsh signs links for 60 seconds: one that lives longer would keep its
    # nonce in the file longer, and was not made by Zillsh's rules, unless
    # the clocks of Zillsh and the server are further apart than SKEW.
    if claims["e"] > now + LIFETIME + SKEW:
        raise Refused("expiry too far ahead", INVALID)
    return claims


def use_nonce(path, nonce, expires, now):
    """Records a link's nonce in the file at path, or raises Refused when the
    file holds it already: a link works once. An exclusive flock() is held
    while the file is read, checked and written, so this holds across Odoo's
    worker processes, and across threads too, since each call opens the file
    anew (unlike fcntl's record locks, which a process shares). An entry is
    kept until its link can no longer be accepted, expires plus SKEW, and
    LOCK_WAIT more, for a request that checked its link and then waited here;
    then pruned. The lock is tried again and again rather than waited for: over
    NFS a waiting flock() can take 30 seconds after the lock is free (T-128).
    A file that can't be locked, read or written refuses the link."""
    try:
        descriptor = os.open(path, os.O_RDWR | os.O_CREAT, 0o600)
        with open(descriptor, "r+", encoding="utf-8", errors="replace") as file:
            deadline = time.monotonic() + LOCK_WAIT
            while True:
                try:
                    fcntl.flock(file, fcntl.LOCK_EX | fcntl.LOCK_NB)
                    break
                except BlockingIOError:
                    if time.monotonic() >= deadline:
                        raise Refused("the nonce file stayed locked", UNAVAILABLE) from None
                    time.sleep(0.05)
            kept = {}
            for line in file.read().splitlines():
                entry = NONCE_ENTRY.fullmatch(line)
                if entry and int(entry.group(1)) >= now - LOCK_WAIT:
                    kept[entry.group(2)] = int(entry.group(1))
            if nonce in kept:
                raise Refused("link already used", USED)
            kept[nonce] = expires + SKEW
            file.seek(0)
            file.truncate()
            file.write("".join("%d %s\n" % (until, used) for used, until in kept.items()))
            file.flush()
            os.fsync(file.fileno())
    except OSError as error:
        raise Refused("the nonce file can't be used (%s)" % error.strerror, UNAVAILABLE) from None


class HideLoginQuery(logging.Filter):
    """For werkzeug's logger, which logs each request line with its query:
    takes the query off /zillsh/login, so no token reaches Odoo's log."""

    def filter(self, record):
        if isinstance(record.msg, str):
            record.msg = LOGIN_QUERY.sub(r"\1?[hidden]", record.msg)
        if isinstance(record.args, tuple):
            record.args = tuple(
                LOGIN_QUERY.sub(r"\1?[hidden]", arg) if isinstance(arg, str) else arg for arg in record.args
            )
        return True

