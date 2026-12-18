# The cloudserver service (T-109), development only: the machine the fake Hetzner
# and DigitalOcean APIs (the fakeapis service) "create", one at a time. Real managed
# servers are never containers.
#
# The test server's image, made a fresh cloud server: root alone, no host key and
# no SSH, until a stand-in for cloud-init applies the user data the fake received
# (cloudserver/zillsh-cloud-init).
FROM testserver

# The stand-in reads the #cloud-config with PyYAML, as cloud-init does.
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3-yaml \
 && rm -rf /var/lib/apt/lists/*

# As on Hetzner's and DigitalOcean's Ubuntu: no ubuntu user, root logs in with a key
# only. No host key until the user data brings one, and no sshd until then: the
# stand-in starts it.
RUN userdel --remove ubuntu \
 && rm -f /etc/sudoers.d/ubuntu /etc/ssh/ssh_host_* /etc/ssh/sshd_config.d/zill.conf \
 && systemctl disable ssh.socket
COPY cloudserver/sshd.conf /etc/ssh/sshd_config.d/zillsh-cloudserver.conf

COPY --chmod=0755 cloudserver/zillsh-cloud-init /usr/local/sbin/zillsh-cloud-init
COPY cloudserver/zillsh-cloud-init.service /etc/systemd/system/zillsh-cloud-init.service
RUN systemctl enable zillsh-cloud-init.service
