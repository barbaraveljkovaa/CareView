#!/usr/bin/env python3
"""Turn OpenStreetMap XML extracts into the compact map.json the game loads.

usage: python3 -I build_map.py out.json SOUTH WEST NORTH EAST extract1.osm [extract2.osm ...]
Map data (c) OpenStreetMap contributors, ODbL.
"""
import json, math, re, sys
import xml.etree.ElementTree as ET

S, W, N, E = map(float, sys.argv[2:6])
LAT0, LON0 = (S + N) / 2, (W + E) / 2
KX, KZ = 111320 * math.cos(math.radians(LAT0)), 110950
PAD = 60
DRIVE = {"motorway", "trunk", "primary", "secondary", "tertiary", "unclassified",
         "residential", "living_street", "service"}
DRIVE |= {c + "_link" for c in ("motorway", "trunk", "primary", "secondary", "tertiary")}
PATHS = {"footway", "pedestrian", "path", "steps", "cycleway"}
GREEN = {"park", "garden", "grass", "forest", "meadow", "village_green", "recreation_ground", "flowerbed", "wood", "scrub", "grassland"}

out_file, inputs = sys.argv[1], sys.argv[6:]
nodes, ways, rels = {}, {}, {}
for f in inputs:
    for el in ET.parse(f).getroot():
        t = {x.get("k"): x.get("v") for x in el.findall("tag")}
        i = el.get("id")
        if el.tag == "node":
            nodes[i] = ((float(el.get("lon")) - LON0) * KX, -(float(el.get("lat")) - LAT0) * KZ, t)
        elif el.tag == "way":
            ways[i] = ([n.get("ref") for n in el.findall("nd")], t)
        elif el.tag == "relation":
            rels[i] = ([(m.get("type"), m.get("ref"), m.get("role")) for m in el.findall("member")], t)

X1, X2 = (W - LON0) * KX, (E - LON0) * KX
Z1, Z2 = -(N - LAT0) * KZ, -(S - LAT0) * KZ
r1 = lambda v: round(v, 1)


def inside(n):
    return n in nodes and X1 - PAD <= nodes[n][0] <= X2 + PAD and Z1 - PAD <= nodes[n][1] <= Z2 + PAD


def runs(refs):
    """Split a way into the stretches that lie inside the map."""
    cur = []
    for n in refs:
        if inside(n):
            cur.append(n)
        else:
            if len(cur) > 1:
                yield cur
            cur = []
    if len(cur) > 1:
        yield cur


def flat(refs):
    return [r1(c) for n in refs if n in nodes for c in nodes[n][:2]]


def clip(pts):
    """Sutherland-Hodgman against the padded map rectangle."""
    for ax, lim, sg in ((0, X1 - 200, 1), (0, X2 + 200, -1), (1, Z1 - 200, 1), (1, Z2 + 200, -1)):
        res = []
        for i, p in enumerate(pts):
            q = pts[i - 1]
            a, b = (q[ax] - lim) * sg >= 0, (p[ax] - lim) * sg >= 0
            if a != b:
                t = (lim - q[ax]) / (p[ax] - q[ax])
                res.append((q[0] + (p[0] - q[0]) * t, q[1] + (p[1] - q[1]) * t))
            if b:
                res.append(p)
        pts = res
        if not pts:
            break
    return pts


def rings(members, role="outer"):
    segs = [list(ways[r][0]) for ty, r, ro in members if ty == "way" and r in ways and (ro or "outer") == role]
    done = []
    while segs:
        cur = segs.pop()
        grew = True
        while cur[0] != cur[-1] and grew:
            grew = False
            for k, s in enumerate(segs):
                if s[0] == cur[-1]:
                    cur += s[1:]
                elif s[-1] == cur[-1]:
                    cur += s[-2::-1]
                elif s[-1] == cur[0]:
                    cur = s[:-1] + cur
                elif s[0] == cur[0]:
                    cur = s[:0:-1] + cur
                else:
                    continue
                segs.pop(k)
                grew = True
                break
        done.append(cur)
    return done


def num(v):
    m = re.match(r"\s*(\d+(?:\.\d+)?)", v or "")
    return float(m.group(1)) if m else 0


cams, bus, shops, stat = [], [], [], []
idx, gnodes, roads, paths, areas, builds, trees = {}, [], [], [], [], [], []


def gnode(n):
    if n not in idx:
        x, z, t = nodes[n]
        h, f = t.get("highway", ""), 0
        if h.startswith("traffic_signals"):
            h = "traffic_signals"
        if h == "traffic_signals" or t.get("crossing") == "traffic_signals":
            f |= 1 if h == "traffic_signals" else 16
        if h == "crossing" or "crossing" in t and t["crossing"] != "no":
            f |= 2
        f |= {"stop": 4, "give_way": 8}.get(h, 0)
        d = {"forward": 1, "backward": -1}.get(t.get("traffic_signals:direction") or t.get("direction"), 0)
        idx[n] = len(gnodes)
        gnodes.append([r1(x), r1(z), f, d])
    return idx[n]


def parking(t, side):
    """0 none or unknown-no, 1 parallel, 2 perpendicular/diagonal, -1 not tagged"""
    for s in (side, "both"):
        v = t.get("parking:" + s) or t.get("parking:lane:" + s)
        if v:
            if v in ("no", "separate", "no_stopping", "no_parking"):
                return 0
            o = t.get("parking:%s:orientation" % s, v)
            return 2 if o in ("perpendicular", "diagonal") else 1
    return -1


def shop_kind(t):
    a, s = t.get("amenity"), t.get("shop")
    k = {"cafe": "КАФЕ", "bar": "БАР", "pub": "ПАБ", "restaurant": "РЕСТОРАН", "fast_food": "БРЗА ХРАНА", "pharmacy": "АПТЕКА",
         "bank": "БАНКА", "dentist": "СТОМАТОЛОГ"}.get(a)
    return k or {"bakery": "ПЕКАРА", "supermarket": "МАРКЕТ", "convenience": "МАРКЕТ", "hairdresser": "ФРИЗЕР", "beauty": "УБАВИНА",
                 "clothes": "БУТИК", "books": "КНИЖАРА", "optician": "ОПТИКА", "florist": "ЦВЕЌАРА", "kiosk": "КИОСК"}.get(s) or ("ПРОДАВНИЦА" if s and s != "vacant" else None)


PLACES = {"school", "kindergarten", "university", "college", "hospital", "clinic", "doctors", "post_office", "police", "embassy", "theatre", "cinema",
          "library", "casino", "gambling", "marketplace", "townhall", "courthouse", "place_of_worship", "community_centre", "bureau_de_change",
          "fuel", "nightclub", "arts_centre", "fire_station", "ice_cream", "language_school", "driving_school", "music_school", "vehicle_inspection"}


def label(t):
    """What the board over the door says: the real name if the map has one. Offices of private persons are left out."""
    if t.get("office") in ("lawyer", "notary", "accountant", "tax_advisor") or t.get("tourism") in ("apartment", "artwork", "information") or t.get("shop") == "vacant":
        return None
    k = shop_kind(t)
    big = t.get("amenity") in PLACES or t.get("tourism") in ("hotel", "hostel", "museum", "gallery", "guest_house") or t.get("leisure") in ("fitness_centre", "sports_centre", "sports_hall", "stadium") \
        or t.get("office") in ("government", "diplomatic", "company", "telecommunication", "insurance", "educational_institution", "political_party", "ngo", "association")
    n = (t.get("name") or t.get("name:mk") or t.get("brand") or "").split(";")[0].strip()
    if k or big or "building" in t:
        return n[:38] or k


def place(x, z, t):
    n = label(t)
    if n and not any(s[2].lower() == n.lower() and math.hypot(s[0] - x, s[1] - z) < 70 for s in shops):
        shops.append([r1(x), r1(z), n])


def centre(refs):
    p = [nodes[n][:2] for n in refs if n in nodes]
    return sum(q[0] for q in p) / len(p), sum(q[1] for q in p) / len(p)


def btype(t):
    b, a, r = t.get("building"), t.get("amenity"), t.get("religion")
    if b in ("church", "cathedral", "chapel") or a == "place_of_worship" and r == "christian":
        return "c"
    if b == "mosque" or a == "place_of_worship" and r == "muslim":
        return "m"
    return {"house": "h", "detached": "h", "terrace": "h", "apartments": "a", "garages": "g", "garage": "g"}.get(b, "")


def building(refs, t):
    if t.get("building") in ("no", "roof", "carport") or t.get("location") == "underground" or num(t.get("min_level")):
        return
    p = flat(refs)
    if p[:2] == p[-2:]:
        p = p[:-2]
    if len(p) >= 6 and any(inside(n) for n in refs):
        builds.append([round(num(t.get("height")) or num(t.get("building:levels")) * 3.2, 1), p, btype(t), t.get("addr:housenumber", "").split(";")[0][:6]])
        x, z = centre(refs)
        if inside(refs[0]):
            place(x, z, t)


def area(kind, refs):
    p = clip([nodes[n][:2] for n in refs if n in nodes])
    if len(p) >= 3:
        areas.append([kind, [r1(c) for q in p for c in q]])


def kind(t):
    if t.get("natural") == "water" or t.get("waterway") == "riverbank":
        return "w"
    if {t.get("leisure"), t.get("landuse"), t.get("natural")} & GREEN:
        return "g"
    if t.get("highway") in PATHS and t.get("area") == "yes" or t.get("place") == "square":
        return "p"


for n, (x, z, t) in nodes.items():  # doors marked on the map come before the names of whole buildings
    if inside(n) and "building" not in t:
        place(x, z, t)
for wid, (refs, t) in ways.items():
    if t.get("natural") == "tree_row":
        for a, b in zip(refs, refs[1:]):
            if inside(a) and inside(b):
                (ax, az), (bx, bz) = nodes[a][:2], nodes[b][:2]
                k = max(1, round(math.hypot(bx - ax, bz - az) / 8))
                trees += [r1(v) for i in range(k) for v in (ax + (bx - ax) * i / k, az + (bz - az) * i / k)]
    c = t.get("highway")
    closed = refs[0] == refs[-1]
    under = t.get("tunnel") in ("yes", "building_passage") and c not in DRIVE
    if c in DRIVE and t.get("area") != "yes":
        if t.get("access") in ("private", "no") or t.get("motor_vehicle") in ("no", "private") or t.get("motorcar") == "no":
            continue
        if t.get("service") in ("parking_aisle", "driveway", "drive-through", "emergency_access"):
            continue
        one = {"yes": 1, "1": 1, "true": 1, "-1": -1}.get(t.get("oneway"), 0)
        if t.get("junction") == "roundabout":
            one = 1
        for run in runs(refs):
            roads.append({"w": int(wid), "n": t.get("name", ""), "c": c, "o": one, "l": int(num(t.get("lanes"))),
                          "s": int(num(t.get("maxspeed"))), "b": int("bridge" in t), "j": int(t.get("junction") == "roundabout"),
                          "pk": [parking(t, "left"), parking(t, "right")],
                          "tl": [t.get("turn:lanes:forward") or t.get("turn:lanes", "") if one >= 0 else "", t.get("turn:lanes:backward") or (t.get("turn:lanes", "") if one < 0 else "")],
                          "p": [gnode(n) for n in run]})
    elif "building" in t and closed:
        building(refs, t)
    elif closed and kind(t):
        area(kind(t), refs)
    elif c in PATHS and not under:
        for run in runs(refs):
            paths.append([5 if c == "pedestrian" else 2, flat(run)])
    elif t.get("waterway") == "river" and t.get("tunnel") != "yes":
        for run in runs(refs):
            paths.append([-1, flat(run)])  # river centre line: drawn only if there is no bank polygon

restr = []
for mem, t in rels.values():
    if t.get("type") == "restriction" and re.match("(no|only)_", t.get("restriction", "")):
        g = lambda ro, ty: [r for y, r, o in mem if o == ro and y == ty]
        for a in g("from", "way"):
            for v in g("via", "node"):
                for b in g("to", "way"):
                    if v in idx:
                        restr.append([int(a), idx[v], int(b), int(t["restriction"].startswith("only")), t["restriction"]])
    elif t.get("type") == "multipolygon":
        for ring in rings(mem):
            if "building" in t:
                if ring[0] == ring[-1]:
                    building(ring, t)
            elif kind(t):
                area(kind(t), ring)
                if ring[0] != ring[-1]:
                    print("open ring in", t.get("name"), kind(t), file=sys.stderr)

for n, (x, z, t) in nodes.items():
    if t.get("natural") == "tree" and inside(n):
        trees += [r1(x), r1(z)]
    if inside(n):
        if "speed_camera" in t.get("highway", ""):
            cams.append([r1(x), r1(z), {"forward": 1, "backward": -1}.get(t.get("direction"), 0)])
        if t.get("highway") == "bus_stop":
            bus.append([r1(x), r1(z)])
        if (t.get("historic") in ("memorial", "monument") or t.get("tourism") == "artwork") and t.get("name"):
            stat.append([r1(x), r1(z), t["name"].split(";")[0][:38]])

# A building without a height gets the usual height of the similar tagged buildings around it.
def size(p):
    return abs(sum(p[i] * p[(i + 3) % len(p)] - p[(i + 2) % len(p)] * p[i + 1] for i in range(0, len(p), 2))) / 2


known = [(sum(b[1][::2]) / (len(b[1]) // 2), sum(b[1][1::2]) / (len(b[1]) // 2), size(b[1]), b[0]) for b in builds if b[0]]
for b in builds:
    a = size(b[1])
    if not b[0] and b[2] not in ("g", "c", "m") and a > 90:
        x, z = sum(b[1][::2]) / (len(b[1]) // 2), sum(b[1][1::2]) / (len(b[1]) // 2)
        like = sorted((math.hypot(k[0] - x, k[1] - z), k[3]) for k in known if .5 < k[2] / a < 2)[:5]
        like = sorted(h for d, h in like if d < 130)
        if len(like) > 1:
            b[0] = like[(len(like) - 1) // 2]
    while b[-1] == "":
        b.pop()

data = {"bounds": [r1(X1), r1(Z1), r1(X2), r1(Z2)], "nodes": gnodes, "roads": roads, "restr": restr,
        "paths": paths, "areas": areas, "builds": builds, "trees": trees, "cams": cams, "bus": bus, "shops": shops, "stat": stat}
with open(out_file, "w", encoding="utf-8") as f:
    f.write("{\n" + ",\n".join(json.dumps(k) + ":" + json.dumps(v, ensure_ascii=False, separators=(",", ":")) for k, v in data.items()) + "\n}\n")
print({k: len(v) for k, v in data.items()}, "signals", sum(n[2] & 1 for n in gnodes),
      "maxspeed", sum(r["s"] > 0 for r in roads), "of", len(roads))
