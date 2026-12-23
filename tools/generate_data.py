#!/usr/bin/env python3
"""Generate the synthetic data for scm-sim.

All data is invented. Run from the repo root:  python3 tools/generate_data.py
Writes data/mock.json (source) and data/mock.js (same data, so index.html also
works when opened from disk).

Dates are written around an anchor date (a Friday). The app moves every date
forward by whole weeks, so the data always ends at the current week and the
quarters roll. The last 13 weeks hold the planted patterns.
"""
import json
import math
import os
import random
import datetime as dt
from collections import defaultdict, Counter

R = random.Random(2026)
D = dt.date
ANCHOR = D(2026, 12, 11)
TARGET_PER_13W = {"A": 3_900_000, "B": 1_500_000}
# class C unit price range per family, in dollars (low, high)
C_PRICE = {
    "Fasteners and hardware": (0.05, 0.60),
    "Connectors and cables": (1.50, 8.00),
    "Sheet metal": (1.00, 6.00),
    "Electronics": (0.80, 6.00),
}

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
# What the item master says about each kind of part, next to its name.
ABOUT = {
    "Servo motor": "AC servo motor with encoder", "Drive controller": "Motor drive controller, cabinet mounted",
    "Gear motor": "Motor with built-in gear reducer", "Brake motor": "Motor with holding brake", "Servo drive": "Amplifier for servo motor",
    "Planetary gearbox": "Low-backlash planetary reducer", "Worm gearbox": "Right-angle worm reducer", "Helical gearbox": "Inline helical reducer",
    "Hydraulic cylinder": "Double-acting press cylinder", "Pump unit": "Hydraulic pump with motor", "Manifold block": "Machined block for valves",
    "Pressure valve": "Pressure relief valve", "Accumulator": "Pressure storage vessel", "Servo valve": "Flow control valve for press cylinder",
    "Housing casting": "Cast iron gearbox housing", "Bracket casting": "Cast iron support bracket", "Base casting": "Cast iron machine base",
    "Flange casting": "Cast iron mounting flange", "Cover panel": "Painted steel cover", "Mounting plate": "Laser-cut steel plate",
    "Guard panel": "Safety guard, painted steel", "Bracket": "Bent steel bracket", "Chassis tray": "Folded tray for electronics",
    "Control board": "Circuit board for machine control", "Sensor module": "Position sensor with cable", "Relay module": "Safety relay, rail mounted",
    "I/O card": "Input and output card for controller", "Power supply": "24 V DC supply, rail mounted",
    "M12 connector": "Round sensor connector, screw lock", "Cable assembly": "Cable cut to length with connectors",
    "Terminal block": "Wire terminal, rail mounted", "Harness": "Wire harness for control cabinet", "Plug connector": "Multi-pin plug for cabinet wiring",
    "Hex screw": "Hex head screw, zinc plated", "Washer": "Flat washer, zinc plated", "Nut": "Hex nut, zinc plated",
    "Dowel pin": "Hardened steel locating pin", "Clamp": "Steel clamp for hoses and cables", "Rivet": "Blind rivet, aluminium", "Spring pin": "Slotted steel pin",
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



def pool(fam, cls, exclude=()):
    return [p for p in parts if p["family"] == fam and p["cls"] == cls and p["pn"] not in exclude]


KEST = S["Kestrel Hydraulics"]["id"]
BRANDT = S["Brandt Gear Works"]["id"]


# ---------------------------------------------------------------- builds and kit slots
def slots_for(b):
    bi = b["alt"]
    s = [("Hydraulics", "A", SV if b["sv"] else None),
         ("Motors and drives", "A", None),
         ("Gearboxes" if bi % 2 else "Castings", "A", GX if b["gx"] else None),
         ("Hydraulics", "B", None), ("Sheet metal", "B", None), ("Electronics", "B", None),
         ("Motors and drives" if bi % 2 else "Castings", "B", None)]
    if bi % 2:
        s.append([("Connectors and cables", "B", None), ("Fasteners and hardware", "B", None),
                  ("Gearboxes", "B", None)][(bi // 2) % 3])
    s += [("Connectors and cables", "C", None)] * 3
    s += [("Fasteners and hardware", "C", None)] * (3 if bi % 2 == 0 else 2)
    s += [("Sheet metal", "C", None), ("Electronics", "C", None)]
    assert len(s) == 15
    return s


def make_builds(n, start, step, gx_idx, prefix_start):
    out = []
    for i in range(n):
        kit = start + days(round(i * step + R.uniform(-1, 1)))
        out.append({"id": f"B-{prefix_start + i}", "kitDate": kit, "alt": i,
                    "gx": i in gx_idx, "sv": i % 4 == 0})
    return out


def make_lines(builds):
    out = []
    for b in builds:
        for fam, cls, forced in slots_for(b):
            p = forced or R.choice(pool(fam, cls, {GX["pn"], SV["pn"]}))
            out.append({"build": b["id"], "part": p["pn"], "family": fam, "cls": cls})
    return out


def assign_suppliers(lines, kest_b_share):
    for l in lines:
        fam = l["family"]
        if l["part"] == SV["pn"]:
            l["supplier"] = KEST
        elif l["part"] == GX["pn"]:
            l["supplier"] = BRANDT
        elif fam == "Hydraulics":
            if l["cls"] == "B" and R.random() < kest_b_share:
                l["supplier"] = KEST
            else:
                l["supplier"] = R.choice([S["Aqualine Fluid Power"]["id"], S["Stromberg Hydraulik"]["id"]])
        else:
            l["supplier"] = R.choice([s["id"] for s in suppliers if s["family"] == fam and s["approved"]])


def set_qty(lines):
    for l in lines:
        c = l["cls"]
        l["qty"] = (R.randint(1, 3) if c == "A" else R.randint(2, 20) if c == "B"
                    else int(math.exp(R.uniform(math.log(40), math.log(700)))))


# ---------------------------------------------------------------- past: 42 builds, 27 weeks
N_PAST = 42
past_builds = make_builds(N_PAST, ANCHOR - days(189), 4.45, {3, 17, 25, 35}, 101)
RECENT_FROM = N_PAST - 20          # last 20 builds are the rolling 13 weeks
recent_ids = {b["id"] for b in past_builds[RECENT_FROM:]}
past = make_lines(past_builds)
assign_suppliers(past, 0.45)
set_qty(past)

# prices: scale class A and B part prices so 20 builds of class X are worth TARGET[X]
for cls in "AB":
    raw = sum(l["qty"] * PART[l["part"]]["base"] for l in past if l["cls"] == cls)
    f = TARGET_PER_13W[cls] * (N_PAST / 20) / raw
    for p in parts:
        if p["cls"] == cls:
            p["unit"] = p["base"] * f
# class C: a fixed price range per part family. The base weight sets the place
# in the range (log scale). No new random draws, so the rest of the data stays the same.
BASE_MIN, BASE_MAX = 0.6 ** 2, 1.4 ** 2
for p in parts:
    if p["cls"] == "C":
        lo, hi = C_PRICE[p["family"]]
        t = (p["base"] - BASE_MIN) / (BASE_MAX - BASE_MIN)
        p["unit"] = lo * (hi / lo) ** t
for p in parts:
    u = p["unit"]
    p["unit"] = max(0.05, round(u, -1) if u > 2000 else round(u / 5) * 5 if u > 200 else round(u, 2))
    p.pop("base")


def price(l):
    p = PART[l["part"]]
    l["unit"] = round(p["unit"] * R.uniform(0.97, 1.03), 2 if p["unit"] < 200 else 0)
    l["value"] = round(l["qty"] * l["unit"], 2)


for l in past:
    price(l)
for i, l in enumerate(past):
    l["idx"] = i
bmap = {b["id"]: b for b in past_builds}
by_build = defaultdict(list)
for l in past:
    by_build[l["build"]].append(l)

cause_of, d_of = {}, {}


def plant(l, cause, d):
    cause_of[l["idx"]] = cause
    d_of[l["idx"]] = d


def late_block(block_builds, quota, planted):
    ids = {b["id"] for b in block_builds}
    blk = [l for l in past if l["build"] in ids]
    special_builds = set()
    fixed_d = set()
    limits = {}
    if planted:
        gx_b = block_builds[3]
        gx_line = next(l for l in by_build[gx_b["id"]] if l["part"] == GX["pn"])
        plant(gx_line, "buyer", 24)
        fixed_d.add(gx_line["idx"])
        limits[gx_b["id"]] = 21
        special_builds.add(gx_b["id"])
        for r, (dc, da) in zip((6, 11, 15), ((20, 7), (17, 9), (15, 5))):
            b = block_builds[r]
            conn = [l for l in by_build[b["id"]] if l["family"] == "Connectors and cables" and l["cls"] == "C"][0]
            mot = [l for l in by_build[b["id"]] if l["family"] == "Motors and drives" and l["cls"] == "A"][0]
            plant(conn, "buyer", dc)
            plant(mot, "supplier", da)
            fixed_d |= {conn["idx"], mot["idx"]}
            limits[b["id"]] = 12
            special_builds.add(b["id"])
            STOP_CONN.append(conn)
            STOP_A.append(mot)
    # Kestrel: about 70% late
    kl = [l for l in blk if l["supplier"] == KEST and l["idx"] not in cause_of]
    n_late = round(0.7 * len(kl))
    kA = [l for l in kl if l["cls"] == "A"]
    kB = [l for l in kl if l["cls"] == "B"]
    nA = min(len(kA), 3)
    for l in R.sample(kA, nA) + R.sample(kB, min(len(kB), n_late - nA)):
        plant(l, "supplier", R.choice([5, 8, 10, 12, 14, 18, 21]))
    # connectors released late by the buyer, spread across suppliers
    conn_c = [l for l in blk if l["family"] == "Connectors and cables" and l["cls"] == "C" and l["idx"] not in cause_of]
    by_sup = defaultdict(list)
    for l in conn_c:
        by_sup[l["supplier"]].append(l)
    for v in by_sup.values():
        R.shuffle(v)
    want = 9 if planted else 7
    picked = []
    while len(picked) < want:
        for v in by_sup.values():
            if v and len(picked) < want:
                picked.append(v.pop())
    for l in picked:
        plant(l, "buyer", R.choice([3, 4, 6, 7, 9, 10, 12, 14]))
    if planted:
        for nm in ("Orion Sheet Metal", "Vale Castings"):
            mine = [l for l in blk if l["supplier"] == S[nm]["id"] and l["idx"] not in cause_of]
            for l in R.sample(mine, min(4, len(mine))):
                plant(l, None, None)
    # fill class quotas
    have = Counter(past[i]["cls"] for i in cause_of if past[i]["build"] in ids)
    for cls in "ABC":
        need = quota[cls] - have[cls]
        assert need >= 0, (cls, have)
        cand = [l for l in blk if l["cls"] == cls and l["idx"] not in cause_of and l["supplier"] != KEST
                and l["build"] not in special_builds]
        for l in R.sample(cand, need):
            plant(l, None, None)
    # causes for the rest
    mine = [i for i in cause_of if past[i]["build"] in ids]
    total = len(mine)
    if planted:
        target = {"buyer": 24, "supplier": 32, "both": 5, "quality": 6, "demand": 4, "design": 4, "unexplained": 25}
    else:
        share = {"buyer": .24, "supplier": .33, "both": .05, "quality": .07, "demand": .05, "design": 0}
        target = {k: round(v * total) for k, v in share.items()}
        target["unexplained"] = total - sum(target.values())
    got = Counter(cause_of[i] for i in mine if cause_of[i])
    rem = {k: max(0, target[k] - got.get(k, 0)) for k in target}
    open_pool = [i for i in mine if cause_of[i] is None]
    over = sum(rem.values()) - len(open_pool)
    while over > 0:  # trim from the biggest buckets
        k = max(rem, key=rem.get)
        rem[k] -= 1
        over -= 1
    rem["unexplained"] += len(open_pool) - sum(rem.values())
    if rem.get("design"):
        eng = [i for i in open_pool if past[i]["family"] in ("Castings", "Motors and drives", "Sheet metal")
               and past[i]["cls"] in ("A", "B")
               and past[i]["supplier"] not in (S["Orion Sheet Metal"]["id"], S["Vale Castings"]["id"])]
        for i in R.sample(eng, rem["design"]):
            cause_of[i] = "design"
        open_pool = [i for i in open_pool if cause_of[i] is None]
        rem["design"] = 0
    R.shuffle(open_pool)
    k = 0
    for c, n in rem.items():
        for _ in range(n):
            cause_of[open_pool[k]] = c
            k += 1
    assert k == len(open_pool)
    return limits, fixed_d


STOP_CONN, STOP_A = [], []
lim_old, fix_old = late_block(past_builds[:RECENT_FROM], {"A": 10, "B": 38, "C": 46}, planted=False)
lim_new, fix_new = late_block(past_builds[RECENT_FROM:], {"A": 12, "B": 38, "C": 50}, planted=True)
LIMITS = {**lim_old, **lim_new}
FIXED_D = fix_old | fix_new


def draw_d():
    return R.choice([2, 3, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 18, 21, 25, 30, 35])


for l in past:
    N = bmap[l["build"]]["kitDate"]
    L = PART[l["part"]]["leadDays"]
    transit = R.randint(3, 8)
    l.update(need=N, lead=L, transit=transit)
    cause = cause_of.get(l["idx"])
    if cause is None:
        slack = R.randint(5, 30)
        release = N - days(L + slack)
        promised = release + days(L - transit - R.randint(0, 3))
        actual = promised - days(R.choice([0, 0, 0, 1, 2, 3]))
        receipt = actual + days(transit)
    else:
        d = d_of.get(l["idx"]) or draw_d()
        lim = LIMITS.get(l["build"])
        if lim and l["idx"] not in FIXED_D:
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
            release = N - days(L) + days(R.randint(2, 8))
            promised = release + days(L - transit)
            actual = promised + days(d)
            receipt = actual + days(transit)
        elif cause == "quality":
            s = R.randint(0, 2)
            release = N - days(L + s)
            promised = release + days(L - transit)
            actual = promised
            receipt = actual + days(transit + s + d)
        else:  # demand, design, unexplained: the dates show no buyer or supplier cause
            s = R.randint(0, 6)
            release = N - days(L + s)
            promised = release + days(L - transit) + days(s + d)
            actual = promised
            receipt = actual + days(transit)
    if actual > ANCHOR:
        actual = None
    if actual is None or receipt > ANCHOR:
        receipt = None  # still open at the export date
    l.update(release=release, promised=promised, actual=actual, receipt=receipt)
    l["daysLate"] = (receipt - N).days if receipt else (ANCHOR - N).days if cause else 0
    if cause is None:
        assert receipt is not None and l["daysLate"] <= 0
    l["trueCause"] = cause

# ---------------------------------------------------------------- stops and expedite, per block
for l in past:
    l["stopHours"] = 0
    l["expedite"] = 0


def stops_for(block_builds, target, planted_hours):
    others = []
    for b in block_builds:
        late_l = [l for l in by_build[b["id"]] if l["daysLate"] > 0 and l["receipt"]]
        if not late_l:
            b["blocking"] = None
            continue
        top = max(late_l, key=lambda l: (l["daysLate"], l["value"]))
        b["blocking"] = top["idx"]
        if top["idx"] in planted_hours:
            top["stopHours"] = planted_hours[top["idx"]]
        elif top["daysLate"] >= 3:
            top["stopHours"] = max(1, min(11, round(top["daysLate"] * R.uniform(0.35, 0.7))))
            others.append(top)
    for i in planted_hours:
        assert any(b.get("blocking") == i for b in block_builds), "planted line must block its build"
    tot = sum(by["stopHours"] for b in block_builds for by in by_build[b["id"]])
    guard = 0
    while tot != target and guard < 2000 and others:
        guard += 1
        l = R.choice(others)
        if tot < target and l["stopHours"] < 11:
            l["stopHours"] += 1
            tot += 1
        elif tot > target and l["stopHours"] > 1:
            l["stopHours"] -= 1
            tot -= 1
    return tot


gx_recent = next(l for l in by_build[past_builds[RECENT_FROM + 3]["id"]] if l["part"] == GX["pn"])
ph = {gx_recent["idx"]: 38}
for l, h in zip(STOP_CONN, (22, 19, 16)):
    ph[l["idx"]] = h
h_new = stops_for(past_builds[RECENT_FROM:], 160, ph)
h_old = stops_for(past_builds[:RECENT_FROM], 140, {})


def expedite_for(block_ids, target):
    raw = {}
    for l in past:
        if l["build"] not in block_ids or l["daysLate"] <= 0:
            continue
        p = {"A": 0.8, "B": 0.35, "C": 0.1}[l["cls"]]
        if l in STOP_A:
            raw[l["idx"]] = R.uniform(6000, 8000)
        elif R.random() < p:
            raw[l["idx"]] = {"A": R.uniform(2000, 6000), "B": R.uniform(300, 2500), "C": R.uniform(100, 500)}[l["cls"]]
    f = target / sum(raw.values())
    for i, v in raw.items():
        past[i]["expedite"] = int(round(v * f / 10.0) * 10)


expedite_for(recent_ids, 90_000)
expedite_for({b["id"] for b in past_builds[:RECENT_FROM]}, 80_000)

# ---------------------------------------------------------------- data issues, in the recent block only
for l in past:
    l["dq"] = None
recent = [l for l in past if l["build"] in recent_ids]
fmt = [gx_recent] + R.sample([l for l in recent if l is not gx_recent and l not in STOP_CONN + STOP_A and l["receipt"]], 7)
for l in fmt:
    l["dq"] = "format"
ontime = [l for l in recent if l["dq"] is None and l["daysLate"] <= 0]
dups = R.sample(ontime, 6)
for l in dups:
    l["dq"] = "dup"
for l in R.sample([l for l in recent if l["dq"] is None and l["cls"] in ("B", "C") and l not in STOP_CONN and l["receipt"]], 4):
    l["dq"] = "unit"

# ---------------------------------------------------------------- forward: 40 builds, 28 weeks
fwd_builds = make_builds(40, ANCHOR + days(3), 4.6, {3, 21}, 101 + N_PAST)
fwd = make_lines(fwd_builds)
assign_suppliers(fwd, 0.45)
set_qty(fwd)
for l in fwd:
    price(l)
fb = {b["id"]: b for b in fwd_builds}
fby = defaultdict(list)
for l in fwd:
    fby[l["build"]].append(l)
# two near builds where a cheap connector is at risk while the class A part is on track
near = [b for b in fwd_builds if 6 <= (b["kitDate"] - ANCHOR).days <= 26]
risk_conn = set()
for b in near[1:3]:
    c = [l for l in fby[b["id"]] if l["family"] == "Connectors and cables" and l["cls"] == "C"][0]
    risk_conn.add(id(c))
gx_fwd = next(l for l in fby[fwd_builds[3]["id"]] if l["part"] == GX["pn"])
for l in fwd:
    N = fb[l["build"]]["kitDate"]
    L = PART[l["part"]]["leadDays"]
    transit = R.randint(3, 8)
    rb = N - days(L)
    l.update(need=N, lead=L, transit=transit, releaseBy=rb, trueCause=None, stopHours=0, expedite=0, dq=None, daysLate=0)
    l["release"] = l["promised"] = l["actual"] = l["receipt"] = None
    if rb > ANCHOR:
        continue  # planned, not released yet
    if l is gx_fwd:
        release = rb + days(20)
    elif l["family"] == "Connectors and cables" and R.random() < 0.25:
        release = min(ANCHOR, rb + days(R.randint(3, 12)))
    else:
        release = rb - days(R.randint(0, 10))
    promised = release + days(L - transit - R.randint(0, 3))
    if id(l) in risk_conn:
        promised = N - days(transit) + days(R.randint(4, 9))
    elif l["supplier"] == KEST and R.random() < 0.5:
        promised += days(R.randint(5, 18))
    elif R.random() < 0.06:
        promised += days(R.randint(3, 10))
    l["release"], l["promised"] = release, promised
    if promised + days(transit) <= ANCHOR:
        l["actual"] = promised - days(R.choice([0, 0, 1]))
        l["receipt"] = l["actual"] + days(transit)

# ---------------------------------------------------------------- PO numbers: one PO per supplier per release week
allines = past + fwd
for i, l in enumerate(allines):
    l["uid"] = f"L{i+1:04d}"
released = sorted([l for l in allines if l["release"]], key=lambda l: (l["release"], l["supplier"]))
po_of = {}
po_no = 4500100
for l in released:
    k = (l["supplier"], l["release"].isocalendar()[:2])
    if k not in po_of:
        po_no += R.randint(1, 4)
        po_of[k] = [str(po_no), 0]
    po_of[k][1] += 10
    l["poNo"], l["lineNo"] = po_of[k][0], po_of[k][1]
    l["key"] = f"{l['poNo']}-{l['lineNo']}"
for l in allines:
    if not l["release"]:
        l["poNo"] = l["lineNo"] = l["key"] = None
for a, b2 in ((dups[0], dups[1]), (dups[2], dups[3]), (dups[4], dups[5])):
    b2["key"], b2["poNo"], b2["lineNo"] = a["key"], a["poNo"], a["lineNo"]

# ---------------------------------------------------------------- buyers and notes
for l in allines:
    sup = SID[l["supplier"]]
    old = sup["prevBuyerId"] and l["release"] and l["release"] < ANCHOR - days(60)
    l["buyer"] = sup["prevBuyerId"] if (sup["prevBuyerId"] and (l in past or old)) else sup["buyerId"]
    l["note"] = None
    l["manualCause"] = {"quality": "Quality hold", "demand": "Demand change"}.get(l["trueCause"])
nd = lambda l: iso(min(ANCHOR, l["need"] + days(R.randint(1, 8))))
for l in recent:
    if l["trueCause"] == "design":
        l["note"] = {"text": "Drawing revision issued after PO.", "by": l["buyer"], "date": nd(l)}
for nm, texts in (("Orion Sheet Metal", ["Press brake down until mid-September. They moved our dates twice. Call the shop manager, not sales.",
                                          "Same press brake problem. Ask for split shipments."]),
                  ("Vale Castings", ["Pattern wear. Foundry reworks tooling. Ask for a split shipment.",
                                      "Lead time quoted 10 weeks, real lead time about 13."])):
    mine = [l for l in past if l["supplier"] == S[nm]["id"] and l["daysLate"] > 0]
    for l, t in zip(mine[-4:], texts * 2):
        l["note"] = {"text": t, "by": "b3", "date": nd(l)}
extra = ["Customer changed the option list. Part not needed in this form.",
         "Held at the gate, wrong label on the box.",
         "Supplier said capacity issue, no date given.",
         "Agreed a later date by phone, not in the system."]
cand = [l for l in recent if l["daysLate"] > 0 and not l["note"] and l["trueCause"] in ("unexplained", "demand", "quality", "supplier")]
for l, t in zip(R.sample(cand, 4), extra):
    l["note"] = {"text": t, "by": l["buyer"], "date": nd(l)}


# ---------------------------------------------------------------- output
def bpa(cls, fam):
    return cls == "C" or (cls == "B" and fam in ("Connectors and cables", "Fasteners and hardware"))


out_lines = []
for l in allines:
    p = PART[l["part"]]
    shown = l["part"]
    if l["dq"] == "format":
        _, mid, c3 = l["part"].split("-")
        shown = f"{mid}{c3}"
    out_lines.append({
        "id": l["uid"], "key": l["key"], "po": l["poNo"], "pn": l["part"], "pnShown": shown,
        "desc": p["desc"], "family": l["family"], "cls": l["cls"], "supplierId": l["supplier"],
        "buyerId": l["buyer"], "buildId": l["build"], "qty": l["qty"], "unit": l["unit"], "value": l["value"],
        "poType": "BPA release" if bpa(l["cls"], l["family"]) else "Standard PO",
        "leadDays": l["lead"], "transitDays": l["transit"], "needDate": iso(l["need"]),
        "releaseBy": iso(l["need"] - days(l["lead"])), "releaseDate": iso(l["release"]),
        "promisedShip": iso(l["promised"]), "actualShip": iso(l["actual"]), "receiptDate": iso(l["receipt"]),
        "stopHours": l["stopHours"], "expedite": l["expedite"], "dq": l["dq"],
        "uomPo": "each", "uomReceipt": "box of 12" if l["dq"] == "unit" else "each",
        "manualCause": l["manualCause"], "note": l["note"],
    })
uid = {l["idx"]: l["uid"] for l in past}
builds_out = []
for b in past_builds + fwd_builds:
    builds_out.append({"id": b["id"], "kitDate": iso(b["kitDate"]),
                       "blocking": uid.get(b.get("blocking")) if b.get("blocking") is not None else None})

# ---------------------------------------------------------------- personas data (separate random stream, so lines above stay the same)
R2 = random.Random(77)
MODELS = [
    {"id": "M-200", "name": "Compact press M-200", "share": 0.45, "bias": -0.10},
    {"id": "M-300", "name": "Standard press M-300", "share": 0.35, "bias": 0.02},
    {"id": "M-450", "name": "Heavy press M-450", "share": 0.20, "bias": 0.30},
]
for b in builds_out:
    x = R2.random()
    b["model"] = "M-200" if x < 0.45 else "M-300" if x < 0.80 else "M-450"
REGION = {"Motors and drives": ["Overseas", "Regional"], "Gearboxes": ["Overseas"], "Hydraulics": ["Regional", "Overseas"],
          "Castings": ["Overseas", "Regional"], "Sheet metal": ["Local"], "Electronics": ["Overseas", "Regional"],
          "Connectors and cables": ["Regional", "Local"], "Fasteners and hardware": ["Local", "Regional"]}
for s_ in suppliers:
    s_["region"] = R2.choice(REGION[s_["family"]])
SIZE = {"Motors and drives": "Medium", "Gearboxes": "Large", "Hydraulics": "Medium", "Castings": "Large",
        "Sheet metal": "Large", "Electronics": "Small", "Connectors and cables": "Small", "Fasteners and hardware": "Small"}
for p_ in parts:
    c = p_["cls"]
    p_["about"] = ABOUT[p_["desc"].rsplit(" ", 1)[0]]
    p_["size"] = SIZE[p_["family"]]
    p_["moq"] = 1 if c == "A" else R2.choice([10, 20, 25, 50]) if c == "B" else R2.choice([500, 1000, 2000, 5000])
    p_["breaks"] = [] if c == "A" else [
        {"qty": p_["moq"] * 2, "discount": R2.choice([0.02, 0.03, 0.05])},
        {"qty": p_["moq"] * 4, "discount": R2.choice([0.06, 0.08, 0.10, 0.12])},
    ]

data = {
    "meta": {
        "company": "Sample machine builder", "anchor": iso(ANCHOR),
        "source": "Synthetic ERP export: PO lines, receipts, item master",
        "assumptions": {"lineHourCost": 3000, "carryingRate": 0.22},
    },
    "models": MODELS, "buyers": BUYERS, "suppliers": suppliers, "parts": parts, "builds": builds_out, "lines": out_lines,
}
os.makedirs("data", exist_ok=True)
with open("data/mock.json", "w") as f:
    json.dump(data, f, indent=1)
with open("data/mock.js", "w") as f:
    f.write("// Generated by tools/generate_data.py. Same content as mock.json.\nwindow.MOCK = ")
    json.dump(data, f, separators=(",", ":"))
    f.write(";\n")

# ---------------------------------------------------------------- report
rl = [l for l in recent]
late = [l for l in rl if l["daysLate"] > 0]
print("lines past", len(past), "forward", len(fwd), "recent", len(rl))
print("recent spend", {c: round(sum(l["value"] for l in rl if l["cls"] == c)) for c in "ABC"})
print("recent late", len(late), Counter(l["cls"] for l in late), "open overdue", sum(1 for l in late if not l["receipt"]))
print("recent causes", Counter(l["trueCause"] for l in late))
print("stop hours recent/old", h_new, h_old)
print("kestrel recent", sum(1 for l in rl if l["supplier"] == KEST), sum(1 for l in late if l["supplier"] == KEST))
print("dq", Counter(l["dq"] for l in past))
fr = [l for l in fwd if l["release"]]
print("fwd released", len(fr), "received", sum(1 for l in fr if l["receipt"]), "planned", len(fwd) - len(fr))
risk = [l for l in fr if not l["receipt"] and l["promised"] + days(l["transit"]) > l["need"]]
print("fwd at risk", len(risk), Counter(SID[l["supplier"]]["name"] for l in risk).most_common(4))
print("POs", len({l["poNo"] for l in allines if l["poNo"]}))
