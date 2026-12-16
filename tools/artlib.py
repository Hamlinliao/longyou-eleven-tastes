"""artlib.py — shared pure-Python (numpy + PIL) helpers for the 龙游十一味 asset pipeline.

No scipy / cv2.  Implements:
  * local paper-tone estimation & normalization to #F2E8D8
  * content-aware soft alpha masks + text exclusion
  * premultiplied resampling and WebP/PNG export
  * seamless paper texture generation (multi-scale value noise)
"""
import os
import numpy as np
from PIL import Image, ImageFilter

TARGET = np.array([242.0, 232.0, 216.0], dtype=np.float32)  # #F2E8D8
PAPER_HEX = '#F2E8D8'


# ----------------------------------------------------------------------------
# basic filters (numpy only)
# ----------------------------------------------------------------------------
def _gauss_kernel(sigma):
    r = max(1, int(np.ceil(sigma * 3.0)))
    x = np.arange(-r, r + 1, dtype=np.float32)
    k = np.exp(-0.5 * (x / sigma) ** 2)
    k /= k.sum()
    return k, r


def gauss_blur(a, sigma):
    """Separable gaussian blur, edge-replicated. a: (H,W) or (H,W,C) float32."""
    if sigma is None or sigma <= 0:
        return a.astype(np.float32, copy=True)
    k, r = _gauss_kernel(sigma)
    a = a.astype(np.float32, copy=False)
    if a.ndim == 2:
        a = a[:, :, None]
        squeeze = True
    else:
        squeeze = False
    H, W, C = a.shape
    # axis 0
    pad = np.pad(a, ((r, r), (0, 0), (0, 0)), mode='edge')
    out = np.zeros_like(a)
    for i, kv in enumerate(k):
        out += kv * pad[i:i + H]
    # axis 1
    pad = np.pad(out, ((0, 0), (r, r), (0, 0)), mode='edge')
    out = np.zeros_like(a)
    for i, kv in enumerate(k):
        out += kv * pad[:, i:i + W]
    return out[:, :, 0] if squeeze else out


def box_sum(mask, r):
    """Sum of boolean/float mask over (2r+1)x(2r+1) window, edge-replicated."""
    H, W = mask.shape
    a = mask.astype(np.float32)
    # integral image with zero padding
    ii = np.zeros((H + 1, W + 1), dtype=np.float64)
    ii[1:, 1:] = a.cumsum(0).cumsum(1)
    y0 = np.clip(np.arange(H) - r, 0, H)
    y1 = np.clip(np.arange(H) + r + 1, 0, H)
    x0 = np.clip(np.arange(W) - r, 0, W)
    x1 = np.clip(np.arange(W) + r + 1, 0, W)
    # edge-replicated window: extend bounds to full window by clamping indices
    # simpler: use padded integral
    return (ii[np.ix_(y1, x1)] - ii[np.ix_(y0, x1)] - ii[np.ix_(y1, x0)] + ii[np.ix_(y0, x0)])


def dilate(mask, r):
    """Square dilation of binary mask by radius r (edge-replicated)."""
    if r <= 0:
        return mask.copy()
    H, W = mask.shape
    a = mask.astype(np.float32)
    pad = np.pad(a, ((r, r), (r, r)), mode='edge')
    ii = np.zeros((H + 2 * r + 1, W + 2 * r + 1), dtype=np.float64)
    ii[1:, 1:] = pad.cumsum(0).cumsum(1)
    # window over padded coords: rows y..y+2r, cols x..x+2r
    ys = np.arange(H)
    xs = np.arange(W)
    s = (ii[np.ix_(ys + 2 * r + 1, xs + 2 * r + 1)] - ii[np.ix_(ys, xs + 2 * r + 1)]
         - ii[np.ix_(ys + 2 * r + 1, xs)] + ii[np.ix_(ys, xs)])
    return s > 0.5


def erode(mask, r):
    return ~dilate(~mask, r)


def smoothstep(x, lo, hi):
    t = np.clip((x - lo) / (hi - lo), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def fill_holes(mask):
    """Fill background components not connected to the mask border (4-connectivity)."""
    H, W = mask.shape
    bg = ~mask
    reach = np.zeros((H, W), dtype=bool)
    reach[0, :] = bg[0, :]
    reach[-1, :] = bg[-1, :]
    reach[:, 0] = bg[:, 0]
    reach[:, -1] = bg[:, -1]
    # iterative dilation (4-neigh) until stable
    while True:
        r = reach.copy()
        r[1:, :] |= reach[:-1, :]
        r[:-1, :] |= reach[1:, :]
        r[:, 1:] |= reach[:, :-1]
        r[:, :-1] |= reach[:, 1:]
        r &= bg
        if np.array_equal(r, reach):
            break
        reach = r
    return ~reach


# ----------------------------------------------------------------------------
# local paper estimation
# ----------------------------------------------------------------------------
def border_paper_median(a, frac=0.035):
    h, w = a.shape[:2]
    b = max(6, int(frac * min(h, w)))
    patches = np.concatenate([
        a[:b, :, :].reshape(-1, 3), a[-b:, :, :].reshape(-1, 3),
        a[:, :b, :].reshape(-1, 3), a[:, -b:, :].reshape(-1, 3)])
    return np.median(patches, axis=0).astype(np.float32)


def estimate_paper(a, block=72, p0=None):
    """Return (P_local HxWx3, P0, paper_mask). Local smooth paper field from paper samples."""
    h, w = a.shape[:2]
    if p0 is None:
        p0 = border_paper_median(a)
    d0 = np.sqrt(((a - p0) ** 2).sum(axis=2))
    paper = d0 < 11.0
    # also require not too dark / not saturated
    # coarse grid medians
    ny = int(np.ceil(h / block))
    nx = int(np.ceil(w / block))
    grid = np.full((ny, nx, 3), np.nan, dtype=np.float32)
    for gy in range(ny):
        for gx in range(nx):
            ys, ye = gy * block, min(h, (gy + 1) * block)
            xs, xe = gx * block, min(w, (gx + 1) * block)
            pm = paper[ys:ye, xs:xe]
            if pm.sum() >= 0.22 * pm.size:
                grid[gy, gx] = np.median(a[ys:ye, xs:xe][pm], axis=0)
    # fill missing cells by iterative neighbour diffusion
    valid = ~np.isnan(grid[:, :, 0])
    if not valid.any():
        grid[:] = p0
        valid[:] = True
    # initialise missing with p0
    grid[~valid] = p0
    # diffusion smoothing on grid (also smooths valid medians)
    for _ in range(60):
        g = grid.copy()
        g[1:-1, 1:-1] = (grid[1:-1, 1:-1] * 4 + grid[:-2, 1:-1] + grid[2:, 1:-1]
                         + grid[1:-1, :-2] + grid[1:-1, 2:]) / 8.0
        g[0, :] = (grid[0, :] * 2 + grid[1, :]) / 3.0
        g[-1, :] = (grid[-1, :] * 2 + grid[-2, :]) / 3.0
        g[:, 0] = (grid[:, 0] * 2 + grid[:, 1]) / 3.0
        g[:, -1] = (grid[:, -1] * 2 + grid[:, -2]) / 3.0
        grid = g
    # bilinear upsample grid cell centers -> pixel centers
    gy = (np.arange(h, dtype=np.float32) + 0.5) / block - 0.5
    gx = (np.arange(w, dtype=np.float32) + 0.5) / block - 0.5
    gy = np.clip(gy, 0, ny - 1)
    gx = np.clip(gx, 0, nx - 1)
    y0 = np.floor(gy).astype(int); y1 = np.minimum(y0 + 1, ny - 1); wy = (gy - y0)[:, None, None]
    x0 = np.floor(gx).astype(int); x1 = np.minimum(x0 + 1, nx - 1); wx = (gx - x0)[None, :, None]
    top = grid[y0][:, x0] * (1 - wx) + grid[y0][:, x1] * wx
    bot = grid[y1][:, x0] * (1 - wx) + grid[y1][:, x1] * wx
    P_local = (top * (1 - wy) + bot * wy).astype(np.float32)
    # slight blur to kill block seams
    P_local = gauss_blur(P_local, 14.0)
    return P_local, p0, paper


def paper_normalize(a, P_local, lo=9.0, hi=32.0):
    """Shift paper tone toward TARGET while leaving food untouched.
    w = 1 for d<lo, 0 for d>hi; corrected = a + (TARGET - P_local) * w."""
    d = np.sqrt(((a - P_local) ** 2).sum(axis=2))
    w = 1.0 - smoothstep(d, lo, hi)
    corr = a + (TARGET[None, None, :] - P_local) * w[:, :, None]
    return np.clip(corr, 0, 255), d, w


def save_rgb(a, path):
    Image.fromarray(np.clip(np.round(a), 0, 255).astype(np.uint8), 'RGB').save(path)


# ----------------------------------------------------------------------------
# content support extraction
# ----------------------------------------------------------------------------
def text_exclusion_mask(shape, boxes):
    h, w = shape
    m = np.zeros((h, w), dtype=bool)
    for (x0, y0, x1, y1) in boxes:
        m[int(round(y0 * h)):int(round(y1 * h)), int(round(x0 * w)):int(round(x1 * w))] = True
    return m


def content_support(a, P_local, text_boxes=(), mid=13.0, strong=28.0,
                    broad_sigma=3.0, broad_thr=0.5, conn_r=6, blur_img=2.0,
                    edge_guard=4):
    """Hysteresis-like support mask: strong content + broad/connected mid content (shadows, steam)."""
    h, w = a.shape[:2]
    ab = gauss_blur(a, blur_img) if blur_img > 0 else a
    d = np.sqrt(((ab - P_local) ** 2).sum(axis=2))
    excl = text_exclusion_mask((h, w), text_boxes)
    if edge_guard > 0:
        excl[:edge_guard, :] = True; excl[-edge_guard:, :] = True
        excl[:, :edge_guard] = True; excl[:, -edge_guard:] = True
    d[excl] = 0.0
    strong = d > strong
    midm = d > mid
    broad = gauss_blur(midm.astype(np.float32), broad_sigma) > broad_thr
    near_strong = dilate(strong, conn_r) if conn_r > 0 else strong
    support = strong | (midm & (broad | near_strong))
    support = fill_holes(support)
    return support, d, strong, midm


def support_bbox(support):
    ys, xs = np.where(support)
    h, w = support.shape
    return xs.min(), ys.min(), xs.max() + 1, ys.max() + 1


# ----------------------------------------------------------------------------
# connected components (row-run union-find, 8-connectivity)
# ----------------------------------------------------------------------------
def label_components(mask):
    """8-connected component labelling. Returns int32 label array (0 = background)."""
    H, W = mask.shape
    parent = [0]

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a, b):
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[max(ra, rb)] = min(ra, rb)

    labels = np.zeros((H, W), dtype=np.int32)
    prev_runs = []  # (s, e, label)
    next_label = 1
    bool_mask = mask.astype(bool)
    for y in range(H):
        row = bool_mask[y]
        if not row.any():
            prev_runs = []
            continue
        d = np.diff(np.concatenate(([False], row, [False])).astype(np.int8))
        starts = np.where(d == 1)[0]
        ends = np.where(d == -1)[0]
        cur = []
        pi = 0
        nprev = len(prev_runs)
        for s, e in zip(starts, ends):
            lab = 0
            while pi < nprev and prev_runs[pi][1] <= s:
                pi += 1
            j = pi
            while j < nprev and prev_runs[j][0] < e:
                pl = find(prev_runs[j][2])
                if lab == 0:
                    lab = pl
                else:
                    union(lab, pl)
                j += 1
            if lab == 0:
                lab = next_label
                next_label += 1
                parent.append(lab)
            cur.append((s, e, lab))
            labels[y, s:e] = lab
        prev_runs = cur
    lut = np.zeros(next_label, dtype=np.int32)
    for i in range(1, next_label):
        lut[i] = find(i)
    # relabel compactly 1..K
    uniq = np.unique(lut[1:])
    root_to_new = {int(r): i + 1 for i, r in enumerate(uniq)}
    remap = np.zeros(next_label, dtype=np.int32)
    for i in range(1, next_label):
        remap[i] = root_to_new[int(lut[i])]
    return remap[labels]


def component_stats(labels, d):
    """Return list of dicts: label, area, bbox, max_d, mean_d. Sorted by area desc."""
    K = int(labels.max())
    if K == 0:
        return []
    flat = labels.ravel()
    area = np.bincount(flat, minlength=K + 1)
    sum_d = np.bincount(flat, weights=d.ravel(), minlength=K + 1)
    max_d = np.zeros(K + 1, dtype=np.float32)
    np.maximum.at(max_d, flat, d.ravel())
    ys, xs = np.where(labels > 0)
    lab = labels[ys, xs]
    xmin = np.full(K + 1, 10**9, dtype=np.int64); xmax = np.full(K + 1, -1, dtype=np.int64)
    ymin = np.full(K + 1, 10**9, dtype=np.int64); ymax = np.full(K + 1, -1, dtype=np.int64)
    np.minimum.at(xmin, lab, xs); np.maximum.at(xmax, lab, xs)
    np.minimum.at(ymin, lab, ys); np.maximum.at(ymax, lab, ys)
    out = []
    for l in range(1, K + 1):
        if area[l] == 0:
            continue
        out.append(dict(label=l, area=int(area[l]), max_d=float(max_d[l]), mean_d=float(sum_d[l] / area[l]),
                        bbox=(int(xmin[l]), int(ymin[l]), int(xmax[l]) + 1, int(ymax[l]) + 1)))
    out.sort(key=lambda c: -c['area'])
    return out
