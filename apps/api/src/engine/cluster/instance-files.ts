// The files an instance's pods read in a cluster: odoo.conf and its Nginx site.
// What a server gets instead: infra/ansible/roles/odoo_instance, its
// odoo.conf's lines (defaults/main.yml) and nginx.conf.j2. Change both together.
import { randomBytes } from 'node:crypto';
import { linesOf } from '../../modules/instances/settings-files.js';

/** The ports in Odoo's pods. The second serves websockets when Odoo runs prefork. */
export const HTTP_PORT = 8069;
export const GEVENT_PORT = 8072;
/** Nginx's, in its pods. */
export const SITE_PORT = 8080;

/** The instance's database and its role, as on a server. */
export const databaseName = (instanceId: string) => `zill_${instanceId}`;

export interface OdooConf {
  text: string;
  /** Zillsh's own lines, for the dashboard: the database manager's password masked. */
  managed: string;
  /** With `workers` above 0, Odoo serves websockets on GEVENT_PORT. */
  prefork: boolean;
}

const WORKERS = /^workers[ \t]*=/;

/**
 * odoo.conf: Zillsh's lines, then the instance's own, which were checked when
 * they were stored. Without the password of the database, which is in the
 * environment, and without `addons_path`, which the release brings.
 */
export function odooConf(
  instanceId: string,
  {
    databaseHost,
    production,
    own,
  }: { databaseHost: string; production: boolean; own: string },
): OdooConf {
  const name = databaseName(instanceId);
  const lines = linesOf(own);
  const workersLine = lines.find((line) => WORKERS.test(line));
  const workers = workersLine?.replace(WORKERS, '').trim() || '0';
  const rest = lines.filter((line) => !WORKERS.test(line));
  const managed = (adminPassword: string, withWorkers: boolean) =>
    [
      "; Managed by Zillsh: edit the instance's Odoo configuration in Zillsh.",
      '[options]',
      `db_host = ${databaseHost}`,
      `db_user = ${name}`,
      `db_name = ${name}`,
      `dbfilter = ^${name}$`,
      'list_db = False',
      `admin_passwd = ${adminPassword}`,
      'proxy_mode = True',
      ...(withWorkers ? [`workers = ${workers}`] : []),
      'http_interface = 0.0.0.0',
      `http_port = ${HTTP_PORT}`,
      `gevent_port = ${GEVENT_PORT}`,
      'data_dir = /data',
      ...(production
        ? []
        : [
            '; Not production: Zillsh keeps this instance from sending any mail.',
          ]),
    ].join('\n');
  return {
    // Nobody uses the database manager, which is off: its password is only unguessable.
    text: `${managed(randomBytes(24).toString('hex'), true)}\n${
      rest.some((line) => line.trim())
        ? `; From the instance's configuration in Zillsh.\n${rest.join('\n')}\n`
        : ''
    }`,
    managed: managed('********', !workersLine),
    prefork: Number.parseInt(workers, 10) > 0,
  };
}

/**
 * The instance's site, for its Nginx pods: what nginx.conf.j2 serves on a
 * server, but for certificates, which the Ingress has. Nginx asks the DNS for
 * Odoo's pods themselves, gives up on one after 2 seconds and tries another
 * (decision 0017, point 11).
 */
export function nginxSite(
  instanceId: string,
  {
    hostname,
    odooHost,
    prefork,
    stopped,
  }: {
    hostname: string;
    /** The full name of the Service that names Odoo's pods. */
    odooHost: string;
    prefork: boolean;
    stopped: boolean;
  },
): string {
  const upstream = (name: string, port: number) => `upstream ${name} {
    zone ${name} 64k;
    server ${odooHost}:${port} resolve;
}
`;
  const headers = `proxy_set_header X-Forwarded-Host $host;
        proxy_set_header X-Forwarded-For $zillsh_client;
        proxy_set_header X-Forwarded-Proto $zillsh_scheme;
        proxy_set_header X-Real-IP $zillsh_client;`;
  const serve = `    client_max_body_size 128m; # Odoo's own upload limit
    proxy_read_timeout 720s;
    proxy_send_timeout 720s;
    proxy_connect_timeout 2s;
    proxy_next_upstream error timeout;
    proxy_next_upstream_tries 3;
    gzip on;
    gzip_types text/css text/plain text/xml application/xml application/json application/javascript;

    location /websocket {
        proxy_pass http://${prefork ? 'websocket' : 'odoo'};
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        ${headers}
    }

    location / {
        proxy_pass http://odoo;
        proxy_redirect off;
        ${headers}
    }`;
  const stoppedPage = `    # The instance is stopped. The page keeps the status 503; every method gets it.
    error_page 503 /zillsh-stopped.html;

    location = /zillsh-stopped.html {
        internal;
        root /opt/zillsh/www;
        try_files $uri =503;
    }

    location / {
        return 503;
    }`;
  return `# Managed by Zillsh: the site of instance ${instanceId}.
# The Ingress is the only client: what it says of the visitor counts.
map $http_x_forwarded_proto $zillsh_scheme {
    default $scheme;
    https https;
}
map $http_x_forwarded_for $zillsh_client {
    default $http_x_forwarded_for;
    "" $remote_addr;
}
${stopped ? '' : upstream('odoo', HTTP_PORT) + (prefork ? upstream('websocket', GEVENT_PORT) : '')}
server {
    listen ${SITE_PORT};
    server_name ${hostname};

    # Zillsh's DNS check, and Kubernetes's: this address reaches this instance.
    location = /.well-known/zillsh-check {
        access_log off;
        default_type text/plain;
        return 200 "${instanceId}";
    }

${stopped ? stoppedPage : serve}
}
`;
}

/**
 * Python runs this file as it starts, wherever it is on PYTHONPATH. Until
 * M33 brings the mail catcher, an instance off production sends no mail: not
 * through odoo.conf, nor through a mail server its database names. Its
 * network policy closes the mail ports too, against code that goes around this.
 */
export const MAIL_GUARD = `import smtplib


def _refuse(self, *args, **kwargs):
    raise smtplib.SMTPException(
        "Zillsh sends no mail from this instance, because it is not marked Production"
    )


smtplib.SMTP.connect = _refuse
smtplib.LMTP.connect = _refuse
`;
