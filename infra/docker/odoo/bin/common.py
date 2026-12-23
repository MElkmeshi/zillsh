"""What Zillsh's scripts in the runtime image share: their paths, the lines they
print and Odoo's configuration. The contract is docs/architecture/runtime-image.md."""

import json
import os
import re
import subprocess
import sys

INPUT = "/run/zillsh/input"
ODOO_CONF = "/run/zillsh/odoo/odoo.conf"
RELEASE = "/release"
RELEASE_FILE = RELEASE + "/release.json"
RELEASES = "/releases"
DATA = "/data"
ZILLSH_ADDONS = "/opt/zillsh/addons"
VENV_PYTHON = RELEASE + "/venv/bin/python"
ODOO_BIN = RELEASE + "/odoo/odoo-bin"


class Failed(Exception):
    """A failure the user can act on: exit 1."""


class BadInput(Exception):
    """The caller broke the contract: exit 2."""


def step(name):
    """A step's header, as Ansible prints one: the engine and the dashboard read it."""
    print("\nTASK [%s] ***" % name, flush=True)


def one_line(text):
    return re.sub(r"\s*\n\s*", " ", text.strip())


def main(script):
    """Runs a script, then prints its result, a dict, as the last line; or why it failed."""
    try:
        result = script()
    except Failed as failure:
        print("Zillsh: " + one_line(str(failure)), flush=True)
        sys.exit(1)
    except (BadInput, KeyError, TypeError, ValueError) as problem:
        print("Zillsh: wrong input: %s: %s" % (type(problem).__name__, one_line(str(problem))), flush=True)
        sys.exit(2)
    except subprocess.CalledProcessError as error:
        print("Zillsh: %s ended with status %d" % (error.cmd[0], error.returncode), flush=True)
        sys.exit(1)
    except OSError as error:
        print("Zillsh: %s: %s" % (error.filename or "error", error.strerror), flush=True)
        sys.exit(1)
    print("ZILLSH-RESULT " + json.dumps(result), flush=True)


def read_json(path):
    with open(path, encoding="utf-8") as file:
        return json.load(file)


def check(value, pattern, what):
    """A value that becomes a path or an argument must have its shape."""
    if not isinstance(value, str) or not re.fullmatch(pattern, value):
        raise BadInput(what)
    return value


def run(args, failure, **options):
    """Runs a command, its output going to the log."""
    code = subprocess.run(args, stdin=options.pop("stdin", subprocess.DEVNULL), **options).returncode
    if code:
        raise Failed("%s (it ended with status %d; see the log above)" % (failure, code))


def write_odoo_conf():
    """The odoo.conf Odoo runs with: the engine's, and the release's addons path. Zillsh's
    own modules come first, and only with login links, as on a server."""
    with open(ODOO_CONF, encoding="utf-8") as file:
        text = file.read()
    own = [ZILLSH_ADDONS] if re.search(r"(?m)^zillsh_login_public_key[ \t]*=", text) else []
    path = "/tmp/odoo.conf"
    with open(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as file:
        file.write("%s\naddons_path = %s\n" % (text, ",".join(own + read_json(RELEASE_FILE)["addons_paths"])))
    return path
