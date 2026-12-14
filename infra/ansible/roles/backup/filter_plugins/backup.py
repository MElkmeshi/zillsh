"""Filters for the backup role."""

import posixpath


def folder_chain(path):
    """A backup folder and every folder above it, from the root: /srv/backups gives
    ["/", "/srv", "/srv/backups"]. sshd checks each of them before it chroots into
    the backup folder (server-layout.md, A backup folder)."""
    chain = [path]
    while path != "/":
        path = posixpath.dirname(path)
        chain.insert(0, path)
    return chain


class FilterModule:
    def filters(self):
        return {"backup_folder_chain": folder_chain}
