#!/usr/bin/env python3
"""drawio.py - inspect, edit, validate, lint and render draw.io files.

Subcommands (run `drawio.py <cmd> -h` for options):
  pages     FILE                          list pages
  inspect   FILE -p PAGE [--region] ...   list cells with house-style names, free space
  styles                                  list the house styles from styles.json
  validate  FILE [-p PAGE]                structural checks (exit 1 on errors)
  apply     FILE -p PAGE OPS.json         add / update / move / delete cells (backup + validate)
  add-page  FILE --name N --id ID         add an empty page
  render    FILE -p PAGE [--region]       export a page or region to PNG (unique file name)
  lint      FILE -p PAGE [--ids|--since]  edges through shapes, label collisions, spacing, crossings
  page-dup / page-rename / page-delete / page-move   page management (backup + safe write)

PAGE = page name ("Plan | Refresh"), page id ("plan-refresh") or 1-based index.
Coordinates are always absolute diagram coordinates (as shown in the draw.io editor).
"""
import argparse
import base64
import hashlib
import json
import math
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.parse
import zlib
from html import unescape
from pathlib import Path

try:
    from lxml import etree
except ImportError:  # pragma: no cover
    sys.exit("drawio.py needs lxml: pip install lxml")

SKILL_DIR = Path(__file__).resolve().parent.parent
STYLES = json.loads((SKILL_DIR / "styles.json").read_text())
# Must live under $HOME: the Flatpak draw.io has a private /tmp.
CACHE = Path(os.environ.get("DRAWIO_CACHE", "~/.cache/drawio-skill")).expanduser()
PARSER = etree.XMLParser(huge_tree=True, remove_blank_text=False)


def die(msg, code=2):
    print(f"error: {msg}", file=sys.stderr)
    sys.exit(code)


# --------------------------------------------------------------------------- style helpers

def parse_style(s):
    """'a=1;rhombus;b=2' -> list of (key, value|None), order kept."""
    out = []
    for part in (s or "").split(";"):
        if not part:
            continue
        if "=" in part:
            k, v = part.split("=", 1)
            out.append((k, v))
        else:
            out.append((part, None))
    return out


def style_dict(s):
    d = {}
    for k, v in parse_style(s):
        d[k] = v  # last wins, like draw.io
    return d


def style_set(s, changes):
    """Set / remove keys (value None removes) keeping order; returns a new style string."""
    items = parse_style(s)
    for k, v in changes.items():
        idx = [i for i, (kk, _) in enumerate(items) if kk == k]
        if v is None:
            items = [it for it in items if it[0] != k]
            continue
        v = str(v)
        if idx:
            items[idx[0]] = (k, v)
            for i in reversed(idx[1:]):
                del items[i]
        else:
            items.append((k, v))
    return "".join(f"{k}={v};" if v is not None else f"{k};" for k, v in items)


def shape_of(sd):
    if "shape" in sd:
        return sd["shape"]
    for tok in ("rhombus", "ellipse", "text", "swimlane", "triangle", "line"):
        if tok in sd:
            return tok
    return "rect"


def classify(style, is_edge):
    """Name of the best matching house style, '+new' when the orange marker is set."""
    sd = style_dict(style)
    polygon = False
    if not is_edge:
        sd["_shape"] = shape_of(sd)
        if sd["_shape"] == "mxgraph.basic.polygon":  # polygon frames: classify by their other keys
            sd["_shape"], polygon = "rect", True
    is_new = not is_edge and sd.get("strokeColor") == "#d79b00" and sd.get("dashed") == "1"
    best, best_n = None, -1
    for name, spec in STYLES["edge" if is_edge else "vertex"].items():
        ok = True
        for k, v in spec["match"].items():
            if is_new and k in ("strokeColor", "dashed", "strokeWidth"):
                continue
            if sd.get(k) != v:
                ok = False
                break
        if ok and len(spec["match"]) > best_n:
            best, best_n = name, len(spec["match"])
    if best is None:
        return "custom" + (" (polygon)" if polygon else "")
    return best + ("+new" if is_new else "") + (" (polygon)" if polygon else "")


def resolve_style(spec, is_edge):
    """'decision', 'step+new', 'flow' or a raw style string -> style string."""
    if "=" in spec or ";" in spec:
        return spec if spec.endswith(";") else spec + ";"
    name, _, mark = spec.partition("+")
    table = STYLES["edge" if is_edge else "vertex"]
    if name not in table:
        die(f"unknown {'edge' if is_edge else 'vertex'} style '{name}'. Known: {', '.join(table)}")
    s = table[name]["style"]
    if mark:
        if mark not in STYLES["markers"]:
            die(f"unknown marker '+{mark}'")
        s = style_set(s, style_dict(STYLES["markers"][mark]))
    return s


def default_size(spec):
    name = spec.partition("+")[0]
    st = STYLES["vertex"].get(name)
    return (st["w"], st["h"]) if st else (200, 60)


def plain(label, limit=80):
    t = re.sub(r"<br\s*/?>|<hr\s*/?>|</(div|p|tr|li)>", " / ", label or "", flags=re.I)
    t = unescape(re.sub(r"<[^>]+>", "", t))
    t = re.sub(r"(\s*/\s*)+", " / ", t)
    t = re.sub(r"\s+", " ", t).strip(" /")
    return t if limit is None or len(t) <= limit else t[: limit - 1] + "…"


def num(v):
    v = float(v)
    return str(int(v)) if v == int(v) else f"{v:.2f}".rstrip("0").rstrip(".")


SIDES = {"top": (0.5, 0), "bottom": (0.5, 1), "left": (0, 0.5), "right": (1, 0.5),
         "top-left": (0, 0), "top-right": (1, 0), "bottom-left": (0, 1), "bottom-right": (1, 1)}


def side_xy(v):
    if isinstance(v, str):
        if v not in SIDES:
            die(f"unknown side '{v}', use one of {', '.join(SIDES)} or [x, y] (0..1)")
        return SIDES[v]
    return float(v[0]), float(v[1])


def side_name(x, y):
    for k, (sx, sy) in SIDES.items():
        if abs(sx - x) < 1e-6 and abs(sy - y) < 1e-6:
            return k
    return f"{num(x)},{num(y)}"


# --------------------------------------------------------------------------- model

class Cell:
    def __init__(self, el, wrapper=None):
        self.el, self.wrapper = el, wrapper
        holder = wrapper if wrapper is not None else el
        self.id = holder.get("id")
        self.parent = el.get("parent")
        self.vertex = el.get("vertex") == "1"
        self.edge = el.get("edge") == "1"
        self.source, self.target = el.get("source"), el.get("target")
        self.style = el.get("style") or ""
        self.geo = el.find("mxGeometry")

    @property
    def node(self):  # the element that sits in <root>
        return self.wrapper if self.wrapper is not None else self.el

    @property
    def label(self):
        if self.wrapper is not None:
            return self.wrapper.get("label") or ""
        return self.el.get("value") or ""

    def set_label(self, html):
        if self.wrapper is not None:
            self.wrapper.set("label", html)
        else:
            self.el.set("value", html)

    def rel(self):
        g = self.geo
        if g is None:
            return None
        return tuple(float(g.get(k, 0)) for k in ("x", "y", "width", "height"))

    def points(self):
        if self.geo is None:
            return []
        arr = self.geo.find("Array[@as='points']")
        return [(float(p.get("x", 0)), float(p.get("y", 0))) for p in arr] if arr is not None else []


class Page:
    def __init__(self, doc, diagram, index):
        self.doc, self.diagram, self.index = doc, diagram, index
        self.id, self.name = diagram.get("id"), diagram.get("name")
        self.compressed = False
        model = diagram.find("mxGraphModel")
        if model is None and (diagram.text or "").strip():
            raw = zlib.decompress(base64.b64decode(diagram.text.strip()), -15)
            model = etree.fromstring(urllib.parse.unquote(raw.decode()).encode(), PARSER)
            self.compressed = True
        self.model = model
        self.root = model.find("root") if model is not None else None
        self.reload()

    def reload(self):
        self.cells, self.order = {}, []
        if self.root is None:
            return
        for child in self.root:
            if not isinstance(child.tag, str):
                continue
            if child.tag == "mxCell":
                c = Cell(child)
            else:
                inner = child.find("mxCell")
                if inner is None:
                    continue
                c = Cell(inner, child)
            self.order.append(c)
            if c.id is not None:
                self.cells.setdefault(c.id, c)

    def layers(self):
        """Layer cells (children of the root cell '0'); usually just '1'."""
        root_ids = {c.id for c in self.order if c.parent is None}
        return {c.id for c in self.order if c.parent in root_ids and not c.vertex and not c.edge}

    def abs_box(self, c, _depth=0):
        """Absolute (x, y, w, h) of a vertex; None for edges / cells without geometry."""
        r = c.rel()
        if r is None or not c.vertex or _depth > 20:
            return None
        x, y, w, h = r
        p = self.cells.get(c.parent)
        if p is not None and p.vertex:
            pb = self.abs_box(p, _depth + 1)
            if pb:
                x, y = x + pb[0], y + pb[1]
        elif p is not None and p.edge:
            return None  # edge label child; position only known after rendering
        return (x, y, w, h)

    def parent_origin(self, parent_id):
        p = self.cells.get(parent_id)
        if p is not None and p.vertex:
            b = self.abs_box(p)
            return (b[0], b[1]) if b else (0, 0)
        return (0, 0)

    def bbox(self):
        boxes = [self.abs_box(c) for c in self.order if c.vertex]
        boxes = [b for b in boxes if b]
        for c in self.order:
            if c.edge:
                boxes += [(x, y, 0, 0) for x, y in c.points()]
        if not boxes:
            return (0, 0, 0, 0)
        x0 = min(b[0] for b in boxes); y0 = min(b[1] for b in boxes)
        x1 = max(b[0] + b[2] for b in boxes); y1 = max(b[1] + b[3] for b in boxes)
        return (x0, y0, x1 - x0, y1 - y0)


class Doc:
    def __init__(self, path):
        self.path = Path(path)
        if not self.path.exists():
            die(f"file not found: {path}")
        self.raw = self.path.read_bytes()
        self.sha = hashlib.sha256(self.raw).hexdigest()
        try:
            self.tree = etree.fromstring(self.raw, PARSER)
        except etree.XMLSyntaxError as e:
            die(f"XML does not parse: {e}", 1)
        if self.tree.tag != "mxfile":
            die("not a draw.io file (root element is not <mxfile>)")
        self.pages = [Page(self, d, i + 1) for i, d in enumerate(self.tree.findall("diagram"))]

    def page(self, sel):
        if sel is None:
            if len(self.pages) == 1:
                return self.pages[0]
            die("this file has several pages, pass -p PAGE (name, id or 1-based index)")
        for p in self.pages:
            if sel == p.name:
                return p
        if str(sel).isdigit() and 1 <= int(sel) <= len(self.pages):  # numbers = position, never id
            return self.pages[int(sel) - 1]
        for p in self.pages:
            if sel == p.id:
                return p
        hits = [p for p in self.pages if sel.lower() in (p.name or "").lower()]
        if len(hits) == 1:
            return hits[0]
        die(f"page '{sel}' not found or ambiguous. Pages: " + "; ".join(f"{p.index}={p.name}" for p in self.pages))


# --------------------------------------------------------------------------- pretty XML editing

def _depth(el):
    n = 0
    while el.getparent() is not None:
        n += 1
        el = el.getparent()
    return n


def insert_child(parent, idx, new):
    """Insert keeping the file's 4-space pretty printing (mxfile = level 0)."""
    d = _depth(parent)
    child_ind, close_ind = "\n" + "    " * (d + 1), "\n" + "    " * d
    if len(parent) == 0:
        parent.text, new.tail = child_ind, close_ind
    elif idx >= len(parent):
        parent[-1].tail, new.tail = child_ind, close_ind
    elif idx == 0:
        parent.text, new.tail = child_ind, child_ind
    else:
        parent[idx - 1].tail, new.tail = child_ind, child_ind
    parent.insert(idx, new)
    etree.indent(new, space="    ", level=d + 1)


def remove_child(el):
    parent = el.getparent()
    idx = parent.index(el)
    if idx == len(parent) - 1:
        if idx > 0:
            parent[idx - 1].tail = el.tail
        else:
            parent.text = None
    parent.remove(el)


def make_el(tag, attrs, first=("id",), last=("as",)):
    """Attribute order like the draw.io VS Code extension: id first, as last, rest sorted."""
    el = etree.Element(tag)
    keys = [k for k in first if k in attrs]
    keys += sorted(k for k in attrs if k not in first and k not in last)
    keys += [k for k in last if k in attrs]
    for k in keys:
        if attrs[k] is not None:
            el.set(k, str(attrs[k]))
    return el


def set_points(geo, pts):
    arr = geo.find("Array[@as='points']")
    if arr is not None:
        remove_child(arr)
    if pts:
        arr = make_el("Array", {"as": "points"})
        for x, y in pts:
            arr.append(make_el("mxPoint", {"x": num(x), "y": num(y)}))
        insert_child(geo, len(geo), arr)


def geometry_vertex(x, y, w, h):
    return make_el("mxGeometry", {"x": num(x), "y": num(y), "width": num(w), "height": num(h), "as": "geometry"})


# --------------------------------------------------------------------------- pages / inspect / styles

def cmd_pages(a):
    doc = Doc(a.file)
    print(f"{doc.path} - {len(doc.pages)} pages, {len(doc.raw) // 1024} KB")
    for p in doc.pages:
        x, y, w, h = p.bbox()
        flag = " (compressed)" if p.compressed else ""
        print(f"{p.index:>3}  {p.name}  [id {p.id}]  {len(p.order)} cells  "
              f"bbox x {num(x)}..{num(x + w)} y {num(y)}..{num(y + h)}{flag}")


def in_region(box, region):
    if region is None or box is None:
        return region is None
    x, y, w, h = box
    rx, ry, rw, rh = region
    return x < rx + rw and x + w > rx and y < ry + rh and y + h > ry


def parse_region(s):
    if not s:
        return None
    try:
        v = [float(t) for t in s.split(",")]
        assert len(v) == 4
        return tuple(v)
    except Exception:
        die("--region must be x,y,w,h")


def cmd_inspect(a):
    doc = Doc(a.file)
    p = doc.page(a.page)
    region = parse_region(a.region)
    x, y, w, h = p.bbox()
    print(f'Page {p.index} "{p.name}" [id {p.id}] {len(p.order)} cells; '
          f"content bbox x {num(x)}..{num(x + w)}, y {num(y)}..{num(y + h)}")
    want = lambda c: (not a.ids or (c.id or "").startswith(a.ids))
    limit = None if a.full else 70

    if a.flow:
        print_flow(p, a.flow, a.depth, limit or 60)
        return

    if a.raw:
        for cid in a.raw.split(","):
            c = p.cells.get(cid)
            if c is None:
                print(f"-- {cid}: not found")
                continue
            print(etree.tostring(c.node, encoding="unicode", with_tail=False))
        return

    verts, edges = [], []
    for c in p.order:
        if c.vertex and want(c):
            b = p.abs_box(c)
            if region and not in_region(b, region):
                continue
            verts.append((c, b))
    vert_ids = {c.id for c, _ in verts}
    for c in p.order:
        if c.edge and want(c):
            pts = c.points()
            if region and not (c.source in vert_ids or c.target in vert_ids
                               or any(in_region((px, py, 0, 0), region) for px, py in pts)):
                continue
            edges.append(c)

    print(f"\nVERTICES ({len(verts)})  id | style | x,y wxh (absolute) | parent | label")
    for c, b in verts:
        st = c.style if a.raw_style else classify(c.style, False)
        box = f"{num(b[0])},{num(b[1])} {num(b[2])}x{num(b[3])}" if b else "(edge label)"
        par = "" if c.parent in p.layers() else f"in {c.parent}"
        wrap = " <object>" if c.wrapper is not None else ""
        print(f"  {c.id} | {st} | {box} | {par} | {plain(c.label, limit)}{wrap}")

    print(f"\nEDGES ({len(edges)})  id | style | source -> target | exit/entry | waypoints | label")
    for c in edges:
        sd = style_dict(c.style)
        st = c.style if a.raw_style else classify(c.style, True)
        ex = side_name(float(sd["exitX"]), float(sd["exitY"])) if "exitX" in sd and "exitY" in sd else "auto"
        en = side_name(float(sd["entryX"]), float(sd["entryY"])) if "entryX" in sd and "entryY" in sd else "auto"
        pts = " ".join(f"({num(px)},{num(py)})" for px, py in c.points()) or "-"
        print(f"  {c.id} | {st} | {c.source} -> {c.target} | {ex}/{en} | {pts} | {plain(c.label, limit)}")

    if a.free:
        print_free_space(doc, p, region, a)


def print_flow(p, start, depth, limit):
    """Decision tree along flow edges (arrows), e.g. to compare a plan page with the code."""
    out_edges, has_in = {}, set()
    for c in p.order:
        if not c.edge or not c.source or not c.target:
            continue
        sd = style_dict(c.style)
        if sd.get("endArrow") == "none":
            continue  # audit links, note associations
        out_edges.setdefault(c.source, []).append(c)
        has_in.add(c.target)
    if start == "auto":
        roots = [c.id for c in p.order if c.vertex and c.id in out_edges and c.id not in has_in
                 and "legend" not in c.id.lower()
                 and not (shape_of(style_dict(c.style)) == "text" and not plain(c.label, None))]
        if not roots:
            die("no node without incoming arrows - pass a start id: --flow <id>")
    else:
        roots = start.split(",")
        for r in roots:
            if r not in p.cells:
                die(f"cell '{r}' not found")

    def name(cid):
        c = p.cells[cid]
        kind = classify(c.style, False).split(" ")[0]
        return f"{plain(c.label, limit) or '(no label)'}  [{kind} {cid}]"

    seen = set()

    def walk(cid, prefix, lvl):
        edges = out_edges.get(cid, [])
        for i, e in enumerate(edges):
            last = i == len(edges) - 1
            branch = "└─ " if last else "├─ "
            lab = plain(e.label, 40)
            tgt = e.target
            head = f"{prefix}{branch}{(lab + ' → ') if lab else '→ '}"
            if tgt in seen:
                print(f"{head}↺ {plain(p.cells[tgt].label, limit)}  [{tgt}]")
                continue
            print(head + name(tgt))
            seen.add(tgt)
            if lvl + 1 >= depth:
                if out_edges.get(tgt):
                    print(f"{prefix}{'   ' if last else '│  '}└─ … (--depth)")
                continue
            walk(tgt, prefix + ("   " if last else "│  "), lvl + 1)

    for r in roots:
        print(name(r))
        seen.add(r)
        walk(r, "", 0)
        print()


def styles_text():
    lines = ["VERTEX STYLES (default size)"]
    for k, v in STYLES["vertex"].items():
        lines.append(f"  {k:<15} {v['w']}x{v['h']:<5} {v['use']}")
    lines.append("  <name>+new      adds the orange dashed marker (new / changed / not decided)")
    lines.append("EDGE STYLES")
    for k, v in STYLES["edge"].items():
        lines.append(f"  {k:<15} {v['use']}")
    return "\n".join(lines)


def cmd_styles(a):
    print(styles_text())


# --------------------------------------------------------------------------- validate

def validate_page(p):
    errors, warns = [], []
    seen = {}
    for c in p.order:
        if c.id is None:
            errors.append("cell without id: " + etree.tostring(c.node, encoding="unicode")[:120])
            continue
        if c.id in seen:
            errors.append(f"duplicate id {c.id}")
        seen[c.id] = c
    for c in p.order:
        if c.parent is not None and c.parent not in seen:
            errors.append(f"{c.id}: parent '{c.parent}' does not exist")
        if c.edge:
            for end in ("source", "target"):
                ref = getattr(c, end)
                if ref is not None and ref not in seen:
                    errors.append(f"{c.id}: {end} '{ref}' does not exist")
                if ref is None and (c.geo is None or c.geo.find(f"mxPoint[@as='{end}Point']") is None):
                    warns.append(f"{c.id}: no {end} and no {end}Point (dangling edge)")
        if c.vertex:
            if c.geo is None:
                errors.append(f"{c.id}: vertex without mxGeometry")
            else:
                for k in ("x", "y", "width", "height"):
                    v = c.geo.get(k)
                    if v is not None:
                        try:
                            float(v)
                        except ValueError:
                            errors.append(f"{c.id}: geometry {k}='{v}' is not a number")
    if (p.name or "").startswith("Plan |"):
        bad = [c.id for c in p.order if c.id not in ("0", "1") and not c.id.startswith(p.id + "-")
               and c.id not in p.layers()]
        if bad:
            warns.append(f"{len(bad)} cell id(s) without the page prefix '{p.id}-': {', '.join(bad[:8])}"
                         + (" …" if len(bad) > 8 else ""))
    return errors, warns


def cmd_validate(a):
    doc = Doc(a.file)
    pages = [doc.page(a.page)] if a.page else doc.pages
    total_e = 0
    ids = {}
    for p in doc.pages:
        if p.id in ids:
            print(f"ERROR duplicate page id {p.id}")
            total_e += 1
        ids[p.id] = p
    for p in pages:
        e, w = validate_page(p)
        total_e += len(e)
        if e or w:
            print(f"== {p.index} {p.name}")
            for m in e:
                print(f"  ERROR {m}")
            for m in w:
                print(f"  warn  {m}")
    print(f"validate: {'OK' if not total_e else f'{total_e} error(s)'} ({len(pages)} page(s) checked)")
    sys.exit(1 if total_e else 0)


# --------------------------------------------------------------------------- apply

def edge_geometry(op):
    attrs = {"relative": "1", "as": "geometry"}
    if op.get("labelPos") is not None:
        attrs["x"] = num(op["labelPos"])
    if op.get("labelShift") is not None:
        attrs["y"] = num(op["labelShift"])
    geo = make_el("mxGeometry", attrs, first=())
    return geo


FN_LINE_RE = re.compile(r'^<font style="font-size:10px"[^>]*><b>ƒ.*?</font>(<br>)?', re.S)


def file_color(op):
    if op.get("color"):
        return op["color"]
    if "file" not in op:
        die(f"op {op.get('id', '')}: 'fn' needs 'file' (or 'color')")
    col = STYLES.get("files", {}).get(op["file"])
    if not col:
        die(f"no colour for file '{op['file']}'. Known: {', '.join(STYLES.get('files', {}))}. "
            "Add it to styles.json 'files' (keeps colours equal on all pages) or pass 'color'.")
    return col


def is_fn_frame(style):
    return style_dict(style).get("dashPattern") == "1 3"


def apply_fn(op, style, label):
    """'fn' shortcut: frame title 'ƒ name() · file' (+ desc) or a 10 px 'ƒ name()' first line on a shape."""
    col = file_color(op)
    arrow = "→ " if op.get("fnCall") else ""
    where = f" · {op['file']}" if op.get("file") else ""
    if is_fn_frame(style):
        style = style_set(style, {"strokeColor": col, "fontColor": col})
        desc = op.get("desc")
        if desc is None and label and "<br>" in label:  # keep the existing second line
            desc_html = label.split("<br>", 1)[1]
        else:
            desc_html = f"<span style='font-weight:normal'>{desc}</span>" if desc else ""
        label = f"ƒ {arrow}{op['fn']}{where}" + (f"<br>{desc_html}" if desc_html else "")
    else:
        line = f'<font style="font-size:10px" color="{col}"><b>ƒ {arrow}{op["fn"]}</b>{where}</font>'
        rest = FN_LINE_RE.sub("", label or "")
        label = line + (f"<br>{rest}" if rest else "")
    return style, label


def polygon_geometry(pts):
    """Absolute corner points -> (x, y, w, h, polyCoords) clockwise from the top-left corner."""
    if len(pts) < 3:
        die("polygon needs at least 3 points")
    pts = [(float(x), float(y)) for x, y in pts]
    if sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1] for i in range(len(pts))) < 0:
        pts.reverse()  # screen coordinates: positive area = clockwise
    start = min(range(len(pts)), key=lambda i: (pts[i][0] + pts[i][1], pts[i][1]))
    pts = pts[start:] + pts[:start]
    x0, y0 = min(p[0] for p in pts), min(p[1] for p in pts)
    w, h = max(p[0] for p in pts) - x0, max(p[1] for p in pts) - y0
    if w <= 0 or h <= 0:
        die("polygon points are on one line")
    r = lambda v: int(v) if float(v).is_integer() else round(v, 4)
    coords = json.dumps([[r((px - x0) / w), r((py - y0) / h)] for px, py in pts], separators=(",", ":"))
    return x0, y0, w, h, coords


def polygon_style(style, coords):
    return style_set(style, {"shape": "mxgraph.basic.polygon", "polyCoords": coords, "polyline": "0"})


def set_abs_box(p, c, x, y, w, h):
    """Set a vertex's absolute box; children of a container keep their absolute position."""
    old = p.abs_box(c)
    ox, oy = p.parent_origin(c.parent)
    c.geo.set("x", num(x - ox)); c.geo.set("y", num(y - oy))
    c.geo.set("width", num(w)); c.geo.set("height", num(h))
    if old and (old[0], old[1]) != (x, y):
        for ch in p.order:
            if ch.parent == c.id and ch.vertex and ch.geo is not None and ch.geo.get("relative") != "1":
                ch.geo.set("x", num(float(ch.geo.get("x", 0)) + old[0] - x))
                ch.geo.set("y", num(float(ch.geo.get("y", 0)) + old[1] - y))


def content_bbox(p, ids):
    boxes = []
    for cid in ids:
        c = p.cells.get(cid)
        if c is None:
            die(f"cell '{cid}' not found on page '{p.name}'")
        if c.vertex and p.abs_box(c):
            boxes.append(p.abs_box(c))
        elif c.edge:
            boxes += [(x, y, 0, 0) for x, y in c.points()]
    if not boxes:
        die("no cells with a position given")
    x0 = min(b[0] for b in boxes); y0 = min(b[1] for b in boxes)
    return x0, y0, max(b[0] + b[2] for b in boxes) - x0, max(b[1] + b[3] for b in boxes) - y0


def title_room(style, label):
    """Height a frame title needs above the content (lines x line height + spacing)."""
    if not plain(label, None):
        return 0
    fs = float(style_dict(style).get("fontSize", 12))
    lines = 1 + len(re.findall(r"<br\s*/?>", label or "", flags=re.I))
    return math.ceil(lines * fs * 1.25 + 6)


def fit_frame_box(p, ids, style, label, pad):
    x, y, w, h = content_bbox(p, ids)
    top = pad + title_room(style, label)
    snap = lambda v: math.floor(v / 10) * 10
    fx, fy = snap(x - pad), snap(y - top)
    return fx, fy, math.ceil((x + w + pad - fx) / 10) * 10, math.ceil((y + h + pad - fy) / 10) * 10


def is_frame(c):
    sd = style_dict(c.style)
    return c.vertex and (shape_of(sd) == "swimlane" or sd.get("fillColor") in ("none", "#fafafa") or sd.get("container") == "1")


def spread_op(p, op, layer):
    """Scale the positions of top-level cells in a region / id list around an origin.

    Shapes keep their size (centres are scaled); frames are refitted to their scaled content
    (rectangles) or scaled as a whole (polygons, empty frames); waypoints of edges inside the
    selection are scaled; with pushBelow, everything below the selection moves down by the growth.
    """
    fx = float(op.get("fx", op.get("factor", 1))); fy = float(op.get("fy", op.get("factor", 1)))
    top = [c for c in p.order if c.vertex and c.parent == layer and p.abs_box(c)]
    if op.get("ids"):
        sel = [p.cells[i] for i in op["ids"] if i in p.cells]
        missing = [i for i in op["ids"] if i not in p.cells]
        if missing:
            die(f"spread: unknown ids {', '.join(missing)}")
    elif op.get("region"):
        sel = [c for c in top if contains(tuple(op["region"]), p.abs_box(c), tol=0)]
    else:
        die("spread needs 'ids' or 'region' [x, y, w, h]")
    if not sel:
        die("spread: nothing selected")
    sel_ids = {c.id for c in sel}
    boxes = {c.id: p.abs_box(c) for c in sel}
    x0 = min(b[0] for b in boxes.values()); y0 = min(b[1] for b in boxes.values())
    x1 = max(b[0] + b[2] for b in boxes.values()); y1 = max(b[1] + b[3] for b in boxes.values())
    ox, oy = op.get("origin", (x0, y0))
    sc = lambda x, y: (ox + (x - ox) * fx, oy + (y - oy) * fy)
    snap = lambda v: round(v / 10) * 10

    frames = [c for c in sel if is_frame(c)]
    shapes = [c for c in sel if c not in frames]
    content = {f.id: [c.id for c in sel if c.id != f.id and contains(boxes[f.id], boxes[c.id], tol=1)] for f in frames}
    for c in shapes:
        bx, by, bw, bh = boxes[c.id]
        cx, cy = sc(bx + bw / 2, by + bh / 2)
        set_abs_box(p, c, snap(cx - bw / 2), snap(cy - bh / 2), bw, bh)
    refit, scaled = [], []
    for f in sorted(frames, key=lambda f: boxes[f.id][2] * boxes[f.id][3]):  # inner frames first
        polygon = cell_polygon(f, (0, 0, 1, 1)) is not None
        if content[f.id] and not polygon and op.get("frames", "refit") == "refit":
            set_abs_box(p, f, *fit_frame_box(p, content[f.id], f.style, f.label, op.get("pad", 40)))
            refit.append(f.id)
        else:
            bx, by, bw, bh = boxes[f.id]
            nx, ny = sc(bx, by)
            set_abs_box(p, f, snap(nx), snap(ny), snap(bw * fx), snap(bh * fy))
            scaled.append(f.id)
    inside = lambda cid: cid in sel_ids or any(cid in content[f] for f in content)
    loose = 0
    for c in p.order:
        if c.edge and c.points():
            if inside(c.source) and inside(c.target):
                set_points(c.geo, [sc(x, y) for x, y in c.points()])
            elif inside(c.source) or inside(c.target):
                loose += 1
    p.reload()
    nb = [p.abs_box(p.cells[i]) for i in sel_ids]
    growth = max(b[1] + b[3] for b in nb) - y1
    log = [f"~ spread {len(sel)} cell(s) x{fx:g}/{fy:g} around {num(ox)},{num(oy)}; frames refit: {len(refit)}, scaled: {len(scaled)}"]
    if op.get("pushBelow") and growth > 0:
        dy = math.ceil(growth / 10) * 10
        pushed = 0
        for c in top:
            b = p.abs_box(c)
            if c.id in sel_ids:
                continue
            if b[1] >= y1 - 1:
                set_abs_box(p, c, b[0], b[1] + dy, b[2], b[3]); pushed += 1
            elif b[1] < y0 and b[1] + b[3] > y1 - 1 and is_frame(c):  # frame around the region grows
                set_abs_box(p, c, b[0], b[1], b[2], b[3] + dy)
        for c in p.order:
            if c.edge and c.points() and not (inside(c.source) and inside(c.target)):
                set_points(c.geo, [(x, y + dy if y >= y1 - 1 else y) for x, y in c.points()])
        log.append(f"  pushed {pushed} cell(s) below y={num(y1)} down by {dy}")
    grow_x = max(b[0] + b[2] for b in nb) - x1
    if op.get("pushRight") and grow_x > 0:
        dx = math.ceil(grow_x / 10) * 10
        pushed = 0
        for c in top:
            b = p.abs_box(c)
            if c.id in sel_ids:
                continue
            if b[0] >= x1 - 1:
                set_abs_box(p, c, b[0] + dx, b[1], b[2], b[3]); pushed += 1
            elif b[0] < x0 and b[0] + b[2] > x1 - 1 and is_frame(c):  # frame around the region grows
                set_abs_box(p, c, b[0], b[1], b[2] + dx, b[3])
        for c in p.order:
            if c.edge and c.points() and not (inside(c.source) and inside(c.target)):
                set_points(c.geo, [(x + dx if x >= x1 - 1 else x, y) for x, y in c.points()])
        log.append(f"  pushed {pushed} cell(s) right of x={num(x1)} by {dx}")
    if loose:
        log.append(f"  note: {loose} edge(s) with waypoints leave the selection - check their routes")
    log.append("  next: lint --since <backup printed below> to see what the spread caused")
    return log


def apply_ops(p, ops):
    log = []
    layer = sorted(p.layers())[0] if p.layers() else "1"

    def need(op, *keys):
        for k in keys:
            if k not in op:
                die(f"op {op.get('op')} {op.get('id', '')}: missing '{k}'")

    def get(cid):
        c = p.cells.get(cid)
        if c is None:
            die(f"cell '{cid}' not found on page '{p.name}'")
        return c

    def insert_pos(op):
        z = op.get("z", "front")
        if op.get("before"):
            return p.root.index(get(op["before"]).node)
        if z == "back":
            ids = [c.id for c in p.order]
            return p.root.index(p.cells[layer].node) + 1 if layer in ids else len(p.root)
        return len(p.root)

    def set_side(style, prefix, v):
        if v is None:
            return style_set(style, {f"{prefix}X": None, f"{prefix}Y": None, f"{prefix}Dx": None, f"{prefix}Dy": None})
        sx, sy = side_xy(v)
        return style_set(style, {f"{prefix}X": num(sx), f"{prefix}Y": num(sy), f"{prefix}Dx": "0", f"{prefix}Dy": "0"})

    for op in ops:
        kind = op.get("op")
        if kind == "add-node":
            need(op, "id", "style")
            if op["id"] in p.cells:
                die(f"id '{op['id']}' already exists")
            style = resolve_style(op["style"], False)
            if op.get("set"):
                style = style_set(style, op["set"])
            label = (op.get("label") or "").replace("\n", "<br>")
            if op.get("fn"):
                style, label = apply_fn(op, style, label)
            dw, dh = default_size(op["style"])
            x, y, w, h = op.get("x"), op.get("y"), op.get("w", dw), op.get("h", dh)
            if op.get("polygon"):
                x, y, w, h, coords = polygon_geometry(op["polygon"])
                style = polygon_style(style, coords)
            if op.get("fit"):
                x, y, w, h = fit_frame_box(p, op["fit"], style, label, op.get("pad", 40))
            if x is None or y is None:
                die(f"add-node {op['id']}: needs x/y, 'polygon' or 'fit'")
            parent = op.get("parent", layer)
            ox, oy = (0, 0) if op.get("relative") else p.parent_origin(parent)
            el = make_el("mxCell", {"id": op["id"], "parent": parent, "style": style, "value": label, "vertex": "1"})
            el.append(geometry_vertex(x - ox, y - oy, w, h))
            insert_child(p.root, insert_pos(op), el)
            log.append(f"+ node {op['id']}" + (f" at {num(x)},{num(y)} {num(w)}x{num(h)}" if op.get("fit") or op.get("polygon") else ""))
        elif kind == "add-edge":
            need(op, "id", "source", "target")
            if op["id"] in p.cells:
                die(f"id '{op['id']}' already exists")
            get(op["source"]); get(op["target"])
            style = resolve_style(op.get("style", "flow"), True)
            if op.get("exit"):
                style = set_side(style, "exit", op["exit"])
            if op.get("entry"):
                style = set_side(style, "entry", op["entry"])
            if op.get("set"):
                style = style_set(style, op["set"])
            el = make_el("mxCell", {"id": op["id"], "edge": "1", "parent": op.get("parent", layer),
                                    "source": op["source"], "target": op["target"], "style": style,
                                    "value": (op.get("label") or "").replace("\n", "<br>")})
            geo = edge_geometry(op)
            el.append(geo)
            insert_child(p.root, insert_pos(op), el)
            if op.get("points"):
                set_points(geo, op["points"])
            log.append(f"+ edge {op['id']} {op['source']} -> {op['target']}")
        elif kind == "update":
            need(op, "id")
            c = get(op["id"])
            style = c.style
            if "style" in op:
                style = resolve_style(op["style"], c.edge)
            if op.get("set"):
                style = style_set(style, op["set"])
            if "exit" in op:
                style = set_side(style, "exit", op["exit"])
            if "entry" in op:
                style = set_side(style, "entry", op["entry"])
            label = (op["label"] or "").replace("\n", "<br>") if "label" in op else c.label
            if op.get("fn"):
                style, label = apply_fn(op, style, label)
            if op.get("polygon"):
                px_, py_, pw_, ph_, coords = polygon_geometry(op["polygon"])
                style = polygon_style(style, coords)
                op = {**op, "x": px_, "y": py_, "w": pw_, "h": ph_}
            if style != c.style:
                c.el.set("style", style)
            if label != c.label:
                c.set_label(label)
            for end in ("source", "target"):
                if end in op:
                    get(op[end])
                    c.el.set(end, op[end])
            if c.geo is None and (c.vertex or c.edge):
                c.geo = edge_geometry({}) if c.edge else geometry_vertex(0, 0, 100, 40)
                insert_child(c.el, len(c.el), c.geo)
            if c.vertex:
                ox, oy = p.parent_origin(c.parent)
                for key, attr, off in (("x", "x", ox), ("y", "y", oy), ("w", "width", 0), ("h", "height", 0)):
                    if key in op:
                        c.geo.set(attr, num(op[key] - off))
                if "dx" in op:
                    c.geo.set("x", num(float(c.geo.get("x", 0)) + op["dx"]))
                if "dy" in op:
                    c.geo.set("y", num(float(c.geo.get("y", 0)) + op["dy"]))
            if c.edge:
                if "points" in op:
                    set_points(c.geo, op["points"] or [])
                if "labelPos" in op:
                    c.geo.set("x", num(op["labelPos"])) if op["labelPos"] is not None else c.geo.attrib.pop("x", None)
                if "labelShift" in op:
                    c.geo.set("y", num(op["labelShift"])) if op["labelShift"] is not None else c.geo.attrib.pop("y", None)
            log.append(f"~ {op['id']}")
        elif kind == "move":
            need(op, "ids")
            dx, dy = op.get("dx", 0), op.get("dy", 0)
            moved = set()
            for cid in op["ids"]:
                c = get(cid)
                if c.vertex and c.geo is not None:
                    c.geo.set("x", num(float(c.geo.get("x", 0)) + dx))
                    c.geo.set("y", num(float(c.geo.get("y", 0)) + dy))
                    moved.add(cid)
                elif c.edge:
                    set_points(c.geo, [(x + dx, y + dy) for x, y in c.points()])
                    # free ends (lifelines, messages without source/target) move with the edge
                    for pt in c.geo.findall("mxPoint"):
                        if pt.get("as") in ("sourcePoint", "targetPoint"):
                            pt.set("x", num(float(pt.get("x", 0)) + dx))
                            pt.set("y", num(float(pt.get("y", 0)) + dy))
            if op.get("withEdges", True):
                for c in p.order:
                    if c.edge and c.id not in op["ids"] and c.source in moved and c.target in moved and c.points():
                        set_points(c.geo, [(x + dx, y + dy) for x, y in c.points()])
            log.append(f"> moved {len(op['ids'])} cell(s) by {num(dx)},{num(dy)}")
        elif kind == "fit-frame":
            need(op, "id", "cells")
            c = get(op["id"])
            x, y, w, h = fit_frame_box(p, op["cells"], c.style, c.label, op.get("pad", 40))
            set_abs_box(p, c, x, y, w, h)
            note = " (polygon: outline scaled with the box - check it)" if cell_polygon(c, (0, 0, 1, 1)) else ""
            log.append(f"~ fit {op['id']} to {len(op['cells'])} cell(s): {num(x)},{num(y)} {num(w)}x{num(h)}{note}")
        elif kind == "spread":
            log += spread_op(p, op, layer)
        elif kind == "delete":
            ids = op.get("ids") or [op.get("id")]
            todo = set()
            for cid in ids:
                get(cid)
                todo.add(cid)
            changed = True
            while changed:  # children and connected edges
                changed = False
                for c in p.order:
                    if c.id in todo:
                        continue
                    if c.parent in todo or (c.edge and (c.source in todo or c.target in todo)):
                        if c.edge and c.parent not in todo and not op.get("cascade", True):
                            die(f"{c.id} is connected to a deleted cell; set cascade=true or retarget it first")
                        todo.add(c.id)
                        changed = True
            for c in list(p.order):
                if c.id in todo:
                    remove_child(c.node)
            extra = sorted(todo - set(ids))
            log.append(f"- deleted {', '.join(ids)}" + (f" (+ connected/children: {', '.join(extra)})" if extra else ""))
        else:
            die(f"unknown op '{kind}'. Use add-node, add-edge, update, move, delete, fit-frame, spread")
        p.reload()
    return log


def page_span(text, page_id):
    m = re.search(r'<diagram\b[^>]*\bid="' + re.escape(page_id) + r'"', text)
    if not m:
        return None
    end = text.find("</diagram>", m.start())
    nxt = text.find("<diagram", m.end())
    if end < 0 or (0 <= nxt < end):
        return None
    return m.start(), end + len("</diagram>")


def backup(doc):
    d = CACHE / "backups"
    d.mkdir(parents=True, exist_ok=True)
    dst = d / f"{doc.path.stem}.{time.strftime('%Y%m%d-%H%M%S')}-{time.time_ns() % 1_000_000:06d}.drawio"
    dst.write_bytes(doc.raw)
    old = sorted(d.glob(f"{doc.path.stem}.*.drawio"))
    for f in old[:-30]:
        f.unlink()
    return dst


def write_doc(doc, new_text):
    cur = doc.path.read_bytes()
    if hashlib.sha256(cur).hexdigest() != doc.sha:
        die("the file changed on disk while the script ran (editor save?). Nothing written - re-run.", 1)
    tmp = doc.path.with_suffix(doc.path.suffix + ".tmp")
    tmp.write_text(new_text, encoding="utf-8")
    os.replace(tmp, doc.path)


def splice_page(doc, p):
    text = doc.raw.decode("utf-8")
    if p.compressed:
        # write the page uncompressed
        for ch in list(p.diagram):
            p.diagram.remove(ch)
        p.diagram.text = None
        insert_child(p.diagram, 0, p.model)
    span = page_span(text, p.id)
    new_page = etree.tostring(p.diagram, encoding="unicode", with_tail=False)
    if span is None:  # fall back to writing the whole file
        return etree.tostring(doc.tree, encoding="unicode")
    # Keep original bytes of lines that only differ in escaping (&#39; / &#x27; / &quot;...),
    # so untouched cells do not show up in the diff.
    original = {}
    for line in text[span[0]:span[1]].split("\n"):
        try:
            original.setdefault(_canon(line), line)
        except Exception:
            pass
    out = []
    for line in new_page.split("\n"):
        try:
            out.append(original.get(_canon(line), line))
        except Exception:
            out.append(line)
    return text[: span[0]] + "\n".join(out) + text[span[1]:]


def _canon(line):
    """Escaping-independent key of one XML line (attribute values unescaped)."""
    return re.sub(r"&(#x27|#39|apos);", "'", line).replace("&#34;", "&quot;").replace("&#x22;", "&quot;")


EDITOR_NOTE = ("If the file is open in VS Code: do not save from that tab unless it had no unsaved changes "
               "(it reloads automatically then). With unsaved changes VS Code reports a conflict - "
               "choose to load the file from disk.")


def cmd_apply(a):
    doc = Doc(a.file)
    p = doc.page(a.page)
    src = sys.stdin.read() if a.ops == "-" else Path(a.ops).read_text()
    data = json.loads(src)
    ops = data["ops"] if isinstance(data, dict) else data
    log = apply_ops(p, ops)
    errors, warns = validate_page(p)
    for m in log:
        print(m)
    if errors:
        for m in errors:
            print(f"ERROR {m}")
        die("validation failed, nothing written", 1)
    new_text = splice_page(doc, p)
    etree.fromstring(new_text.encode(), PARSER)  # must still parse
    if a.dry_run:
        print(f"dry run: {len(log)} op(s) OK, nothing written")
        return
    bk = backup(doc)
    write_doc(doc, new_text)
    print(f"written {doc.path} (page '{p.name}'); backup: {bk}")
    for m in warns:
        print(f"warn  {m}")
    if p.compressed:
        print("note: the page was compressed and is now stored uncompressed")
    print("next: lint + render this page. " + EDITOR_NOTE)


def cmd_add_page(a):
    doc = Doc(a.file)
    if any(p.id == a.id for p in doc.pages):
        die(f"page id '{a.id}' exists")
    if any(p.name == a.name for p in doc.pages):
        die(f"page name '{a.name}' exists")
    tmpl = next((p for p in doc.pages if p.model is not None), None)
    attrs = dict(tmpl.model.attrib) if tmpl else {"grid": "1", "gridSize": "10", "page": "1"}
    attrs.update({"pageWidth": str(a.width), "pageHeight": str(a.height), "dx": "1200", "dy": "800"})
    d = etree.Element("diagram", id=a.id, name=a.name)
    m = etree.SubElement(d, "mxGraphModel", attrs)
    r = etree.SubElement(m, "root")
    etree.SubElement(r, "mxCell", id="0")
    etree.SubElement(r, "mxCell", id="1", parent="0")
    etree.indent(d, space="    ", level=1)
    block = "    " + etree.tostring(d, encoding="unicode").rstrip() + "\n"
    text = doc.raw.decode("utf-8")
    if a.after:
        after = doc.page(a.after)
        span = page_span(text, after.id)
        if span is None:
            die("could not locate the page in the file text")
        pos = text.find("\n", span[1]) + 1
    else:
        pos = text.rfind("</mxfile>")
        # keep indentation of the closing tag
        pos = text.rfind("\n", 0, pos) + 1
    new_text = text[:pos] + block + text[pos:]
    etree.fromstring(new_text.encode(), PARSER)
    bk = backup(doc)
    write_doc(doc, new_text)
    print(f"added page '{a.name}' [id {a.id}]; backup: {bk}\n" + EDITOR_NOTE)


# --------------------------------------------------------------------------- page commands

def page_block(text, pid):
    """Whole lines of a page (indentation + trailing newline) in the file text."""
    span = page_span(text, pid)
    if span is None:
        die(f"could not locate page '{pid}' in the file text")
    s = text.rfind("\n", 0, span[0]) + 1
    e = text.find("\n", span[1])
    return s, (len(text) if e < 0 else e + 1)


def diagram_block(diagram):
    return "    " + etree.tostring(diagram, encoding="unicode", with_tail=False).strip() + "\n"


def page_insert_pos(text, after=None, before=None, first=False):
    if after:
        return page_block(text, after)[1]
    if before:
        return page_block(text, before)[0]
    if first:
        m = re.search(r"^[ \t]*<diagram\b", text, flags=re.M)
        if m:
            return m.start()
    end = text.rfind("</mxfile>")
    if end < 0:
        die("no </mxfile> in the target file")
    return text.rfind("\n", 0, end) + 1


def standalone_diagram(p, new_id=None, new_name=None):
    """Deep copy of a page as an uncompressed <diagram> element."""
    import copy
    d = etree.Element("diagram", id=new_id or p.id, name=new_name or p.name)
    d.append(copy.deepcopy(p.model))
    etree.indent(d, space="    ", level=1)
    return d


def reprefix(diagram, old, new):
    """Give every cell of a page the id prefix of a new page id; returns {old_id: new_id}."""
    root = diagram.find("mxGraphModel/root")
    holders = [el for el in root if isinstance(el.tag, str) and el.get("id") is not None]
    cell_of = lambda el: el if el.tag == "mxCell" else el.find("mxCell")
    root_ids = {el.get("id") for el in holders if cell_of(el) is not None and cell_of(el).get("parent") is None}
    keep = root_ids | {el.get("id") for el in holders if cell_of(el) is not None and cell_of(el).get("parent") in root_ids
                       and cell_of(el).get("vertex") != "1" and cell_of(el).get("edge") != "1"}
    mapping = {}
    for el in holders:
        i = el.get("id")
        if i in keep:
            continue
        mapping[i] = new + i[len(old):] if i.startswith(old + "-") else f"{new}-{i}"
    taken = set(keep)
    for i, n in list(mapping.items()):
        while n in taken:
            n += "-x"
        mapping[i] = n
        taken.add(n)
    for el in holders:
        if el.get("id") in mapping:
            el.set("id", mapping[el.get("id")])
    for cell in root.iter("mxCell"):
        for attr in ("parent", "source", "target"):
            if cell.get(attr) in mapping:
                cell.set(attr, mapping[cell.get(attr)])
    return mapping


def check_new_page(doc, pid, name):
    if any(p.id == pid for p in doc.pages):
        die(f"page id '{pid}' already exists in {doc.path.name}")
    if any(p.name == name for p in doc.pages):
        die(f"page name '{name}' already exists in {doc.path.name}")


def save(doc, new_text, what):
    etree.fromstring(new_text.encode(), PARSER)
    bk = backup(doc)
    write_doc(doc, new_text)
    print(f"{what}; backup: {bk}")


def cmd_page_dup(a):
    doc = Doc(a.file)
    p = doc.page(a.page)
    check_new_page(doc, a.id, a.name)
    d = standalone_diagram(p, a.id, a.name)
    mapping = {} if a.keep_ids else reprefix(d, p.id, a.id)
    text = doc.raw.decode("utf-8")
    pos = page_insert_pos(text, after=doc.page(a.after).id if a.after else p.id)
    save(doc, text[:pos] + diagram_block(d) + text[pos:],
         f"duplicated '{p.name}' as '{a.name}' [id {a.id}], {len(mapping)} cell id(s) re-prefixed")
    print(EDITOR_NOTE)


def cmd_page_rename(a):
    doc = Doc(a.file)
    p = doc.page(a.page)
    if not a.name and not a.id:
        die("pass --name and/or --id")
    new_name, new_id = a.name or p.name, a.id or p.id
    if new_id != p.id and any(q.id == new_id for q in doc.pages):
        die(f"page id '{new_id}' already exists")
    if new_name != p.name and any(q.name == new_name for q in doc.pages):
        die(f"page name '{new_name}' already exists")
    text = doc.raw.decode("utf-8")
    s, e = page_block(text, p.id)
    msg = [f"renamed '{p.name}' [id {p.id}] -> '{new_name}' [id {new_id}]"]
    if new_id != p.id and not a.keep_ids:
        d = standalone_diagram(p, new_id, new_name)
        mapping = reprefix(d, p.id, new_id)
        block = diagram_block(d)
        msg.append(f"{len(mapping)} cell id(s) re-prefixed")
    else:  # only touch the <diagram ...> tag
        block = text[s:e]
        tag_end = block.find(">") + 1
        tag = re.sub(r'\bid="[^"]*"', f'id="{escape_attr(new_id)}"', block[:tag_end], count=1)
        tag = re.sub(r'\bname="[^"]*"', f'name="{escape_attr(new_name)}"', tag, count=1)
        block = tag + block[tag_end:]
    new_text = text[:s] + block + text[e:]
    if new_id != p.id:  # links from other pages (data:page/id,OLD)
        n = new_text.count(f"data:page/id,{p.id}")
        new_text = new_text.replace(f"data:page/id,{p.id}", f"data:page/id,{new_id}")
        if n:
            msg.append(f"{n} page link(s) updated")
    save(doc, new_text, ", ".join(msg))
    print(EDITOR_NOTE)


def escape_attr(v):
    return v.replace("&", "&amp;").replace('"', "&quot;").replace("<", "&lt;").replace(">", "&gt;")


def cmd_page_delete(a):
    doc = Doc(a.file)
    p = doc.page(a.page)
    if len(doc.pages) == 1:
        die("cannot delete the only page of a file")
    if not a.yes:
        die(f"this deletes page '{p.name}' ({len(p.order)} cells). Ask the user, then re-run with --yes")
    text = doc.raw.decode("utf-8")
    s, e = page_block(text, p.id)
    links = text.count(f"data:page/id,{p.id}")
    save(doc, text[:s] + text[e:], f"deleted page '{p.name}'")
    if links:
        print(f"warn: {links} link(s) to this page remain (data:page/id,{p.id})")
    print(EDITOR_NOTE)


def cmd_page_move(a):
    doc = Doc(a.file)
    p = doc.page(a.page)
    text = doc.raw.decode("utf-8")
    s, e = page_block(text, p.id)
    if not a.to:  # reorder inside the file
        if not (a.after or a.before or a.first or a.last):
            die("pass --after, --before, --first or --last (or --to FILE)")
        ref = doc.page(a.after or a.before).id if (a.after or a.before) else None
        if ref == p.id:
            die("a page cannot be moved relative to itself")
        block = text[s:e] if not p.compressed else diagram_block(standalone_diagram(p))
        rest = text[:s] + text[e:]
        pos = page_insert_pos(rest, after=ref if a.after else None, before=ref if a.before else None, first=a.first)
        save(doc, rest[:pos] + block + rest[pos:], f"moved page '{p.name}'")
        print(EDITOR_NOTE)
        return
    target = Path(a.to)
    block = diagram_block(standalone_diagram(p)) if p.compressed else text[s:e]
    if target.resolve() == doc.path.resolve():
        die("--to is the same file; use --after/--before to reorder")
    if target.exists():
        tdoc = Doc(target)
        check_new_page(tdoc, p.id, p.name)
        ttext = tdoc.raw.decode("utf-8")
        pos = page_insert_pos(ttext, after=tdoc.page(a.after).id if a.after else None,
                              before=tdoc.page(a.before).id if a.before else None, first=a.first)
        save(tdoc, ttext[:pos] + block + ttext[pos:], f"added page '{p.name}' to {target}")
    else:
        host = doc.tree.get("host", "drawio-skill")
        new = f'<mxfile host="{escape_attr(host)}">\n{block}</mxfile>\n'
        etree.fromstring(new.encode(), PARSER)
        target.write_text(new, encoding="utf-8")
        print(f"created {target} with page '{p.name}'")
    if a.copy:
        print("source left unchanged (--copy)")
        return
    if len(doc.pages) == 1:
        print("source keeps its only page (a file needs at least one)")
        return
    rest = text[:s] + text[e:]
    save(doc, rest, f"removed page '{p.name}' from {doc.path}")
    if f"data:page/id,{p.id}" in rest:
        print(f"warn: links to this page in {doc.path.name} no longer resolve (data:page/id,{p.id})")
    print(EDITOR_NOTE)


# --------------------------------------------------------------------------- render (draw.io CLI)

def drawio_cmd():
    env = os.environ.get("DRAWIO_BIN")
    if env:
        return env.split()
    for name in ("drawio", "draw.io"):
        if shutil.which(name):
            return [shutil.which(name)]
    for path in ("/opt/drawio/drawio", "/Applications/draw.io.app/Contents/MacOS/draw.io"):
        if os.path.exists(path):
            return [path]
    if shutil.which("flatpak"):
        r = subprocess.run(["flatpak", "info", "com.jgraph.drawio.desktop"], capture_output=True)
        if r.returncode == 0:
            return ["flatpak", "run", "com.jgraph.drawio.desktop"]
    die("draw.io desktop not found. Install it (Linux: flatpak install flathub com.jgraph.drawio.desktop) "
        "or set DRAWIO_BIN.")


def run_export(file, page_index, fmt, out, scale=None, border=10):
    cmd = drawio_cmd() + ["-x", "-f", fmt, "-p", str(page_index), "-b", str(border), "-o", str(out)]
    if scale:
        cmd += ["-s", str(scale)]
    cmd.append(str(Path(file).resolve()))
    if not (os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY")) and shutil.which("xvfb-run"):
        cmd = ["xvfb-run", "-a"] + cmd
    out.parent.mkdir(parents=True, exist_ok=True)
    if out.exists():
        out.unlink()
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=180)
    if not out.exists():
        noise = re.compile(r"dbus|Gtk-Message|libva|GPU|Fontconfig")
        err = "\n".join(l for l in (r.stderr + r.stdout).splitlines() if l.strip() and not noise.search(l))
        die(f"export failed ({' '.join(cmd)}):\n{err}", 1)
    return out


def svg_export(doc, p):
    """Rendered SVG of a page, cached by file content + page."""
    out = CACHE / "svg" / f"{doc.path.stem}-{doc.sha[:12]}-p{p.index}.svg"
    if not out.exists():
        for old in (CACHE / "svg").glob(f"{doc.path.stem}-*-p{p.index}.svg"):
            old.unlink()
        run_export(doc.path, p.index, "svg", out)
    return out


def cmd_render(a):
    doc = Doc(a.file)
    p = doc.page(a.page)
    region = parse_region(a.region)
    stamp = time.strftime("%Y%m%d-%H%M%S")
    out = Path(a.out).expanduser() if a.out else CACHE / "renders" / f"{p.id}-{stamp}{'-region' if region else ''}.png"
    if not str(out.resolve()).startswith(str(Path.home())):
        print("warn: output outside $HOME - a Flatpak draw.io cannot write there", file=sys.stderr)
    scale = a.scale or 1
    full = out if not region else CACHE / "renders" / f".full-{p.id}-{stamp}.png"
    run_export(doc.path, p.index, "png", full, scale=scale if scale != 1 else None)
    if region:
        from PIL import Image
        geo = rendered_geometry(doc, p)
        tx, ty = geo["offset"]
        rx, ry, rw, rh = region
        img = Image.open(full)
        box = [int((rx + tx) * scale), int((ry + ty) * scale), int((rx + rw + tx) * scale), int((ry + rh + ty) * scale)]
        box = [max(0, box[0]), max(0, box[1]), min(img.width, box[2]), min(img.height, box[3])]
        if box[2] <= box[0] or box[3] <= box[1]:
            die("region is outside the rendered page")
        img.crop(box).save(out)
        full.unlink()
    from PIL import Image
    w, h = Image.open(out).size
    print(f"{out}  ({w}x{h} px)")
    if max(w, h) > 2400 and not region:
        print("hint: large image - use --region x,y,w,h to look at details (text is small at this size)")
    # keep the render folder small
    rs = sorted((CACHE / "renders").glob("*.png"), key=lambda f: f.stat().st_mtime)
    for f in rs[:-40]:
        f.unlink()


# --------------------------------------------------------------------------- rendered geometry (from SVG)

NUM_RE = re.compile(r"[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?")


def path_polylines(d):
    """SVG path 'd' -> list of polylines (absolute commands only, as draw.io writes them)."""
    lines, cur = [], []
    for cmd, args in re.findall(r"([MLCQZHVA])([^MLCQZHVA]*)", d, flags=re.I):
        n = [float(v) for v in NUM_RE.findall(args)]
        c = cmd.upper()
        if c == "M":
            if len(cur) > 1:
                lines.append(cur)
            cur = [(n[0], n[1])] if len(n) >= 2 else []
            for i in range(2, len(n) - 1, 2):
                cur.append((n[i], n[i + 1]))
        elif c == "L":
            for i in range(0, len(n) - 1, 2):
                cur.append((n[i], n[i + 1]))
        elif c in "CQ":
            step = 6 if c == "C" else 4
            for i in range(0, len(n) - step + 1, step):
                cur.append((n[i + step - 2], n[i + step - 1]))
        elif c == "A":
            for i in range(0, len(n) - 6, 7):
                cur.append((n[i + 5], n[i + 6]))
        elif c == "Z" and cur:
            cur.append(cur[0])
    if len(cur) > 1:
        lines.append(cur)
    return lines


def ink_box(img_el):
    """Box of the visible text inside a label image (the element box is the whole wrap width)."""
    x, y, w, h = (float(img_el.get(k, 0)) for k in ("x", "y", "width", "height"))
    href = img_el.get("{http://www.w3.org/1999/xlink}href") or img_el.get("href") or ""
    try:
        import io
        from PIL import Image
        im = Image.open(io.BytesIO(base64.b64decode(href.split(",", 1)[1])))
        alpha = im.convert("RGBA").getchannel("A")
        bb = alpha.point(lambda v: 255 if v > 40 else 0).getbbox()
        if not bb:
            return (x, y, w, h)
        sx, sy = w / im.width, h / im.height
        return (x + bb[0] * sx, y + bb[1] * sy, (bb[2] - bb[0]) * sx, (bb[3] - bb[1]) * sy)
    except Exception:
        return (x, y, w, h)


def rendered_geometry(doc, p):
    """Edge routes and label boxes as draw.io renders them, in diagram coordinates."""
    svg = etree.parse(str(svg_export(doc, p)), etree.XMLParser(huge_tree=True)).getroot()
    ns = "{http://www.w3.org/2000/svg}"
    raw = {}
    for g in svg.iter(ns + "g"):
        cid = g.get("data-cell-id")
        if cid is None or cid not in p.cells:
            continue
        lines, label, shape_pts = [], None, []
        stack = list(g)
        while stack:
            el = stack.pop(0)
            if not isinstance(el.tag, str):
                continue
            if el.tag == ns + "g" and el.get("data-cell-id") is not None:
                continue  # nested cell
            tag = el.tag.replace(ns, "")
            if tag == "path" and el.get("d"):
                pl = path_polylines(el.get("d"))
                if el.get("fill") == "none":
                    lines += pl
                else:
                    shape_pts += [pt for l in pl for pt in l]
            elif tag in ("rect", "ellipse") and label is None:
                if tag == "rect":
                    x, y = float(el.get("x", 0)), float(el.get("y", 0))
                    shape_pts += [(x, y), (x + float(el.get("width", 0)), y + float(el.get("height", 0)))]
                else:
                    cx, cy, rx, ry = (float(el.get(k, 0)) for k in ("cx", "cy", "rx", "ry"))
                    shape_pts += [(cx - rx, cy - ry), (cx + rx, cy + ry)]
            elif tag == "image" and label is None and "data:image/png" in (el.get("{http://www.w3.org/1999/xlink}href") or el.get("href") or ""):
                label = ink_box(el)
            elif tag == "text" and label is None and (el.text or "").strip():
                fs = float(re.sub(r"[^\d.]", "", el.get("font-size", "11")) or 11)
                w = len(el.text) * fs * 0.55
                anchor = el.get("text-anchor", "start")
                x = float(el.get("x", 0)) - (w / 2 if anchor == "middle" else w if anchor == "end" else 0)
                label = (x, float(el.get("y", 0)) - fs, w, fs * 1.3)
            if tag != "foreignObject":
                stack.extend(list(el))
        raw[cid] = {"lines": lines, "label": label, "shape": shape_pts}

    # offset svg = diagram + (tx, ty): compare rendered vertex shapes with the model
    dxs, dys = [], []
    for cid, r in raw.items():
        c = p.cells[cid]
        b = p.abs_box(c)
        if c.vertex and b and r["shape"] and shape_of(style_dict(c.style)) in ("rect", "rhombus", "ellipse", "process", "note", "swimlane"):
            sx = min(pt[0] for pt in r["shape"]); sy = min(pt[1] for pt in r["shape"])
            dxs.append(round(sx - b[0])); dys.append(round(sy - b[1]))
    if not dxs:
        die("could not align the rendered SVG with the page model")
    med = lambda v: sorted(v)[len(v) // 2]
    tx, ty = med(dxs), med(dys)
    sh = lambda pts: [(x - tx, y - ty) for x, y in pts]
    out = {"offset": (tx, ty), "edges": {}, "labels": {}}
    for cid, r in raw.items():
        c = p.cells[cid]
        if c.edge and r["lines"]:
            out["edges"][cid] = [sh(l) for l in r["lines"]]
        if r["label"] and plain(c.label, None):
            x, y, w, h = r["label"]
            out["labels"][cid] = (x - tx, y - ty, w, h)
    return out


# --------------------------------------------------------------------------- lint

def seg_hits_box(a, b, box, pad=0):
    """Does segment a-b cross the inside of box (x, y, w, h) shrunk by pad?"""
    x0, y0 = box[0] + pad, box[1] + pad
    x1, y1 = box[0] + box[2] - pad, box[1] + box[3] - pad
    if x1 <= x0 or y1 <= y0:
        return False
    (ax, ay), (bx, by) = a, b
    t0, t1 = 0.0, 1.0
    dx, dy = bx - ax, by - ay
    for pp, q in ((-dx, ax - x0), (dx, x1 - ax), (-dy, ay - y0), (dy, y1 - ay)):
        if abs(pp) < 1e-9:
            if q < 0:
                return False
        else:
            t = q / pp
            if pp < 0:
                t0 = max(t0, t)
            else:
                t1 = min(t1, t)
            if t0 > t1:
                return False
    return t1 - t0 > 1e-6


def box_overlap(a, b, pad=0):
    w = min(a[0] + a[2], b[0] + b[2]) - max(a[0], b[0]) - 2 * pad
    h = min(a[1] + a[3], b[1] + b[3]) - max(a[1], b[1]) - 2 * pad
    return w > 0 and h > 0 and w * h


def contains(outer, inner, tol=1):
    return (inner[0] >= outer[0] - tol and inner[1] >= outer[1] - tol and
            inner[0] + inner[2] <= outer[0] + outer[2] + tol and inner[1] + inner[3] <= outer[1] + outer[3] + tol)


# polygons (shape=mxgraph.basic.polygon;polyCoords=[[x,y],...] with 0..1 coordinates)

def cell_polygon(c, box):
    """Absolute outline of a polygon cell, or None for any other shape (its box is its outline)."""
    sd = style_dict(c.style)
    if shape_of(sd) != "mxgraph.basic.polygon" or not sd.get("polyCoords"):
        return None
    try:
        pts = json.loads(sd["polyCoords"])
    except ValueError:
        return None
    x, y, w, h = box
    return [(x + float(px) * w, y + float(py) * h) for px, py in pts] if len(pts) >= 3 else None


def dist_to_outline(pt, poly):
    x, y = pt
    best = float("inf")
    for i in range(len(poly)):
        (ax, ay), (bx, by) = poly[i], poly[(i + 1) % len(poly)]
        dx, dy = bx - ax, by - ay
        L2 = dx * dx + dy * dy
        t = 0 if L2 == 0 else max(0, min(1, ((x - ax) * dx + (y - ay) * dy) / L2))
        best = min(best, math.hypot(x - (ax + t * dx), y - (ay + t * dy)))
    return best


def point_in_poly(pt, poly, tol=1):
    """Inside, or within tol px of the outline."""
    if dist_to_outline(pt, poly) <= tol:
        return True
    x, y = pt
    inside = False
    for i in range(len(poly)):
        (ax, ay), (bx, by) = poly[i], poly[(i + 1) % len(poly)]
        if (ay > y) != (by > y) and x < ax + (y - ay) * (bx - ax) / (by - ay):
            inside = not inside
    return inside


def poly_clip_box(poly, box):
    """Part of poly inside the rectangle box (Sutherland-Hodgman); returns its area."""
    x0, y0, x1, y1 = box[0], box[1], box[0] + box[2], box[1] + box[3]
    out = list(poly)
    for inside, cut in ((lambda p: p[0] >= x0, lambda a, b: (x0, a[1] + (b[1] - a[1]) * (x0 - a[0]) / (b[0] - a[0]))),
                        (lambda p: p[0] <= x1, lambda a, b: (x1, a[1] + (b[1] - a[1]) * (x1 - a[0]) / (b[0] - a[0]))),
                        (lambda p: p[1] >= y0, lambda a, b: (a[0] + (b[0] - a[0]) * (y0 - a[1]) / (b[1] - a[1]), y0)),
                        (lambda p: p[1] <= y1, lambda a, b: (a[0] + (b[0] - a[0]) * (y1 - a[1]) / (b[1] - a[1]), y1))):
        src, out = out, []
        for i, cur in enumerate(src):
            prev = src[i - 1]
            if inside(cur):
                if not inside(prev):
                    out.append(cut(prev, cur))
                out.append(cur)
            elif inside(prev):
                out.append(cut(prev, cur))
        if not out:
            return 0
    return abs(sum(out[i][0] * out[(i + 1) % len(out)][1] - out[(i + 1) % len(out)][0] * out[i][1]
                   for i in range(len(out)))) / 2


def area_overlap(outer_box, outer_poly, inner):
    """Overlap area of box inner with a frame (its polygon if it has one)."""
    return poly_clip_box(outer_poly, inner) if outer_poly else box_overlap(outer_box, inner)


def area_contains(outer_box, outer_poly, inner, tol=1):
    if not outer_poly:
        return contains(outer_box, inner, tol)
    x, y, w, h = inner
    if not all(point_in_poly(pt, outer_poly, tol) for pt in ((x, y), (x + w, y), (x, y + h), (x + w, y + h))):
        return False
    # a notch of the polygon may still cut into the box between its corners
    return not any(x + tol < px < x + w - tol and y + tol < py < y + h - tol for px, py in outer_poly)


def seg_hits_poly(a, b, poly, pad=3):
    """Does segment a-b run through the inside of poly (more than pad px from its outline)?"""
    ts = [0.0, 1.0]
    (ax, ay), (bx, by) = a, b
    dx, dy = bx - ax, by - ay
    n = len(poly)
    for i in range(n):
        (cx, cy), (ex, ey) = poly[i], poly[(i + 1) % n]
        fx, fy = ex - cx, ey - cy
        den = dx * fy - dy * fx
        if abs(den) < 1e-9:
            continue
        t = ((cx - ax) * fy - (cy - ay) * fx) / den
        u = ((cx - ax) * dy - (cy - ay) * dx) / den
        if 0 <= t <= 1 and 0 <= u <= 1:
            ts.append(t)
    ts.sort()
    length = math.hypot(dx, dy)
    for t0, t1 in zip(ts, ts[1:]):
        if (t1 - t0) * length <= 2 * pad:
            continue
        m = (t0 + t1) / 2
        mid = (ax + dx * m, ay + dy * m)
        if dist_to_outline(mid, poly) > pad and point_in_poly(mid, poly, tol=0):
            return True
    return False


def segments(lines):
    for l in lines:
        for i in range(len(l) - 1):
            if l[i] != l[i + 1]:
                yield l[i], l[i + 1]


def collinear_overlap(s1, s2, tol=1.5, min_len=8):
    (a, b), (c, d) = s1, s2
    if abs(a[0] - b[0]) < tol and abs(c[0] - d[0]) < tol and abs(a[0] - c[0]) < tol:  # vertical
        lo = max(min(a[1], b[1]), min(c[1], d[1])); hi = min(max(a[1], b[1]), max(c[1], d[1]))
        return hi - lo >= min_len and (a[0], lo, hi)
    if abs(a[1] - b[1]) < tol and abs(c[1] - d[1]) < tol and abs(a[1] - c[1]) < tol:  # horizontal
        lo = max(min(a[0], b[0]), min(c[0], d[0])); hi = min(max(a[0], b[0]), max(c[0], d[0]))
        return hi - lo >= min_len and (lo, a[1], hi)
    return False


def lint_page(doc, p, ignore=(), min_gap=40):
    """All layout findings of a page: list of (severity, code, ids, message, location)."""
    ignore = set(ignore)
    geo = rendered_geometry(doc, p)

    boxes, kinds, polys = {}, {}, {}
    for c in p.order:
        if c.vertex and c.id not in ignore:
            b = p.abs_box(c)
            if b and b[2] > 0 and b[3] > 0:
                boxes[c.id] = b
                if (poly := cell_polygon(c, b)):
                    polys[c.id] = poly
                sd = style_dict(c.style)
                shp = shape_of(sd)
                if shp == "text":
                    kinds[c.id] = "text"
                elif shp == "swimlane" or sd.get("fillColor") in ("none", "#fafafa") or sd.get("container") == "1" \
                        or "group" in sd:
                    kinds[c.id] = "container"
                else:
                    kinds[c.id] = "shape"
    # anything that fully contains another shape is a container too
    for cid, b in boxes.items():
        if kinds[cid] == "shape" and any(o != cid and kinds[o] == "shape" and area_contains(b, polys.get(cid), ob, 0)
                                         and ob[2] * ob[3] < b[2] * b[3]
                                         for o, ob in boxes.items()):
            kinds[cid] = "container"

    def ancestors(cid):
        out, c = set(), p.cells.get(cid)
        while c is not None and c.parent in p.cells:
            out.add(c.parent)
            c = p.cells[c.parent]
        return out

    findings = []

    def add(sev, code, ids, msg, at):
        findings.append((sev, code, ids, msg, at))

    def decorative(c):  # lifelines / guide lines: free-floating, no arrow head
        return c.source is None and c.target is None and style_dict(c.style).get("endArrow") == "none"

    edges = {cid: l for cid, l in geo["edges"].items() if cid not in ignore and not decorative(p.cells[cid])}
    labels = {cid: b for cid, b in geo["labels"].items() if cid not in ignore}

    # 1 edge through a shape
    for eid, lines in edges.items():
        e = p.cells[eid]
        skip = {e.source, e.target} | ancestors(e.source) | ancestors(e.target)
        for vid, b in boxes.items():
            if kinds[vid] != "shape" or vid in skip:
                continue
            for s in segments(lines):
                if (seg_hits_poly(s[0], s[1], polys[vid], pad=3) if vid in polys else seg_hits_box(s[0], s[1], b, pad=3)):
                    mid = ((s[0][0] + s[1][0]) / 2, (s[0][1] + s[1][1]) / 2)
                    add("ERROR", "EDGE_THROUGH_SHAPE", [eid, vid],
                        f"edge {eid} ({e.source} -> {e.target}) runs through {vid} '{plain(p.cells[vid].label, 30)}'"
                        f" near {num(mid[0])},{num(mid[1])}; add waypoints or move the shape", mid)
                    break

    # 2 edge through a label (other edge labels, text cells, frame / lane titles)
    for lid, lb in labels.items():
        lc = p.cells[lid]
        if lc.vertex and kinds.get(lid) == "shape":
            continue  # inside its own shape; covered by check 1
        own = list(segments(edges.get(lid, [])))
        for eid, lines in edges.items():
            if eid == lid:
                continue
            e = p.cells[eid]
            if lc.vertex and lid in (e.source, e.target):
                continue
            for s in segments(lines):
                if seg_hits_box(s[0], s[1], lb, pad=2):
                    if any(collinear_overlap(s, o) for o in own):
                        continue  # shared trunk with the labelled edge
                    what = "edge label of " + lid if lc.edge else f"{kinds.get(lid, 'label')} label of {lid}"
                    add("ERROR", "EDGE_THROUGH_LABEL", [eid, lid],
                        f"edge {eid} crosses the {what} '{plain(lc.label, 30)}' at "
                        f"{num(lb[0])},{num(lb[1])} {num(lb[2])}x{num(lb[3])}; move the label (labelPos/labelShift) or reroute", lb)
                    break

    # 3 label collisions
    lab_items = list(labels.items())
    for i, (id1, b1) in enumerate(lab_items):
        for id2, b2 in lab_items[i + 1:]:
            c1, c2 = p.cells[id1], p.cells[id2]
            if c1.vertex and c2.vertex and kinds.get(id1) == "shape" and kinds.get(id2) == "shape":
                continue  # covered by shape overlap
            if box_overlap(b1, b2, pad=1):
                add("ERROR", "LABEL_OVERLAP", [id1, id2],
                    f"labels of {id1} and {id2} overlap ('{plain(c1.label, 25)}' / '{plain(c2.label, 25)}')", b1)
        c1 = p.cells[id1]
        if c1.edge or kinds.get(id1) == "text":
            for vid, vb in boxes.items():
                if kinds[vid] != "shape" or vid == id1:
                    continue
                if box_overlap(b1, vb, pad=2):
                    add("ERROR", "LABEL_ON_SHAPE", [id1, vid],
                        f"label of {id1} '{plain(c1.label, 25)}' lies on shape {vid} '{plain(p.cells[vid].label, 25)}'", b1)

    # 4 label overflow / oversized boxes
    for vid, b in boxes.items():
        c = p.cells[vid]
        lb = labels.get(vid)
        if lb is None:
            continue
        sd = style_dict(c.style)
        label_outside = "verticalLabelPosition" in sd or "labelPosition" in sd or shape_of(sd).startswith("umlActor")
        if kinds[vid] == "shape" and sd.get("overflow") not in ("fill", "hidden") and not label_outside:
            over_y = max(b[1] - lb[1], (lb[1] + lb[3]) - (b[1] + b[3]))
            over_x = max(b[0] - lb[0], (lb[0] + lb[2]) - (b[0] + b[2]))
            tol = 4 if shape_of(sd) != "rhombus" else 8
            if over_y > tol or over_x > tol:
                add("WARN", "LABEL_OVERFLOW", [vid],
                    f"text of {vid} is larger than its shape ({num(lb[2])}x{num(lb[3])} text in {num(b[2])}x{num(b[3])}); "
                    f"make it at least {num(math.ceil(max(b[2], lb[2] + 16)))}x{num(math.ceil(max(b[3], lb[3] + 12)))}", b)
        if shape_of(sd) in ("note", "text", "document") and b[3] > 80 and lb[3] < 0.55 * b[3] and sd.get("verticalAlign") == "top":
            add("INFO", "BOX_TOO_TALL", [vid],
                f"{vid} is {num(b[3])} px tall but its text needs {num(lb[3])} px; set h to about {num(math.ceil(lb[3] + 20))}", b)

    # 5 shapes overlapping / sticking out of frames
    ids = list(boxes)
    for i, v1 in enumerate(ids):
        for v2 in ids[i + 1:]:
            b1, b2 = boxes[v1], boxes[v2]
            k1, k2 = kinds[v1], kinds[v2]
            if k1 == "shape" and k2 == "shape" and box_overlap(b1, b2, pad=1):
                add("ERROR", "SHAPE_OVERLAP", [v1, v2], f"shapes {v1} and {v2} overlap", b1)
            elif {k1, k2} == {"container", "shape"}:
                fr, sh_ = (v1, v2) if k1 == "container" else (v2, v1)
                ov = area_overlap(boxes[fr], polys.get(fr), boxes[sh_])
                if ov > 0 and not area_contains(boxes[fr], polys.get(fr), boxes[sh_], tol=1) \
                        and fr not in ancestors(sh_) and ov < boxes[sh_][2] * boxes[sh_][3]:
                    add("WARN", "OUTSIDE_FRAME", [sh_, fr],
                        f"{sh_} sticks out of frame {fr} '{plain(p.cells[fr].label, 25)}'", boxes[sh_])

    # 6 edges drawn on top of each other
    eids = list(edges)
    for i, e1 in enumerate(eids):
        c1 = p.cells[e1]
        for e2 in eids[i + 1:]:
            c2 = p.cells[e2]
            if {c1.source, c1.target} & {c2.source, c2.target}:
                continue  # shared trunk at a common end is normal
            hit = next((ov for s1 in segments(edges[e1]) for s2 in segments(edges[e2])
                        if (ov := collinear_overlap(s1, s2, min_len=20))), None)
            if hit:
                add("WARN", "EDGES_OVERLAP", [e1, e2],
                    f"edges {e1} and {e2} run on top of each other near {num(hit[0])},{num(hit[1])} - hard to follow", hit[:2])

    # 7 edges crossing each other
    for i, e1 in enumerate(eids):
        for e2 in eids[i + 1:]:
            pt = next((x for s1 in segments(edges[e1]) for s2 in segments(edges[e2])
                       if (x := seg_cross(s1, s2))), None)
            if pt:
                add("INFO", "EDGE_CROSSING", [e1, e2],
                    f"edges {e1} and {e2} cross at {num(pt[0])},{num(pt[1])}; reroute one of them if possible", pt)

    # 8 spacing: >= min_gap px between components and between a component and its frame's border
    if min_gap:
        legend = legend_cells(p, boxes)
        comp = [cid for cid in boxes if kinds[cid] in ("shape", "container") and cid not in legend]
        outline = {cid: polys.get(cid) or rect_poly(boxes[cid]) for cid in comp}
        area = lambda cid: boxes[cid][2] * boxes[cid][3]
        holder = {}
        for cid in comp:
            frs = [f for f in comp if f != cid and kinds[f] == "container" and area(f) > area(cid)
                   and area_contains(boxes[f], polys.get(f), boxes[cid], tol=1)]
            holder[cid] = min(frs, key=area) if frs else None
        for cid in comp:
            fr = holder[cid]
            if fr is None:
                continue
            d = box_outline_distance(boxes[cid], outline[fr])
            if d < min_gap - 0.5:
                add("WARN", "SPACING", [cid, fr],
                    f"{cid} '{plain(p.cells[cid].label, 25)}' is {num(round(d))} px from the border of frame {fr} "
                    f"(min {min_gap}, ideal 60)", boxes[cid])
            lb = labels.get(fr)
            if lb and rect_gap(lb, boxes[cid]) < 20:
                add("WARN", "SPACING", [cid, fr],
                    f"{cid} is {num(round(rect_gap(lb, boxes[cid])))} px from the title of frame {fr} (min 20)", boxes[cid])
        groups = {}
        for cid in comp:
            groups.setdefault(holder[cid], []).append(cid)
        for members in groups.values():
            for i, c1 in enumerate(members):
                for c2 in members[i + 1:]:
                    b1, b2 = boxes[c1], boxes[c2]
                    if box_overlap(b1, b2) and (kinds[c1] == kinds[c2] == "shape" or
                                                area_overlap(b1, polys.get(c1), b2) or area_overlap(b2, polys.get(c2), b1)):
                        continue  # overlaps are reported by SHAPE_OVERLAP / OUTSIDE_FRAME
                    if rect_gap(b1, b2) >= min_gap:
                        continue
                    d = poly_distance(outline[c1], outline[c2])
                    if d < min_gap - 0.5:
                        add("WARN", "SPACING", [c1, c2],
                            f"gap between {c1} '{plain(p.cells[c1].label, 20)}' and {c2} '{plain(p.cells[c2].label, 20)}' "
                            f"is {num(round(d))} px (min {min_gap}, ideal 60)", b1)
    return findings


def legend_cells(p, boxes):
    """Cells of a legend block (samples are tight on purpose): ids with 'legend', or below a 'Legend' heading."""
    out = {cid for cid in boxes if "legend" in cid.lower()}
    for c in p.order:
        if c.vertex and plain(c.label, None).lower() == "legend" and c.id in boxes:
            hx, hy = boxes[c.id][0], boxes[c.id][1]
            out |= {cid for cid, b in boxes.items() if hx - 20 <= b[0] <= hx + 450 and hy <= b[1] <= hy + 800}
    return out


def rect_poly(b):
    x, y, w, h = b
    return [(x, y), (x + w, y), (x + w, y + h), (x, y + h)]


def rect_gap(a, b):
    gx = max(0, b[0] - (a[0] + a[2]), a[0] - (b[0] + b[2]))
    gy = max(0, b[1] - (a[1] + a[3]), a[1] - (b[1] + b[3]))
    return math.hypot(gx, gy)


def point_seg_distance(pt, a, b):
    (x, y), (ax, ay), (bx, by) = pt, a, b
    dx, dy = bx - ax, by - ay
    L2 = dx * dx + dy * dy
    t = 0 if L2 == 0 else max(0, min(1, ((x - ax) * dx + (y - ay) * dy) / L2))
    return math.hypot(x - (ax + t * dx), y - (ay + t * dy))


def seg_intersection(s1, s2):
    (ax, ay), (bx, by) = s1
    (cx, cy), (dx_, dy_) = s2
    rx, ry, sx, sy = bx - ax, by - ay, dx_ - cx, dy_ - cy
    den = rx * sy - ry * sx
    if abs(den) < 1e-9:
        return None
    t = ((cx - ax) * sy - (cy - ay) * sx) / den
    u = ((cx - ax) * ry - (cy - ay) * rx) / den
    return (ax + t * rx, ay + t * ry) if 0 <= t <= 1 and 0 <= u <= 1 else None


def seg_cross(s1, s2, tol=3):
    """Proper crossing point of two segments (not at or near an end point)."""
    pt = seg_intersection(s1, s2)
    if pt and all(math.hypot(pt[0] - q[0], pt[1] - q[1]) > tol for q in (*s1, *s2)):
        return pt
    return None


def seg_seg_distance(s1, s2):
    if seg_intersection(s1, s2):
        return 0.0
    return min(point_seg_distance(s1[0], *s2), point_seg_distance(s1[1], *s2),
               point_seg_distance(s2[0], *s1), point_seg_distance(s2[1], *s1))


def poly_edges(poly):
    return [(poly[i], poly[(i + 1) % len(poly)]) for i in range(len(poly))]


def poly_distance(p1, p2):
    return min(seg_seg_distance(a, b) for a in poly_edges(p1) for b in poly_edges(p2))


def box_outline_distance(box, outline):
    """Distance from a box inside a frame to the frame's outline (rectangle or polygon)."""
    return poly_distance(rect_poly(box), outline)


def baseline_doc(spec, path):
    """--since: a file path (e.g. a backup) or a git revision (HEAD, a commit) of the same file."""
    f = Path(spec).expanduser()
    if f.exists():
        return Doc(f)
    top = subprocess.run(["git", "-C", str(path.resolve().parent), "rev-parse", "--show-toplevel"],
                         capture_output=True, text=True)
    if top.returncode:
        die(f"--since '{spec}' is neither a file nor usable as a git revision (not in a git repo)")
    rel = path.resolve().relative_to(Path(top.stdout.strip()))
    r = subprocess.run(["git", "-C", top.stdout.strip(), "show", f"{spec}:{rel.as_posix()}"], capture_output=True)
    if r.returncode:
        die(f"--since '{spec}': {r.stderr.decode().strip()}")
    out = CACHE / "baseline" / f"{path.stem}-{re.sub(r'[^A-Za-z0-9._-]', '_', spec)}.drawio"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(r.stdout)
    return Doc(out)


def finding_key(f, page_id):
    """Ids without the page prefix, so findings still match after a page was duplicated / renamed."""
    strip = lambda i: i[len(page_id) + 1:] if i and i.startswith(page_id + "-") else i
    return (f[1], tuple(sorted(strip(i) for i in f[2])))


def cmd_lint(a):
    doc = Doc(a.file)
    p = doc.page(a.page)
    region = parse_region(a.region)
    ignore = set((a.ignore or "").split(",")) - {""}
    findings = lint_page(doc, p, ignore, a.min_gap)
    if a.ids:
        findings = [f for f in findings if any((i or "").startswith(a.ids) for i in f[2])]
    if region:
        findings = [f for f in findings if not f[4] or in_region((f[4][0], f[4][1], 1, 1), region)]
    note = ""
    if a.since:
        bdoc = baseline_doc(a.since, doc.path)
        bp = next((q for q in bdoc.pages if q.id == p.id), None) or next((q for q in bdoc.pages if q.name == p.name), None)
        if a.since_page:
            bp = bdoc.page(a.since_page)
        if bp is None:
            note = f" (page not in {a.since}: everything counts as new)"
        else:
            from collections import Counter
            old = Counter(finding_key(f, bp.id) for f in lint_page(bdoc, bp, ignore, a.min_gap))
            new = []
            for f in findings:
                k = finding_key(f, p.id)
                if old[k] > 0:
                    old[k] -= 1
                else:
                    new.append(f)
            note = f" new since {a.since} ({len(findings) - len(new)} older finding(s) hidden)"
            findings = new
    order = {"ERROR": 0, "WARN": 1, "INFO": 2}
    findings.sort(key=lambda f: (order[f[0]], f[1]))
    shown = findings if a.all else findings[: a.max]
    for sev, code, ids_, msg, _ in shown:
        print(f"{sev:<5} {code:<18} {msg}")
    n = {s: sum(1 for f in findings if f[0] == s) for s in order}
    if len(shown) < len(findings):
        print(f"… {len(findings) - len(shown)} more (use --all, --ids PREFIX, --region or --since)")
    print(f"lint: {n['ERROR']} error(s), {n['WARN']} warning(s), {n['INFO']} info"
          + (f" (only cells starting with '{a.ids}')" if a.ids else "") + note)
    sys.exit(1 if n["ERROR"] else 0)


# --------------------------------------------------------------------------- free space

def print_free_space(doc, p, region, a):
    x, y, w, h = region or p.bbox()
    cell = 10
    margin = a.margin
    cols, rows = max(1, int(math.ceil(w / cell))), max(1, int(math.ceil(h / cell)))
    occ = [[False] * cols for _ in range(rows)]

    def mark(bx, by, bw, bh, m):
        c0 = max(0, int((bx - m - x) // cell)); c1 = min(cols, int(math.ceil((bx + bw + m - x) / cell)))
        r0 = max(0, int((by - m - y) // cell)); r1 = min(rows, int(math.ceil((by + bh + m - y) / cell)))
        for r in range(r0, r1):
            row = occ[r]
            for c in range(c0, c1):
                row[c] = True

    containers = set()
    for c in p.order:
        if c.vertex:
            b = p.abs_box(c)
            sd = style_dict(c.style)
            if b and (shape_of(sd) == "swimlane" or sd.get("fillColor") in ("none", "#fafafa")):
                containers.add(c.id)
                continue  # frames: only their content counts
            if b:
                mark(*b, margin)
    source = "stored waypoints only"
    try:
        geo = rendered_geometry(doc, p)
        source = "rendered edge routes"
        for lines in geo["edges"].values():
            for s0, s1 in segments(lines):
                mark(min(s0[0], s1[0]), min(s0[1], s1[1]), abs(s1[0] - s0[0]), abs(s1[1] - s0[1]), margin / 2)
        for cid, lb in geo["labels"].items():
            if p.cells[cid].edge:
                mark(*lb, margin / 2)
    except SystemExit:
        for c in p.order:
            pts = c.points() if c.edge else []
            for i in range(len(pts) - 1):
                (x0, y0), (x1, y1) = pts[i], pts[i + 1]
                mark(min(x0, x1), min(y0, y1), abs(x1 - x0), abs(y1 - y0), margin / 2)

    found = []
    for _ in range(a.free_count):
        best = (0, None)
        heights = [0] * cols
        for r in range(rows):
            row = occ[r]
            for c in range(cols):
                heights[c] = 0 if row[c] else heights[c] + 1
            stack = []
            for c in range(cols + 1):
                hgt = heights[c] if c < cols else 0
                start = c
                while stack and stack[-1][1] >= hgt:
                    s, sh_ = stack.pop()
                    area = sh_ * (c - s)
                    if area > best[0]:
                        best = (area, (s, r - sh_ + 1, c - s, sh_))
                    start = s
                stack.append((start, hgt))
        if not best[1]:
            break
        c0, r0, cw, rh = best[1]
        if cw * cell < 80 or rh * cell < 40:
            break
        found.append((x + c0 * cell, y + r0 * cell, cw * cell, rh * cell))
        for r in range(r0, r0 + rh):
            for c in range(c0, c0 + cw):
                occ[r][c] = True
    print(f"\nFREE AREAS inside x {num(x)}..{num(x + w)}, y {num(y)}..{num(y + h)} "
          f"({source}, {num(margin)} px clearance; frames count as free inside)")
    for fx, fy, fw, fh in found:
        print(f"  x={num(fx)} y={num(fy)} w={num(fw)} h={num(fh)}")
    if not region:
        print(f"  plus everything right of x={num(x + w)} and below y={num(y + h)}")


# --------------------------------------------------------------------------- main

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)

    s = sub.add_parser("pages", help="list pages"); s.add_argument("file"); s.set_defaults(fn=cmd_pages)

    s = sub.add_parser("inspect", help="list cells of a page")
    s.add_argument("file"); s.add_argument("-p", "--page")
    s.add_argument("--region", help="x,y,w,h - only cells in this area")
    s.add_argument("--ids", help="only cells whose id starts with this prefix")
    s.add_argument("--raw", help="print raw XML of these comma-separated ids")
    s.add_argument("--raw-style", action="store_true", help="print full style strings instead of names")
    s.add_argument("--full", action="store_true", help="do not shorten labels")
    s.add_argument("--free", action="store_true", help="also list free areas (renders the page)")
    s.add_argument("--free-count", type=int, default=6)
    s.add_argument("--margin", type=float, default=30, help="clearance around shapes for --free")
    s.add_argument("--flow", help="print the decision tree from this cell id (comma-separated, or 'auto')")
    s.add_argument("--depth", type=int, default=40, help="max depth for --flow")
    s.set_defaults(fn=cmd_inspect)

    s = sub.add_parser("styles", help="list house styles"); s.set_defaults(fn=cmd_styles)

    s = sub.add_parser("validate", help="structural checks")
    s.add_argument("file"); s.add_argument("-p", "--page"); s.set_defaults(fn=cmd_validate)

    s = sub.add_parser("apply", help="apply a JSON list of operations to one page")
    s.add_argument("file"); s.add_argument("-p", "--page"); s.add_argument("ops", help="ops JSON file or - for stdin")
    s.add_argument("--dry-run", action="store_true"); s.set_defaults(fn=cmd_apply)

    s = sub.add_parser("add-page", help="add an empty page")
    s.add_argument("file"); s.add_argument("--name", required=True); s.add_argument("--id", required=True)
    s.add_argument("--after", help="insert after this page (default: at the end)")
    s.add_argument("--width", type=int, default=2400); s.add_argument("--height", type=int, default=1600)
    s.set_defaults(fn=cmd_add_page)

    s = sub.add_parser("render", help="export a page (or region) to PNG")
    s.add_argument("file"); s.add_argument("-p", "--page")
    s.add_argument("--region", help="x,y,w,h in diagram coordinates")
    s.add_argument("--scale", type=float, help="e.g. 2 for sharper detail crops")
    s.add_argument("-o", "--out", help="output path (default: unique file in ~/.cache/drawio-skill/renders)")
    s.set_defaults(fn=cmd_render)

    s = sub.add_parser("lint", help="layout checks on the rendered page")
    s.add_argument("file"); s.add_argument("-p", "--page")
    s.add_argument("--ids", help="only findings that involve cells starting with this prefix")
    s.add_argument("--region", help="x,y,w,h - only findings in this area")
    s.add_argument("--ignore", help="comma-separated cell ids to ignore")
    s.add_argument("--since", help="only findings that are new since this file (backup) or git revision (HEAD)")
    s.add_argument("--since-page", help="page in the --since file, if it was renamed and the id changed too")
    s.add_argument("--min-gap", type=int, default=40, help="spacing rule in px (0 disables SPACING)")
    s.add_argument("--max", type=int, default=40); s.add_argument("--all", action="store_true")
    s.set_defaults(fn=cmd_lint)

    s = sub.add_parser("page-dup", help="duplicate a page (cell ids get the new page prefix)")
    s.add_argument("file"); s.add_argument("-p", "--page", required=True)
    s.add_argument("--name", required=True); s.add_argument("--id", required=True)
    s.add_argument("--after", help="insert after this page (default: after the original)")
    s.add_argument("--keep-ids", action="store_true", help="do not re-prefix cell ids")
    s.set_defaults(fn=cmd_page_dup)

    s = sub.add_parser("page-rename", help="rename a page and/or change its id (re-prefixes cell ids)")
    s.add_argument("file"); s.add_argument("-p", "--page", required=True)
    s.add_argument("--name"); s.add_argument("--id")
    s.add_argument("--keep-ids", action="store_true", help="change the page id only, not the cell ids")
    s.set_defaults(fn=cmd_page_rename)

    s = sub.add_parser("page-delete", help="delete a page (needs --yes)")
    s.add_argument("file"); s.add_argument("-p", "--page", required=True); s.add_argument("--yes", action="store_true")
    s.set_defaults(fn=cmd_page_delete)

    s = sub.add_parser("page-move", help="reorder a page, or move/copy it to another file")
    s.add_argument("file"); s.add_argument("-p", "--page", required=True)
    s.add_argument("--to", help="target .drawio file (created if missing)")
    s.add_argument("--copy", action="store_true", help="with --to: keep the page in the source file")
    g = s.add_mutually_exclusive_group()
    g.add_argument("--after"); g.add_argument("--before")
    g.add_argument("--first", action="store_true"); g.add_argument("--last", action="store_true")
    s.set_defaults(fn=cmd_page_move)

    a = ap.parse_args()
    a.fn(a)


if __name__ == "__main__":
    main()
