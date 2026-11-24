/* Extract embedded cover art without external libraries. ID3v2.3/v2.4 APIC and v2.2 PIC. */
(function (root) {
  'use strict';
  function sync(b, o) {
    return (
      ((b[o] & 127) << 21) | ((b[o + 1] & 127) << 14) | ((b[o + 2] & 127) << 7) | (b[o + 3] & 127)
    );
  }
  function be(b, o) {
    return (b[o] * 16777216 + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3]) >>> 0;
  }
  function ascii(b, a, z) {
    return String.fromCharCode(...b.subarray(a, z));
  }
  function cover(bytes) {
    if (bytes.length < 10 || ascii(bytes, 0, 3) !== 'ID3') return null;
    const version = bytes[3];
    if (![2, 3, 4].includes(version)) return null;
    const end = Math.min(bytes.length, 10 + sync(bytes, 6));
    let pos = 10;
    if (bytes[5] & 0x40) {
      if (version === 3) {
        if (pos + 4 > end) return null;
        pos += 4 + be(bytes, pos);
      } else if (version === 4) {
        if (pos + 4 > end) return null;
        pos += sync(bytes, pos);
      }
    }
    while (pos + (version === 2 ? 6 : 10) <= end) {
      const id = ascii(bytes, pos, pos + (version === 2 ? 3 : 4)),
        len =
          version === 2
            ? (bytes[pos + 3] << 16) | (bytes[pos + 4] << 8) | bytes[pos + 5]
            : version === 4
              ? sync(bytes, pos + 4)
              : be(bytes, pos + 4);
      const start = pos + (version === 2 ? 6 : 10),
        stop = start + len;
      if (!len || stop > end) break;
      if (id === 'APIC' || id === 'PIC') {
        if (version !== 2 && (bytes[pos + 9] & 0x02 || bytes[pos + 9] & 0x08)) {
          pos = stop;
          continue;
        }
        let i = start + 1,
          mime = '';
        if (version === 2) {
          mime = ascii(bytes, i, i + 3).toUpperCase() === 'PNG' ? 'image/png' : 'image/jpeg';
          i += 3;
        } else {
          const z = bytes.indexOf(0, i);
          if (z < 0 || z >= stop) return null;
          mime = ascii(bytes, i, z).toLowerCase();
          i = z + 1;
        }
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) return null;
        i++;
        const unicode = bytes[start] === 1 || bytes[start] === 2;
        if (unicode) {
          while (i + 1 < stop && (bytes[i] !== 0 || bytes[i + 1] !== 0)) i += 2;
          i += 2;
        } else {
          while (i < stop && bytes[i] !== 0) i++;
          i++;
        }
        if (i >= stop || stop - i > 12 * 1024 * 1024) return null;
        return new Blob([bytes.slice(i, stop)], { type: mime });
      }
      pos = stop;
    }
    return null;
  }
  root.MusicArtwork = {
    async extract(file) {
      if (!file || !file.slice) return null;
      const head = new Uint8Array(await file.slice(0, 10).arrayBuffer());
      if (head.length < 10 || ascii(head, 0, 3) !== 'ID3') return null;
      const length = 10 + sync(head, 6);
      if (length > 16 * 1024 * 1024) return null;
      return cover(new Uint8Array(await file.slice(0, length).arrayBuffer()));
    },
    parse: cover,
  };
})(window);
