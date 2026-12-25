import sys, math
src, dst = sys.argv[1], sys.argv[2]
data = open(src, 'rb').read()
p = data.index(b'\n\n') + 2
if data[p:p+2] == b'\r\n': pass
end = data.index(b'\n', p)
head, rest = data[:end+1], data[p:end].decode().split()
y = -1 if head and True else 1
h, w = int(rest[1]), int(rest[3])
pos = end + 1
rows = []
for _ in range(h):
    row = bytearray(w * 4)
    if w >= 8 and w <= 32767 and data[pos] == 2 and data[pos+1] == 2 and ((data[pos+2] << 8) | data[pos+3]) == w:
        pos += 4
        for c in range(4):
            x = 0
            while x < w:
                n = data[pos]; pos += 1
                if n > 128:
                    v = data[pos]; pos += 1
                    for _ in range(n - 128): row[x*4+c] = v; x += 1
                else:
                    for _ in range(n): row[x*4+c] = data[pos]; pos += 1; x += 1
    else:
        row[:] = data[pos:pos + w * 4]; pos += w * 4
    rows.append(row)
ow, oh = w // 2, h // 2
out = bytearray()
for Y in range(oh):
    r1, r2 = rows[2*Y], rows[2*Y+1]
    out += bytes([2, 2, (ow >> 8) & 255, ow & 255])
    e = bytearray(ow)
    for c in range(3):
        vals = []
        for X in range(ow):
            s = 0.0
            for row in (r1, r2):
                for xx in (2*X, 2*X+1):
                    i = xx*4
                    if row[i+3]:
                        s += (row[i+c] + 0.5) * math.ldexp(1.0, row[i+3] - 136)
            vals.append(s / 4)
        m = max(vals)
        if m < 1e-32:
            for k in range(0, ow, 128):
                out += bytes([len(lit_slice := bytes(min(128, ow - k)))]) + lit_slice
            continue
        exp = math.frexp(m)[1] + 128
        scale = math.ldexp(1.0, -(exp - 136)) * 256
        lit = bytes(max(0, min(255, int(v * scale))) for v in vals)
        for k in range(0, ow, 128):
            part = lit[k:k+128]
            out += bytes([len(part)]) + part
    for k in range(0, ow, 128):
        out += bytes([min(128, ow - k)]) + bytes(min(128, ow - k))
open(dst, 'wb').write(head.replace(b'\n', b'\n', 1) + ('%d %d' % (-h, w)).encode()[:0] + head + b'')
fp = open(dst, 'wb')
fp.write(b'#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n' + ('-Y %d +X %d\n' % (oh, ow)).encode())
fp.write(out)
fp.close()
print(ow, oh, len(out))
