import logging
import os
import time

from odoo import SUPERUSER_ID, api, http
from odoo.http import request
from odoo.tools import config

from . import login_token

_logger = logging.getLogger(__name__)

# In the instance's data folder (odoo.conf's data_dir), beside its sessions.
NONCE_FILE = "zillsh_login_nonces"


def _no_store(response):
    """Both answers: nothing cached, and no Referer that could carry the token."""
    response.headers["Cache-Control"] = "no-store"
    response.headers["Referrer-Policy"] = "no-referrer"
    return response


def _open_session(user):
    """Logs the browser in as user, as Odoo's own login does from 16.0 to
    19.0: Session.authenticate notes pre_login and pre_uid, then finalize()
    sets db, login, uid, context and session_token and marks the session to
    rotate, so the response gets a new session id (no session fixation) and
    the token is computed again for it. Without a password, and without a
    second factor: the signed link is the authorization. The browser's
    previous session, if any, is logged out first, so nothing of it is left:
    rotating deletes its file."""
    session = request.session
    session.logout(keep_db=True)
    session["pre_login"] = user.login
    session["pre_uid"] = user.id
    session.finalize(api.Environment(request.env.cr, user.id, {}))
    request.update_env(user=user.id)


class ZillshLogin(http.Controller):
    # readonly=False: from 18.0, auth='none' routes run on a read-only cursor and
    # are run again on a read/write one if they write, which would find the
    # nonce used. Earlier versions ignore the key.
    @http.route("/zillsh/login", type="http", auth="none", methods=["GET"], readonly=False)
    def zillsh_login(self, token=None, **kwargs):
        try:
            # Odoo adds HEAD (werkzeug) and, from 17.0, OPTIONS to every route.
            if request.httprequest.method != "GET":
                raise login_token.Refused("not a GET request", login_token.INVALID)
            if not request.db:
                raise login_token.Refused("no database", login_token.INVALID)
            now = time.time()
            claims = login_token.check(
                token, config.get("zillsh_login_public_key"), config.get("zillsh_instance_id"), request.db, now
            )
            # Before the session opens: two requests with one link let one in.
            login_token.use_nonce(os.path.join(config["data_dir"], NONCE_FILE), claims["n"], claims["e"], now)
            env = api.Environment(request.env.cr, SUPERUSER_ID, {})
            users = env["res.users"].with_context(active_test=False).search([("login", "=", claims["l"])])
            if len(users) != 1:
                raise login_token.Refused("no user with that login", login_token.NO_USER)
            if users.id == SUPERUSER_ID:
                raise login_token.Refused("the system user", login_token.NO_USER)
            if not users.active:
                raise login_token.Refused("an inactive user", login_token.NO_USER)
            if users._is_public():
                raise login_token.Refused("a public user", login_token.NO_USER)
        except login_token.Refused as refused:
            _logger.warning("Zillsh login link refused: %s", refused.reason)
            return _no_store(
                request.make_response(
                    refused.sentence + "\n", headers=[("Content-Type", "text/plain; charset=utf-8")], status=403
                )
            )
        _open_session(users)
        _logger.info("Zillsh login link used: user id %d", users.id)
        return _no_store(request.redirect("/web"))
