#!/usr/bin/env python3
"""Checks run on every push. Exit code 1 if something is wrong."""
import json
import sys

errors = []
data = json.load(open("data/mock.json"))
js = open("data/mock.js").read()
prefix = "window.MOCK = "
start = js.index(prefix) + len(prefix)
if json.loads(js[start:].rstrip().rstrip(";")) != data:
    errors.append("data/mock.js does not match data/mock.json. Run tools/generate_data.py.")
sup = {s["id"] for s in data["suppliers"]}
parts = {p["pn"] for p in data["parts"]}
builds = {b["id"] for b in data["builds"]}
for l in data["lines"]:
    if l["supplierId"] not in sup:
        errors.append(f"{l['id']}: unknown supplier {l['supplierId']}")
    if l["pn"] not in parts:
        errors.append(f"{l['id']}: unknown part {l['pn']}")
    if l["buildId"] not in builds:
        errors.append(f"{l['id']}: unknown build {l['buildId']}")
    if l["receiptDate"] and l["releaseDate"] and l["receiptDate"] < l["releaseDate"]:
        errors.append(f"{l['id']}: received before release")
html = open("index.html").read()
if "Synthetically generated data" not in html:
    errors.append("index.html: synthetic data banner is missing")
for e in errors[:20]:
    print("FAIL:", e)
print(f"{len(data['lines'])} lines checked, {len(errors)} problems")
sys.exit(1 if errors else 0)
