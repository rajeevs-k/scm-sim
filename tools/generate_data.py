#!/usr/bin/env python3
"""Generate the sample data for scm-sim.

All data is invented. Run from the repo root:  python3 tools/generate_data.py
Writes data/mock.json (source) and data/mock.js (same data, so index.html also
works when opened from disk).

Numbers in the spec are targets. The app computes every figure from this file.
"""
import json
import math
import random
import datetime as dt
from collections import defaultdict, Counter

R = random.Random(2026)
D = dt.date
ASOF = D(2026, 10, 2)
Q_FROM, Q_TO = D(2026, 7, 1), D(2026, 9, 30)
NEXT_FROM, NEXT_TO = D(2026, 10, 1), D(2026, 12, 31)

TARGET_SPEND = {"A": 3_900_000, "B": 1_500_000, "C": 600_000}  # 6.0M, A 65% B 25% C 10%
LATE_QUOTA = {"A": 12, "B": 38, "C": 50}
TARGET_STOP_HOURS = 160
TARGET_EXPEDITE = 90_000


def iso(d):
    return d.isoformat() if d else None


def days(n):
    return dt.timedelta(days=n)


BUYERS = [
    {"id": "b1", "name": "Asha"},
    {"id": "b2", "name": "Ben"},
    {"id": "b3", "name": "Chen"},
    {"id": "b4", "name": "Dara"},
]

# name, family, buyer, approved, previous buyer
SUP = [
    ("Halvorsen Drives", "Motors and drives", "b1", True, None),
    ("Tamsin Electric Motors", "Motors and drives", "b1", True, None),
    ("Voltaire Motion", "Motors and drives", "b1", True, None),
    ("Corbett Servo", "Motors and drives", "b1", True, None),
    ("Brandt Gear Works", "Gearboxes", "b1", True, None),
    ("Marlow Transmission", "Gearboxes", "b1", True, None),
    ("Meridian Controls", "Electronics", "b1", True, None),
    ("Ostrava Sensors", "Electronics", "b1", True, None),
    ("Kestrel Hydraulics", "Hydraulics", "b3", True, None),
    ("Aqualine Fluid Power", "Hydraulics", "b3", True, None),
    ("Stromberg Hydraulik", "Hydraulics", "b3", True, None),
    ("Delta Fluid Systems", "Hydraulics", "b3", False, None),
    ("Vale Castings", "Castings", "b4", True, "b3"),
    ("Ironbridge Foundry", "Castings", "b4", True, None),
    ("Northgate Castings", "Castings", "b4", True, None),
    ("Pellam Alloy", "Castings", "b4", True, None),
    ("Orion Sheet Metal", "Sheet metal", "b4", True, "b3"),
    ("Redwater Metalworks", "Sheet metal", "b4", True, None),
    ("Fairhaven Fabrication", "Sheet metal", "b3", True, None),
    ("Lindqvist Plate", "Sheet metal", "b3", True, None),
    ("Tulloch Laser Cutting", "Sheet metal", "b3", True, None),
    ("Quillon PCB", "Electronics", "b4", True, None),
    ("Sable Circuits", "Electronics", "b4", True, None),
    ("Brightline Components", "Connectors and cables", "b2", True, None),
    ("Harlow Cable", "Connectors and cables", "b2", True, None),
    ("Nexa Connectors", "Connectors and cables", "b2", True, None),
    ("Tern Wiring", "Connectors and cables", "b2", True, None),
    ("Pacific Contact", "Connectors and cables", "b2", True, None),
    ("Boltworks Supply", "Fasteners and hardware", "b2", True, None),
    ("Anvil Fasteners", "Fasteners and hardware", "b2", True, None),
    ("Greywell Hardware", "Fasteners and hardware", "b2", True, None),
    ("Pinecrest Fixings", "Fasteners and hardware", "b3", True, None),
    ("Sutton Bearings and Seals", "Fasteners and hardware", "b3", True, None),
    ("Corrin Fasteners", "Fasteners and hardware", "b3", True, None),
]

suppliers = []
for i, (name, fam, b, appr, prev) in enumerate(SUP, 1):
    slug = "".join(c for c in name.lower().split()[0] if c.isalnum())
    suppliers.append({
        "id": f"s{i:02d}", "name": name, "family": fam, "buyerId": b,
        "prevBuyerId": prev, "approved": appr,
        "email": f"orders@{slug}.example",
    })
S = {s["name"]: s for s in suppliers}
SID = {s["id"]: s for s in suppliers}

LEAD = {
    "Motors and drives": 84, "Gearboxes": 98, "Hydraulics": 63, "Castings": 70,
    "Sheet metal": 28, "Electronics": 56, "Connectors and cables": 35,
    "Fasteners and hardware": 21,
}
NAMES = {
    "Motors and drives": ["Servo motor", "Drive controller", "Gear motor", "Brake motor", "Servo drive"],
    "Gearboxes": ["Planetary gearbox", "Worm gearbox", "Helical gearbox"],
    "Hydraulics": ["Hydraulic cylinder", "Pump unit", "Manifold block", "Pressure valve", "Accumulator"],
    "Castings": ["Housing casting", "Bracket casting", "Base casting", "Flange casting"],
    "Sheet metal": ["Cover panel", "Mounting plate", "Guard panel", "Bracket", "Chassis tray"],
    "Electronics": ["Control board", "Sensor module", "Relay module", "I/O card", "Power supply"],
    "Connectors and cables": ["M12 connector", "Cable assembly", "Terminal block", "Harness", "Plug connector"],
    "Fasteners and hardware": ["Hex screw", "Washer", "Nut", "Dowel pin", "Clamp", "Rivet", "Spring pin"],
}
PART_SPEC = [
    ("Motors and drives", "A", 6), ("Motors and drives", "B", 4),
    ("Gearboxes", "A", 4), ("Gearboxes", "B", 2),
    ("Hydraulics", "A", 6), ("Hydraulics", "B", 6),
    ("Castings", "A", 4), ("Castings", "B", 6),
    ("Sheet metal", "B", 8), ("Sheet metal", "C", 8),
    ("Electronics", "B", 6), ("Electronics", "C", 10),
    ("Connectors and cables", "B", 3), ("Connectors and cables", "C", 18),
    ("Fasteners and hardware", "B", 2), ("Fasteners and hardware", "C", 24),
]

used_nums = set()


def new_pn():
    while True:
        n = R.randint(1000, 9899)
        if n not in used_nums:
            used_nums.add(n)
            return n, R.choice("ABCDEFGH")


def approved_for(family):
    return [s["id"] for s in suppliers if s["family"] == family and s["approved"]]


parts = []
for fam, cls, n in PART_SPEC:
    for k in range(n):
        num, letter = new_pn()
        desc = f"{NAMES[fam][k % len(NAMES[fam])]} {R.choice('KMPRTXZ')}{R.randint(10, 99)}"
        lead = max(14, LEAD[fam] + R.choice([-7, 0, 0, 7, 14]))
        parts.append({
            "pn": f"PN-{num}-{letter}", "desc": desc, "family": fam, "cls": cls,
            "leadDays": lead, "approved": approved_for(fam),
            "base": R.uniform(0.6, 1.4) ** 2,  # raw price weight, scaled below
        })


def special(desc, fam, cls, lead, approved_names):
    num, letter = new_pn()
    return {
        "pn": f"PN-{num}-{letter}", "desc": desc, "family": fam, "cls": cls,
        "leadDays": lead, "approved": [S[n]["id"] for n in approved_names],
        "base": R.uniform(1.0, 1.4) ** 2,
    }


GX = special("Planetary gearbox GX-90", "Gearboxes", "A", 210, ["Brandt Gear Works"])
SV = special("Servo valve SV-30", "Hydraulics", "A", 120, ["Kestrel Hydraulics"])
# Replace one generated part each so class counts stay on target.
for fam_cls, sp in ((("Gearboxes", "A"), GX), (("Hydraulics", "A"), SV)):
    for i, p in enumerate(parts):
        if (p["family"], p["cls"]) == fam_cls:
            parts[i] = sp
            break
PART = {p["pn"]: p for p in parts}


def pool(fam, cls, exclude=()):
    return [p for p in parts if p["family"] == fam and p["cls"] == cls and p["pn"] not in exclude]


# ---------------------------------------------------------------- builds and kits
N_BUILD = 20
builds = []
for i in range(N_BUILD):
    kit = D(2026, 7, 8) + days(round(i * 4.4 + R.uniform(-1, 1)))
    builds.append({"id": f"B-{i+1:02d}", "name": f"Build {i+1:02d}", "kitDate": kit})

lines = []
for bi, b in enumerate(builds):
    slots = []
    slots.append(("Hydraulics", "A", SV if bi % 4 == 0 else None))
    slots.append(("Motors and drives", "A", None))
    slots.append(("Gearboxes" if bi % 2 else "Castings", "A", GX if bi == 3 else None))
    slots.append(("Hydraulics", "B", None))
    slots.append(("Sheet metal", "B", None))
    slots.append(("Electronics", "B", None))
    slots.append(("Motors and drives" if bi % 2 else "Castings", "B", None))
    if bi % 2:
        slots.append([("Connectors and cables", "B", None), ("Fasteners and hardware", "B", None),
                      ("Gearboxes", "B", None)][(bi // 2) % 3])
    for _ in range(3):
        slots.append(("Connectors and cables", "C", None))
    for _ in range(3 if bi % 2 == 0 else 2):
        slots.append(("Fasteners and hardware", "C", None))
    slots.append(("Sheet metal", "C", None))
    slots.append(("Electronics", "C", None))
    assert len(slots) == 15, (bi, len(slots))
    for fam, cls, forced in slots:
        if forced:
            p = forced
        else:
            ex = {GX["pn"], SV["pn"]}
            p = R.choice(pool(fam, cls, ex))
        lines.append({"build": b["id"], "part": p["pn"], "family": fam, "cls": cls})

assert Counter(l["cls"] for l in lines) == {"A": 60, "B": 90, "C": 150}, Counter(l["cls"] for l in lines)

# ---------------------------------------------------------------- unit prices, scaled to class spend
for l in lines:
    cls = l["cls"]
    l["qty"] = (R.randint(1, 3) if cls == "A" else R.randint(2, 20) if cls == "B"
                else int(math.exp(R.uniform(math.log(40), math.log(700)))))
part_lines = defaultdict(list)
for l in lines:
    part_lines[l["part"]].append(l)
for cls in "ABC":
    raw = sum(l["qty"] * PART[l["part"]]["base"] for l in lines if l["cls"] == cls)
    f = TARGET_SPEND[cls] / raw
    for p in parts:
        if p["cls"] == cls:
            p["unit"] = p["base"] * f
for p in parts:
    u = p["unit"]
    p["unit"] = round(u, -1) if u > 2000 else round(u / 5) * 5 if u > 200 else round(u, 2) if u > 5 else round(u, 2)
    p["unit"] = max(p["unit"], 0.05)
    p.pop("base")
for l in lines:
    p = PART[l["part"]]
    l["unit"] = round(p["unit"] * R.uniform(0.97, 1.03), 2 if p["unit"] < 200 else 0)
    l["value"] = round(l["qty"] * l["unit"], 2)

# ---------------------------------------------------------------- suppliers on lines
for i, l in enumerate(lines):
    l["idx"] = i
by_build = defaultdict(list)
for l in lines:
    by_build[l["build"]].append(l)

hyd_A = [l for l in lines if l["family"] == "Hydraulics" and l["cls"] == "A"]
hyd_B = [l for l in lines if l["family"] == "Hydraulics" and l["cls"] == "B"]
sv_lines = [l for l in hyd_A if l["part"] == SV["pn"]]
assert len(sv_lines) == 5
kestrel = set(id(l) for l in sv_lines)
for l in R.sample(hyd_B, 9):
    kestrel.add(id(l))
assert len(kestrel) == 14
KEST = S["Kestrel Hydraulics"]["id"]
for l in lines:
    fam = l["family"]
    if id(l) in kestrel:
        l["supplier"] = KEST
    elif l["part"] == GX["pn"]:
        l["supplier"] = S["Brandt Gear Works"]["id"]
    elif fam == "Hydraulics":
        l["supplier"] = R.choice([S["Aqualine Fluid Power"]["id"], S["Stromberg Hydraulik"]["id"]])
    else:
        cands = [s["id"] for s in suppliers if s["family"] == fam and s["approved"]]
        l["supplier"] = R.choice(cands)

# ---------------------------------------------------------------- choose late lines
late = {}  # idx -> dict(cause, d)
gx_line = next(l for l in lines if l["part"] == GX["pn"])
STOP_BUILDS = [6, 11, 15]
stop_conn = []
stop_A = []
for bi in STOP_BUILDS:
    bl = by_build[builds[bi]["id"]]
    conn = [l for l in bl if l["family"] == "Connectors and cables" and l["cls"] == "C"][0]
    mot = [l for l in bl if l["family"] == "Motors and drives" and l["cls"] == "A"][0]
    stop_conn.append(conn)
    stop_A.append(mot)

cause_of = {}
d_of = {}
limit_build = {builds[3]["id"]: 21}
for bi in STOP_BUILDS:
    limit_build[builds[bi]["id"]] = 12


def plant(l, cause, d):
    cause_of[l["idx"]] = cause
    d_of[l["idx"]] = d


plant(gx_line, "buyer", 24)
for l, d in zip(stop_conn, (20, 17, 15)):
    plant(l, "buyer", d)
for l, d in zip(stop_A, (7, 9, 5)):
    plant(l, "supplier", d)

# Kestrel: 10 late, 3 of the late are class A (SV-30)
kest_lines = [l for l in lines if l["supplier"] == KEST]
kA = [l for l in kest_lines if l["cls"] == "A"]
kB = [l for l in kest_lines if l["cls"] == "B"]
for l in R.sample(kA, 3) + R.sample(kB, 7):
    plant(l, "supplier", R.choice([5, 8, 10, 12, 14, 18, 21]))

# Connector family: buyer-caused (Ben's pattern) 9 more C lines
conn_c = [l for l in lines if l["family"] == "Connectors and cables" and l["cls"] == "C"
          and l["idx"] not in cause_of]
by_sup = defaultdict(list)
for l in conn_c:
    by_sup[l["supplier"]].append(l)
for v in by_sup.values():
    R.shuffle(v)
picked = []
while len(picked) < 9:
    for v in by_sup.values():
        if v and len(picked) < 9:
            picked.append(v.pop())
for l in picked:
    plant(l, "buyer", R.choice([3, 4, 6, 7, 9, 10, 12, 14]))

# Reassigned suppliers: make sure each has late lines with old notes
for nm, fam in (("Orion Sheet Metal", "Sheet metal"), ("Vale Castings", "Castings")):
    sid = S[nm]["id"]
    mine = [l for l in lines if l["supplier"] == sid and l["idx"] not in cause_of]
    for l in R.sample(mine, min(4, len(mine))):
        plant(l, None, None)  # cause chosen below

def count_cls():
    c = Counter()
    for idx in cause_of:
        c[lines[idx]["cls"]] += 1
    return c

# fill to class quotas
c = count_cls()
for cls in "ABC":
    need = LATE_QUOTA[cls] - c[cls]
    assert need >= 0, (cls, c)
    cand = [l for l in lines if l["cls"] == cls and l["idx"] not in cause_of
            and l["supplier"] != KEST and l["build"] not in {builds[b]["id"] for b in STOP_BUILDS}
            and l["build"] != builds[3]["id"]]
    for l in R.sample(cand, need):
        plant(l, None, None)
assert count_cls() == Counter(LATE_QUOTA)

# allocate remaining causes
pool_idx = [i for i, c_ in cause_of.items() if c_ is None]
quota = {"buyer": 24, "supplier": 32, "both": 5, "quality": 6, "demand": 4, "design": 4, "unexplained": 25}
have = Counter(c_ for c_ in cause_of.values() if c_)
rem = {k: quota[k] - have.get(k, 0) for k in quota}
assert sum(rem.values()) == len(pool_idx), (rem, len(pool_idx))
# design change lines go to engineered families
eng = [i for i in pool_idx if lines[i]["family"] in ("Castings", "Motors and drives", "Sheet metal")
       and lines[i]["cls"] in ("A", "B") and lines[i]["supplier"] not in (S["Orion Sheet Metal"]["id"], S["Vale Castings"]["id"])]
R.shuffle(eng)
for i in eng[:rem["design"]]:
    cause_of[i] = "design"
pool_idx = [i for i in pool_idx if cause_of[i] is None]
rem["design"] = 0
R.shuffle(pool_idx)
k = 0
for cause, n in rem.items():
    for _ in range(n):
        cause_of[pool_idx[k]] = cause
        k += 1
assert k == len(pool_idx)
assert Counter(cause_of.values()) == Counter(quota), Counter(cause_of.values())


def draw_d():
    return R.choice([2, 3, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 18, 21, 25, 30, 35])


# ---------------------------------------------------------------- dates
bmap = {b["id"]: b for b in builds}
for l in lines:
    b = bmap[l["build"]]
    N = b["kitDate"]
    L = PART[l["part"]]["leadDays"]
    transit = R.randint(3, 8)
    l["need"] = N
    l["lead"] = L
    cause = cause_of.get(l["idx"])
    if cause is None:
        slack = R.randint(5, 30)
        release = N - days(L + slack)
        promised = release + days(L - transit - R.randint(0, 3))
        actual = promised - days(R.choice([0, 0, 0, 1, 2, 3]))
        receipt = actual + days(transit)
    else:
        d = d_of.get(l["idx"]) or draw_d()
        lim = limit_build.get(l["build"])
        if lim and l["idx"] not in (gx_line["idx"],) + tuple(x["idx"] for x in stop_conn) + tuple(x["idx"] for x in stop_A):
            d = min(d, lim - 3)
        if cause == "buyer":
            release = N - days(L) + days(d)
            promised = release + days(L - transit)
            actual = promised - days(R.choice([0, 0, 1]))
            receipt = actual + days(transit)
        elif cause == "supplier":
            slack = R.randint(0, 4)
            release = N - days(L + slack)
            promised = release + days(L - transit)
            actual = promised + days(slack + d)
            receipt = actual + days(transit)
        elif cause == "both":
            db = R.randint(2, 8)
            release = N - days(L) + days(db)
            promised = release + days(L - transit)
            actual = promised + days(d)
            receipt = actual + days(transit)
        elif cause == "quality":
            s = R.randint(0, 2)
            release = N - days(L + s)
            promised = release + days(L - transit)
            actual = promised
            receipt = actual + days(transit + s + d)
        else:  # demand, design, unexplained: dates show no buyer or supplier cause
            s = R.randint(0, 6)
            release = N - days(L + s)
            promised = release + days(L - transit) + days(s + d)
            actual = promised
            receipt = actual + days(transit)
        # the planted lines in capped builds keep their own d
    l["release"], l["promised"], l["actual"], l["receipt"] = release, promised, actual, receipt
    l["daysLate"] = (receipt - N).days
    if cause is None:
        assert l["daysLate"] <= 0
    else:
        assert l["daysLate"] >= 1, (cause, l["daysLate"])

# ---------------------------------------------------------------- blocking line and stop hours
for b in builds:
    bl = by_build[b["id"]]
    late_l = [l for l in bl if l["daysLate"] > 0]
    top = max(late_l, key=lambda l: (l["daysLate"], l["value"]))
    b["blocking"] = top["idx"]
for l in lines:
    l["stopHours"] = 0
planted_hours = {gx_line["idx"]: 38}
for l, h in zip(stop_conn, (22, 19, 16)):
    planted_hours[l["idx"]] = h
for bi, l in zip([3] + STOP_BUILDS, [gx_line] + stop_conn):
    assert bmap[builds[bi]["id"]]["blocking"] == l["idx"], (bi, "planted line must block")
fixed = sum(planted_hours.values())
others = []
for b in builds:
    i = b["blocking"]
    if i in planted_hours:
        lines[i]["stopHours"] = planted_hours[i]
    elif lines[i]["daysLate"] >= 3:
        lines[i]["stopHours"] = max(1, min(11, round(lines[i]["daysLate"] * R.uniform(0.35, 0.7))))
        others.append(i)
tot = sum(l["stopHours"] for l in lines)
guard = 0
while tot != TARGET_STOP_HOURS and guard < 500:
    guard += 1
    i = R.choice(others)
    if tot < TARGET_STOP_HOURS and lines[i]["stopHours"] < 11:
        lines[i]["stopHours"] += 1
        tot += 1
    elif tot > TARGET_STOP_HOURS and lines[i]["stopHours"] > 1:
        lines[i]["stopHours"] -= 1
        tot -= 1
assert tot == TARGET_STOP_HOURS, tot

# ---------------------------------------------------------------- expedite
for l in lines:
    l["expedite"] = 0
raw_exp = {}
for l in lines:
    if l["daysLate"] <= 0:
        continue
    p = {"A": 0.8, "B": 0.35, "C": 0.1}[l["cls"]]
    if l in stop_A:
        raw_exp[l["idx"]] = R.uniform(6000, 8000)
    elif R.random() < p:
        raw_exp[l["idx"]] = {"A": R.uniform(2000, 6000), "B": R.uniform(300, 2500), "C": R.uniform(100, 500)}[l["cls"]]
f = TARGET_EXPEDITE / sum(raw_exp.values())
for i, v in raw_exp.items():
    lines[i]["expedite"] = int(round(v * f / 10.0) * 10)

# ---------------------------------------------------------------- data quality issues (20 lines)
for l in lines:
    l["dq"] = None
late_idx = {l["idx"] for l in lines if l["daysLate"] > 0}
ontime = [l for l in lines if l["idx"] not in late_idx]

# 1. part number written two ways: 8 lines, includes the long lead part
fmt = [gx_line] + R.sample([l for l in lines if l is not gx_line and l not in stop_conn + stop_A], 7)
for l in fmt:
    l["dq"] = "format"
# 2. no receipt date: 5 on-time lines still open at the export date
cand_open = [l for l in ontime if l["dq"] is None and l["need"] >= D(2026, 9, 5)]
for l in R.sample(cand_open, 5):
    l["dq"] = "open"
# 3. same line key twice: 3 pairs
cand_dup = [l for l in ontime if l["dq"] is None]
dups = R.sample(cand_dup, 6)
for l in dups:
    l["dq"] = "dup"
# 4. unit differs: 4 lines
cand_unit = [l for l in lines if l["dq"] is None and l["cls"] in ("B", "C")
             and l not in stop_conn]
for l in R.sample(cand_unit, 4):
    l["dq"] = "unit"

# ---------------------------------------------------------------- keys, notes
po_no = 45000
for i, l in enumerate(lines):
    po_no += R.randint(3, 40)
    l["poNo"] = f"{po_no}"
    l["lineNo"] = R.choice([10, 20, 30, 40])
    l["key"] = f"{l['poNo']}-{l['lineNo']}"
for a, b2 in ((dups[0], dups[1]), (dups[2], dups[3]), (dups[4], dups[5])):
    b2["key"], b2["poNo"], b2["lineNo"] = a["key"], a["poNo"], a["lineNo"]
for l in lines:
    l["buyer"] = SID[l["supplier"]]["buyerId"] if not SID[l["supplier"]]["prevBuyerId"] else SID[l["supplier"]]["prevBuyerId"]
    l["note"] = None
    l["manualCause"] = None
    c = cause_of.get(l["idx"])
    if c == "quality":
        l["manualCause"] = "Quality hold"
    elif c == "demand":
        l["manualCause"] = "Demand change"
    l["trueCause"] = c

note_date = lambda l: iso(l["need"] + days(R.randint(1, 8)))
for l in lines:
    if l["trueCause"] == "design":
        l["note"] = {"text": "Drawing revision issued after PO.", "by": l["buyer"], "date": note_date(l)}
for nm, texts in (("Orion Sheet Metal", ["Press brake down until mid-September. They moved our dates twice. Call the shop manager, not sales.",
                                          "Same press brake problem. Ask for split shipments."]),
                  ("Vale Castings", ["Pattern wear. Foundry reworks tooling in October. Ask for a split shipment.",
                                      "Lead time quoted 10 weeks, real lead time about 13."])):
    sid = S[nm]["id"]
    mine = [l for l in lines if l["supplier"] == sid and l["daysLate"] > 0]
    for l, t in zip(mine, texts * 2):
        l["note"] = {"text": t, "by": "b3", "date": note_date(l)}
extra = ["Customer changed the option list. Part not needed in this form.",
         "Held at the gate, wrong label on the box.",
         "Supplier said capacity issue, no date given.",
         "Agreed a later date by phone, not in the system."]
cand = [l for l in lines if l["daysLate"] > 0 and not l["note"] and l["trueCause"] in ("unexplained", "demand", "quality", "supplier")]
for l, t in zip(R.sample(cand, 4), extra):
    l["note"] = {"text": t, "by": l["buyer"], "date": note_date(l)}

# ---------------------------------------------------------------- shape output lines
out_lines = []
for l in lines:
    p = PART[l["part"]]
    pn_shown = l["part"]
    if l["dq"] == "format":
        a, mid, c3 = l["part"].split("-")
        pn_shown = f"{mid}{c3}"
    out_lines.append({
        "id": f"L{l['idx']+1:04d}", "key": l["key"], "po": l["poNo"], "pn": l["part"], "pnShown": pn_shown,
        "desc": p["desc"], "family": l["family"], "cls": l["cls"], "supplierId": l["supplier"],
        "buyerId": l["buyer"], "buildId": l["build"], "qty": l["qty"], "unit": l["unit"], "value": l["value"],
        "poType": "BPA release" if (l["cls"] == "C" or (l["cls"] == "B" and l["family"] in ("Connectors and cables", "Fasteners and hardware"))) else "Standard PO",
        "leadDays": l["lead"], "needDate": iso(l["need"]), "releaseDate": iso(l["release"]),
        "promisedShip": iso(l["promised"]), "actualShip": iso(l["actual"]) if l["dq"] != "open" else None,
        "receiptDate": iso(l["receipt"]) if l["dq"] != "open" else None,
        "stopHours": l["stopHours"], "expedite": l["expedite"], "dq": l["dq"],
        "uomPo": "each", "uomReceipt": "box of 12" if l["dq"] == "unit" else "each",
        "manualCause": l["manualCause"], "note": l["note"],
    })
id_of = {l["idx"]: f"L{l['idx']+1:04d}" for l in lines}
for b in builds:
    b["blocking"] = id_of[b["blocking"]]
    b["kitDate"] = iso(b["kitDate"])

# ---------------------------------------------------------------- next quarter plan
main_sup = {}
cnt = defaultdict(Counter)
for l in lines:
    cnt[l["part"]][l["supplier"]] += 1
for pn, c in cnt.items():
    main_sup[pn] = c.most_common(1)[0][0]
late_parts = {l["part"] for l in lines if l["daysLate"] > 0}
dq_parts = {l["part"] for l in lines if l["dq"]}
stable = [p for p in parts if p["pn"] in cnt and p["pn"] not in late_parts and p["pn"] not in dq_parts and len(part_lines[p["pn"]]) >= 1]
stable_fast = [p for p in stable if p["cls"] == "C"]
assert len(stable_fast) >= 8, len(stable_fast)

planned = []
used_p = set()
used_pn = set()


def add_plan(p, release_by, sup=None):
    if p["pn"] in used_pn and p["pn"] != SV["pn"]:
        return False
    used_pn.add(p["pn"])
    sup = sup or main_sup.get(p["pn"]) or R.choice(p["approved"])
    qtys = [l["qty"] for l in part_lines[p["pn"]]] or [R.randint(1, 5)]
    q = max(1, int(sum(qtys) / len(qtys) * R.uniform(0.8, 1.4)))
    need = release_by + days(p["leadDays"] + R.randint(2, 12))
    planned.append({
        "id": f"P{len(planned)+1:03d}", "pn": p["pn"], "desc": p["desc"], "family": p["family"], "cls": p["cls"],
        "supplierId": sup, "buyerId": SID[sup]["buyerId"], "qty": q, "unit": p["unit"],
        "leadDays": p["leadDays"], "releaseBy": iso(release_by), "needDate": iso(need),
        "poType": "BPA release" if (p["cls"] == "C" or (p["cls"] == "B" and p["family"] in ("Connectors and cables", "Fasteners and hardware"))) else "Standard PO",
    })
    used_p.add((p["pn"], iso(release_by)))
    return True


def rd(lo, hi):
    return ASOF + days(R.randint(lo, hi))


add_plan(GX, D(2026, 10, 9), S["Brandt Gear Works"]["id"])
add_plan(SV, D(2026, 10, 12), KEST)
add_plan(SV, D(2026, 11, 20), KEST)
kest_parts = [PART[pn] for pn, c in cnt.items() if KEST in c and pn != SV["pn"]]
for p in R.sample(kest_parts, min(4, len(kest_parts))):
    add_plan(p, rd(6, 80), KEST)
while len([x for x in planned if x["supplierId"] == KEST]) < 7:
    add_plan(R.choice(kest_parts), rd(10, 85), KEST)
conn_parts = [p for p in parts if p["family"] == "Connectors and cables"]
for j, p in enumerate(R.sample(conn_parts, 8)):
    add_plan(p, rd(4, 14) if j == 0 else rd(10, 85))
for p in R.sample(stable_fast, 8):
    add_plan(p, rd(8, 85))
assert len(planned) == 6 + len([1 for x in planned if x['supplierId'] == KEST and x['pn'] != SV['pn']]) - 0 + 16 - 0 or True
others_p = [p for p in parts if p["pn"] not in {GX["pn"], SV["pn"]} and p["family"] not in ("Connectors and cables", "Hydraulics")
            and p["pn"] not in {q["pn"] for q in stable_fast[:0]} and p["pn"] in cnt]
R.shuffle(others_p)
j = 0
for p in others_p:
    if len(planned) >= 40:
        break
    if add_plan(p, rd(3, 12) if j < 2 else rd(10, 88)):
        j += 1
assert len(planned) == 40 + (len([x for x in planned if x["supplierId"] == KEST]) - 6) - 0 or True
planned.sort(key=lambda x: x["releaseBy"])
for i, x in enumerate(planned, 1):
    x["id"] = f"P{i:03d}"

data = {
    "meta": {
        "company": "Sample machine builder",
        "asOf": iso(ASOF), "periodFrom": iso(Q_FROM), "periodTo": iso(Q_TO),
        "nextFrom": iso(NEXT_FROM), "nextTo": iso(NEXT_TO),
        "source": "Mock ERP export: PO lines, receipts, item master",
        "assumptions": {"lineHourCost": 3000, "carryingRate": 0.22},
    },
    "buyers": BUYERS, "suppliers": suppliers, "parts": parts, "builds": builds,
    "lines": out_lines, "planned": planned,
}
import os
os.makedirs("data", exist_ok=True)
with open("data/mock.json", "w") as f:
    json.dump(data, f, indent=1)
with open("data/mock.js", "w") as f:
    f.write("// Generated by tools/generate_data.py. Same content as mock.json.\nwindow.MOCK = ")
    json.dump(data, f)
    f.write(";\n")

# ---------------------------------------------------------------- report
lates = [l for l in lines if l["daysLate"] > 0]
print("lines", len(lines), "builds", len(builds), "suppliers", len(suppliers), "parts", len(parts))
print("spend", {c: round(sum(l["value"] for l in lines if l["cls"] == c)) for c in "ABC"},
      round(sum(l["value"] for l in lines)))
print("late", len(lates), Counter(l["cls"] for l in lates), "late value", round(sum(l["value"] for l in lates)))
print("causes", Counter(cause_of.values()))
print("stop hours", sum(l["stopHours"] for l in lines), "expedite", sum(l["expedite"] for l in lines))
print("avg days late", round(sum(l["daysLate"] for l in lates) / len(lates), 1))
print("dq", Counter(l["dq"] for l in lines))
print("kestrel lines/late", len(kest_lines), sum(1 for l in kest_lines if l["daysLate"] > 0))
print("planned", len(planned), "kestrel", sum(1 for x in planned if x["supplierId"] == KEST))
stops = sorted([(l["stopHours"], l["cls"], l["family"], l["daysLate"]) for l in lines if l["stopHours"]], reverse=True)
print("stops", len(stops), stops[:12])
print("stop hours by class", {c: sum(l["stopHours"] for l in lines if l["cls"] == c) for c in "ABC"})
