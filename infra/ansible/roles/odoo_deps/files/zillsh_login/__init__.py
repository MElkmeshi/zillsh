import logging

from . import controllers, login_token

# Odoo logs each request line, query included, through werkzeug's logger: the
# login link's token stays out of it. Loaded server-wide, so before Odoo forks
# its workers, which keep the filter.
logging.getLogger("werkzeug").addFilter(login_token.HideLoginQuery())
