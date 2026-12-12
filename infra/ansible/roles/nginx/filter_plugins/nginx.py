"""Filters for the nginx role: what the server's Nginx configuration already
sets, read from the output of `nginx -T`, so that Zillsh adds only what no other
file does and never makes `nginx -t` fail on a duplicate.

`nginx -T` prints every file Nginx loads, includes expanded, each after a line
`# configuration file <path>:`. The filters skip the files named in `ignore`,
Zillsh's own, so a second run reads the configuration as the first one did.
"""

import re

FILE = re.compile(r"^# configuration file (.+):$", re.MULTILINE)
# Nginx's tokens: blanks, a comment (a # where a word would start, to the line's
# end), a quoted string, the end of a directive or block, or a word.
TOKEN = re.compile(
    r"""\s+|#.*|"(?P<double>(?:\\.|[^"\\])*)"|'(?P<single>(?:\\.|[^'\\])*)'|(?P<end>[;{}])|(?P<word>[^\s;{}]+)"""
)


def _directives(dump, ignore):
    """(path, [name, argument...]) for each directive in nginx -T's output, but
    those of the files in ignore. A block's name and arguments count as one."""
    parts = FILE.split(dump)  # text before the first file, then path, text, path, text...
    for path, text in zip(parts[1::2], parts[2::2]):
        if path in ignore:
            continue
        words = []
        for token in TOKEN.finditer(text):
            if token["end"]:
                if words:
                    yield path, words
                words = []
            else:
                word = next((w for w in (token["word"], token["double"], token["single"]) if w is not None), None)
                if word is not None:
                    words.append(word)


def nginx_default_servers(dump, port, ignore=()):
    """The files, in load order, with a listen on port, at any address, that
    claims default_server (or default, its old name)."""
    port = re.compile(r"(.*:)?" + re.escape(str(port)))
    files = []
    for path, (name, *args) in _directives(dump, ignore):
        if (
            name == "listen"
            and args
            and port.fullmatch(args[0])
            and {"default_server", "default"} & set(args[1:])
            and path not in files
        ):
            files.append(path)
    return files


def nginx_directives_set(dump, ignore=()):
    """The names of every directive the files set, sorted."""
    return sorted({words[0] for _, words in _directives(dump, ignore)})


class FilterModule:
    def filters(self):
        return {
            "nginx_default_servers": nginx_default_servers,
            "nginx_directives_set": nginx_directives_set,
        }
