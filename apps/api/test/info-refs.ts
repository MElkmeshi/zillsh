// A real smart HTTP ref advertisement, byte for byte: what `git http-backend`
// (git 2.50.1) answered to GET /zillsh.git/info/refs?service=git-upload-pack
// for a scratch repository with these tags:
//
// - releases: v0.9.0 and v0.2.0 annotated (each with its peeled `^{}` line),
//   v0.10.0 lightweight, and v0.11.0 annotated, the newest by SemVer (and the
//   oldest by plain string order)
// - not releases: nightly, v2, v01.3.0 (a leading zero) and v1.0.0-rc.1 (a
//   pre-release, annotated)
//
// Its 1201 bytes hash to sha256 c491617e…0174e (releases.spec.ts checks it).
// The first ref line carries the capabilities after a NUL; the reply ends
// with a flush and no newline.
export const INFO_REFS = Buffer.from(
  [
    '001e# service=git-upload-pack\n',
    '0000',
    '01123ab5f3d501c98a7fd27757764049cc7656c31d17 HEAD\0multi_ack thin-pack side-band side-band-64k ofs-delta shallow deepen-since deepen-not deepen-relative no-progress include-tag multi_ack_detailed no-done symref=HEAD:refs/heads/main object-format=sha1 agent=git/2.50.1-Darwin\n',
    '003d76c4293e970942d60135fc376dd611ac563c0a80 refs/heads/17.0\n',
    '003d3ab5f3d501c98a7fd27757764049cc7656c31d17 refs/heads/main\n',
    '003ff2f25a97828e752fedf6a90376231c5bdbf4700a refs/tags/nightly\n',
    '003ff2f25a97828e752fedf6a90376231c5bdbf4700a refs/tags/v0.10.0\n',
    '003f59ee8efa2ac4e7c5bcd1bc65dee4a26db46a8672 refs/tags/v0.11.0\n',
    '00423ab5f3d501c98a7fd27757764049cc7656c31d17 refs/tags/v0.11.0^{}\n',
    '003e919cafb4df6721bef51a1601538021f18fa503c2 refs/tags/v0.2.0\n',
    '004176c4293e970942d60135fc376dd611ac563c0a80 refs/tags/v0.2.0^{}\n',
    '003e8f09b6679b31d9ea74cfe25bf3c0ac05c3aa29d4 refs/tags/v0.9.0\n',
    '004176c4293e970942d60135fc376dd611ac563c0a80 refs/tags/v0.9.0^{}\n',
    '003ff2f25a97828e752fedf6a90376231c5bdbf4700a refs/tags/v01.3.0\n',
    '00434472c63dea2544c334fd7e8f06b4753048c9184b refs/tags/v1.0.0-rc.1\n',
    '0046f2f25a97828e752fedf6a90376231c5bdbf4700a refs/tags/v1.0.0-rc.1^{}\n',
    '003af2f25a97828e752fedf6a90376231c5bdbf4700a refs/tags/v2\n',
    '0000',
  ].join(''),
);

/** The advertisement's content type, which smart HTTP servers send with it. */
export const ADVERTISEMENT_TYPE = 'application/x-git-upload-pack-advertisement';

/** One pkt-line: its length in 4 hex digits, those included, then the line. */
export const pkt = (line: string) =>
  `${(Buffer.byteLength(line) + 4).toString(16).padStart(4, '0')}${line}`;

/** An advertisement of these tags, each on a commit of its own, as smart HTTP answers. */
export const advertisementOf = (tags: string[]) =>
  Buffer.from(
    pkt('# service=git-upload-pack\n') +
      '0000' +
      pkt(`${'a'.repeat(40)} HEAD\0symref=HEAD:refs/heads/main agent=git/2\n`) +
      pkt(`${'a'.repeat(40)} refs/heads/main\n`) +
      tags
        .map((tag, i) => pkt(`${String(i % 10).repeat(40)} refs/tags/${tag}\n`))
        .join('') +
      '0000',
  );
