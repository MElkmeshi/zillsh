"""Unit test of the zillsh_login module's token checks, without Odoo:
roles/odoo_deps/files/zillsh_login/login_token.py. In the dev container:

    dc run --rm --no-deps dev python3 infra/ansible/tests/test_zillsh_login.py
"""

import base64
import fcntl
import json
import logging
import multiprocessing
import os
import sys
import tempfile
import threading
import unittest
from unittest import mock

# Nothing is written beside the module: the role copies its folder to servers.
sys.dont_write_bytecode = True
sys.path.insert(
    0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "roles", "odoo_deps", "files", "zillsh_login")
)

import login_token  # noqa: E402
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey  # noqa: E402
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat  # noqa: E402

# TEST VECTOR, FOR TESTS ONLY, shared with T-107's unit test: a throwaway seed
# (bytes 0 to 31), its public key, a payload's exact bytes and the token
# Zillsh makes of them. Ed25519 signatures are deterministic, so any correct
# signer gives this token. Never use this key for anything else.
TEST_SEED = bytes(range(32))
TEST_PUBLIC_KEY = "A6EHv/POEL4dcN0Y50vAmWfk1jCbpQ1fHdyGZBJVMbg="
TEST_PAYLOAD = b'{"i":"k3x9m2pa","d":"zill_k3x9m2pa","l":"admin","e":1798761600,"n":"AAECAwQFBgcICQoLDA0ODw"}'
TEST_TOKEN = (
    "eyJpIjoiazN4OW0ycGEiLCJkIjoiemlsbF9rM3g5bTJwYSIsImwiOiJhZG1pbiIsImUiOjE3OTg3NjE2MDAsIm4iOiJBQUVDQXdRRkJnY0lDUW9MREEwT0R3In0"
    ".H8awSuYkxgmdyeTOgy40GLPO0tBKtyH1AJvoxdDXDDYLlSssAFrgx_hmCpUppH4MqJcnpUn15jEB1nHa7YzJAQ"
)

INSTANCE = "k3x9m2pa"
DATABASE = "zill_k3x9m2pa"
EXPIRES = 1798761600
NOW = EXPIRES - 60  # the link was just made

KEY = Ed25519PrivateKey.from_private_bytes(TEST_SEED)
OTHER_KEY = Ed25519PrivateKey.from_private_bytes(bytes(range(1, 33)))


def b64url(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def sign(payload, key=KEY):
    """A token for payload: bytes as they are, or a dict as compact JSON."""
    if not isinstance(payload, bytes):
        payload = json.dumps(payload, separators=(",", ":")).encode()
    return b64url(payload) + "." + b64url(key.sign(payload))


def claims(**changes):
    found = {"i": INSTANCE, "d": DATABASE, "l": "admin", "e": EXPIRES, "n": "AAECAwQFBgcICQoLDA0ODw"}
    found.update(changes)
    return {name: value for name, value in found.items() if value is not None}


def check(token, now=NOW, key=TEST_PUBLIC_KEY, instance=INSTANCE, database=DATABASE):
    return login_token.check(token, key, instance, database, now)


class TestVector(unittest.TestCase):
    def test_public_key(self):
        raw = KEY.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)
        self.assertEqual(base64.b64encode(raw).decode(), TEST_PUBLIC_KEY)

    def test_token(self):
        self.assertEqual(sign(TEST_PAYLOAD), TEST_TOKEN)

    def test_accepted(self):
        self.assertEqual(check(TEST_TOKEN), json.loads(TEST_PAYLOAD))


class RefusalTest(unittest.TestCase):
    def assertRefused(self, token, reason, sentence, **kwargs):
        with self.assertRaises(login_token.Refused) as refused:
            check(token, **kwargs)
        self.assertEqual((refused.exception.reason, refused.exception.sentence), (reason, sentence))


class TestSignature(RefusalTest):
    def test_other_key(self):
        self.assertRefused(sign(claims(), OTHER_KEY), "bad signature", login_token.INVALID)

    def test_changed_payload(self):
        payload, signature = TEST_TOKEN.split(".")
        changed = b64url(TEST_PAYLOAD.replace(b'"admin"', b'"admim"'))
        self.assertRefused(changed + "." + signature, "bad signature", login_token.INVALID)

    def test_changed_signature(self):
        payload, signature = TEST_TOKEN.split(".")
        raw = bytearray(base64.urlsafe_b64decode(signature + "=="))
        raw[0] ^= 1
        self.assertRefused(payload + "." + b64url(bytes(raw)), "bad signature", login_token.INVALID)

    # The exact bytes received are checked: the same claims spelled otherwise are another payload.
    def test_payload_bytes_as_received(self):
        payload, signature = TEST_TOKEN.split(".")
        spaced = b64url(json.dumps(json.loads(TEST_PAYLOAD)).encode())  # with spaces
        self.assertRefused(spaced + "." + signature, "bad signature", login_token.INVALID)

    def test_no_public_key(self):
        for key in (None, "", "not a key", TEST_PUBLIC_KEY[:-2] + "==", base64.b64encode(bytes(33)).decode()):
            with self.subTest(key=key):
                with self.assertRaises(login_token.Refused) as refused:
                    check(TEST_TOKEN, key=key)
                self.assertEqual(refused.exception.sentence, login_token.NOT_ENABLED)

    def test_no_instance_id(self):
        with self.assertRaises(login_token.Refused) as refused:
            check(TEST_TOKEN, instance=None)
        self.assertEqual(refused.exception.sentence, login_token.NOT_ENABLED)


class TestClaims(RefusalTest):
    def test_expiry(self):
        token = sign(claims())
        self.assertEqual(check(token, now=EXPIRES + login_token.SKEW)["e"], EXPIRES)  # the skew's last second
        self.assertRefused(token, "expired", login_token.EXPIRED, now=EXPIRES + login_token.SKEW + 1)

    def test_expiry_too_far_ahead(self):
        now = EXPIRES - login_token.LIFETIME - login_token.SKEW
        self.assertEqual(check(sign(claims()), now=now)["e"], EXPIRES)
        self.assertRefused(sign(claims()), "expiry too far ahead", login_token.INVALID, now=now - 1)

    def test_wrong_instance(self):
        self.assertRefused(sign(claims(i="p7r2c4zt")), "link for another instance", login_token.INVALID)

    def test_wrong_database(self):
        self.assertRefused(sign(claims(d="zill_p7r2c4zt")), "link for another database", login_token.INVALID)

    def test_nonce(self):
        for nonce in ("short", "x" * 65, "with space in it 0123", "slash/0123456789abcdef"):
            with self.subTest(nonce=nonce):
                self.assertRefused(sign(claims(n=nonce)), "malformed nonce", login_token.INVALID)

    def test_malformed_payload(self):
        for payload in (
            b"not json",
            b"\xff\xfe",
            b"[1, 2]",
            b'"text"',
            b"[" * 700 + b"]" * 700,
            json.dumps(claims(e=str(EXPIRES))).encode(),
            json.dumps(claims(e=float(EXPIRES))).encode(),
            json.dumps(claims(e=True)).encode(),
            json.dumps(claims(l=None)).encode(),
            json.dumps(claims(l=7)).encode(),
            json.dumps(claims(n=None)).encode(),
            json.dumps(claims(i=["k3x9m2pa"])).encode(),
        ):
            with self.subTest(payload=payload[:40]):
                self.assertRefused(sign(payload), "malformed payload", login_token.INVALID)

    # Before the signature is checked: nothing of the payload is read.
    def test_malformed_token(self):
        payload, signature = TEST_TOKEN.split(".")
        for token in (
            payload,
            payload + "." + signature + "." + signature,
            payload + ".",
            "." + signature,
            payload + "=." + signature,
            payload + "." + signature + "=",
            payload.replace("e", "+") + "." + signature,
            payload + "." + signature[:-4],
            payload + "." + signature + "AAAA",
            payload + "xx." + signature,  # a length base64 can't have
            "a" * (login_token.MAX_TOKEN - len(signature) - 1) + "." + signature + "a",
        ):
            with self.subTest(token=token[:30]):
                self.assertRefused(token, "malformed token", login_token.INVALID)
        self.assertRefused("", "no token", login_token.INVALID)
        self.assertRefused(None, "no token", login_token.INVALID)
        self.assertRefused(["a.b"], "no token", login_token.INVALID)


def use_in_process(path, nonce, result):
    try:
        login_token.use_nonce(path, nonce, EXPIRES, NOW)
        result.put(True)
    except login_token.Refused:
        result.put(False)


class TestNonce(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.path = os.path.join(self.folder.name, "zillsh_login_nonces")

    def tearDown(self):
        self.folder.cleanup()

    def use(self, nonce, expires=EXPIRES, now=NOW):
        login_token.use_nonce(self.path, nonce, expires, now)

    def entries(self):
        with open(self.path) as file:
            return file.read().splitlines()

    def test_once(self):
        self.use("AAECAwQFBgcICQoLDA0ODw")
        with self.assertRaises(login_token.Refused) as refused:
            self.use("AAECAwQFBgcICQoLDA0ODw")
        self.assertEqual(refused.exception.sentence, login_token.USED)
        self.use("BBECAwQFBgcICQoLDA0ODw")
        self.assertEqual(
            self.entries(),
            ["%d AAECAwQFBgcICQoLDA0ODw" % (EXPIRES + 30), "%d BBECAwQFBgcICQoLDA0ODw" % (EXPIRES + 30)],
        )
        self.assertEqual(os.stat(self.path).st_mode & 0o777, 0o600)

    # An entry stays while its link could still be accepted, skew and the wait for the lock included.
    def test_pruned_once_expired(self):
        self.use("AAECAwQFBgcICQoLDA0ODw")
        last = EXPIRES + login_token.SKEW + login_token.LOCK_WAIT
        with self.assertRaises(login_token.Refused):
            self.use("AAECAwQFBgcICQoLDA0ODw", now=last)
        self.use("BBECAwQFBgcICQoLDA0ODw", expires=EXPIRES + 60, now=last + 1)
        self.assertEqual(self.entries(), ["%d BBECAwQFBgcICQoLDA0ODw" % (EXPIRES + 90)])

    def test_damaged_lines_dropped(self):
        with open(self.path, "w") as file:
            file.write("garbage\n²³ AAECAwQFBgcICQoLDA0ODw\n%d BBECAwQFBgcICQoLDA0ODw\n" % (EXPIRES + 30))
        self.use("AAECAwQFBgcICQoLDA0ODw")
        with self.assertRaises(login_token.Refused):
            self.use("BBECAwQFBgcICQoLDA0ODw")
        self.assertEqual(len(self.entries()), 2)

    def test_file_unusable(self):
        for path in (os.path.join(self.folder.name, "missing", "nonces"), self.folder.name):
            with self.subTest(path=path):
                with self.assertRaises(login_token.Refused) as refused:
                    login_token.use_nonce(path, "AAECAwQFBgcICQoLDA0ODw", EXPIRES, NOW)
                self.assertEqual(refused.exception.sentence, login_token.UNAVAILABLE)
        if os.getuid() != 0:  # root writes anyway
            with open(self.path, "w"):
                pass
            os.chmod(self.path, 0o400)
            with self.assertRaises(login_token.Refused) as refused:
                self.use("AAECAwQFBgcICQoLDA0ODw")
            self.assertEqual(refused.exception.sentence, login_token.UNAVAILABLE)

    # Another process holds the lock: the link is accepted once it is free, never without it.
    def test_lock_held(self):
        with open(self.path, "w") as holder:
            fcntl.flock(holder, fcntl.LOCK_EX)
            with mock.patch.object(login_token, "LOCK_WAIT", 0.2):
                with self.assertRaises(login_token.Refused) as refused:
                    self.use("AAECAwQFBgcICQoLDA0ODw")
            self.assertEqual(refused.exception.sentence, login_token.UNAVAILABLE)
            self.assertEqual(self.entries(), [])
            timer = threading.Timer(0.3, fcntl.flock, (holder, fcntl.LOCK_UN))
            timer.start()
            self.use("AAECAwQFBgcICQoLDA0ODw")
            timer.join()
        self.assertEqual(len(self.entries()), 1)

    # As Odoo's prefork workers would: processes racing with one link let one in.
    def test_once_across_processes(self):
        context = multiprocessing.get_context("fork")
        result = context.Queue()
        processes = [context.Process(target=use_in_process, args=(self.path, "AAECAwQFBgcICQoLDA0ODw", result)) for _ in range(12)]
        for process in processes:
            process.start()
        for process in processes:
            process.join()
        self.assertEqual(sorted(result.get() for _ in processes), [False] * 11 + [True])

    # As threaded Odoo (workers = 0) would.
    def test_once_across_threads(self):
        results = []

        def use():
            try:
                self.use("AAECAwQFBgcICQoLDA0ODw")
                results.append(True)
            except login_token.Refused:
                results.append(False)

        threads = [threading.Thread(target=use) for _ in range(12)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        self.assertEqual(sorted(results), [False] * 11 + [True])


class TestLogFilter(unittest.TestCase):
    def line(self, request_line):
        # As werkzeug's WSGIRequestHandler.log_request logs it.
        record = logging.LogRecord(
            "werkzeug", logging.INFO, __file__, 1, '127.0.0.1 - - [17/Dec/2026 10:00:00] "%s" %s %s',
            (request_line, "303", "-"), None,
        )
        login_token.HideLoginQuery().filter(record)
        return record.getMessage()

    def test_hidden(self):
        for path in ("/zillsh/login", "/zillsh%2Flogin", "/zillsh%2flogin"):
            with self.subTest(path=path):
                line = self.line("GET %s?token=%s HTTP/1.0" % (path, TEST_TOKEN))
                self.assertNotIn(TEST_TOKEN.split(".")[1], line)
                self.assertNotIn("token=", line)
                self.assertIn('"GET %s?[hidden] HTTP/1.0" 303 -' % path, line)

    def test_colored(self):
        line = self.line("\x1b[32mGET /zillsh/login?token=%s HTTP/1.0\x1b[0m" % TEST_TOKEN)
        self.assertNotIn("token=", line)
        self.assertIn("/zillsh/login?[hidden] HTTP/1.0\x1b[0m", line)

    def test_other_paths_kept(self):
        self.assertIn('"GET /web?debug=1 HTTP/1.0"', self.line("GET /web?debug=1 HTTP/1.0"))
        self.assertIn('"GET /zillsh/loginx?a=b HTTP/1.0"', self.line("GET /zillsh/loginx?a=b HTTP/1.0"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
