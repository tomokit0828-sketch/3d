# Turn the Blender renders into the viewer's texture set:
#   heights -> tangent-space normal maps (wrapped Sobel, so they tile), everything -> assets/tex/*.webp,
#   studio.hdr -> assets/env/studio.hdr at 1024x512 (Radiance RGBE, written here without extra libraries).
import sys, os, numpy as np
from PIL import Image
src, dst_tex, dst_env = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(dst_tex, exist_ok=True); os.makedirs(dst_env, exist_ok=True)

def load16(n):
    im = Image.open(os.path.join(src, n + '.png')); a = np.asarray(im).astype(np.float32)
    if a.ndim == 3: a = a[..., 0]
    return a / (65535.0 if a.max() > 255 else 255.0)

def normal_from_height(h, strength):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5; dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5
    nx, ny, nz = -dx * strength, dy * strength, np.ones_like(h)
    l = np.sqrt(nx * nx + ny * ny + nz * nz); n = np.stack([nx / l, ny / l, nz / l], -1)
    return Image.fromarray(((n * 0.5 + 0.5) * 255).clip(0, 255).astype(np.uint8), 'RGB')

def gray(a): return Image.fromarray((a.clip(0, 1) * 255).astype(np.uint8), 'L')

ch = load16('carbon_h'); normal_from_height(ch, 22).save(os.path.join(dst_tex, 'carbon_n.webp'), quality=92)
gray(load16('carbon_r')).save(os.path.join(dst_tex, 'carbon_r.webp'), quality=92)
ha = load16('hex_a'); gray(ha).save(os.path.join(dst_tex, 'hex_a.webp'), quality=95)
normal_from_height(load16('hex_h'), 40).save(os.path.join(dst_tex, 'hex_n.webp'), quality=92)
gray(load16('vor_a')).save(os.path.join(dst_tex, 'vor_a.webp'), quality=95)
normal_from_height(load16('vor_h'), 30).save(os.path.join(dst_tex, 'vor_n.webp'), quality=92)
gray(load16('brushed_r')).save(os.path.join(dst_tex, 'brushed_r.webp'), quality=92)
gray(load16('satin_r')).save(os.path.join(dst_tex, 'satin_r.webp'), quality=92)
if os.path.exists(os.path.join(src, 'braid_h.png')):
    normal_from_height(load16('braid_h'), 18).save(os.path.join(dst_tex, 'braid_n.webp'), quality=92)
    gray(load16('braid_r')).save(os.path.join(dst_tex, 'braid_r.webp'), quality=92)
if not os.path.exists(os.path.join(src, 'studio.hdr')): print('no studio.hdr here: textures only'); sys.exit(0)

# --- HDR: read Radiance (RLE) and write a 1024x512 copy
def read_hdr(p):
    f = open(p, 'rb').read(); i = f.index(b'\n\n') + 2; j = f.index(b'\n', i); hdr = f[i:j].split(); H, Wd = int(hdr[1]), int(hdr[3]); pos = j + 1
    img = np.zeros((H, Wd, 4), np.uint8)
    for y in range(H):
        if f[pos] == 2 and f[pos + 1] == 2:
            pos += 4
            for c in range(4):
                x = 0
                while x < Wd:
                    n = f[pos]; pos += 1
                    if n > 128: n -= 128; img[y, x:x + n, c] = f[pos]; pos += 1
                    else: img[y, x:x + n, c] = np.frombuffer(f[pos:pos + n], np.uint8); pos += n
                    x += n
        else:
            img[y] = np.frombuffer(f[pos:pos + Wd * 4], np.uint8).reshape(Wd, 4); pos += Wd * 4
    e = img[..., 3].astype(np.float32); m = np.where(e > 0, np.ldexp(1.0, (e - 136).astype(np.int32)), 0)[..., None]
    return img[..., :3].astype(np.float32) * m

def write_hdr(p, rgb):
    H, Wd, _ = rgb.shape; mx = rgb.max(-1); mant, ex = np.frexp(mx); sc = np.where(mx > 1e-32, mant * 256.0 / np.maximum(mx, 1e-32), 0)
    out = np.zeros((H, Wd, 4), np.uint8); out[..., :3] = (rgb * sc[..., None]).clip(0, 255).astype(np.uint8); out[..., 3] = np.where(mx > 1e-32, ex + 128, 0).astype(np.uint8)
    with open(p, 'wb') as fo:
        fo.write(b'#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n' + ('-Y %d +X %d\n' % (H, Wd)).encode()); fo.write(out.tobytes())

hdr = read_hdr(os.path.join(src, 'studio.hdr'))
small = hdr.reshape(hdr.shape[0] // 2, 2, hdr.shape[1] // 2, 2, 3).mean((1, 3))
write_hdr(os.path.join(dst_env, 'studio.hdr'), small)
print('hdr range', float(small.min()), float(small.max()), small.shape)
print('done')
