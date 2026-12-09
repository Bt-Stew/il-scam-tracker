#!/usr/bin/env python3
"""Validate a shield status update and write shield-v2/status/<ID>.json.

Input comes from the GitHub event file (repository_dispatch client_payload, or
workflow_dispatch inputs). Nothing from the payload is ever put into a shell
command. Only these fields are stored: status, tier, display_name, domain,
paid_through. Exit code 1 means the payload was rejected and nothing was written.
"""
import json
import os
import re
import sys
from datetime import date

STATUSES = {"pending", "active", "past_due", "inactive", "canceled", "expired", "accredited"}
TIERS = {"local-scout", "local-guardian", "local-sentinel"}
ID_RE = re.compile(r"^SS-[A-Z0-9]{6}$")
HOST_RE = re.compile(r"^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def fail(msg):
    print("REJECTED: " + msg)
    sys.exit(1)


def clean(v):
    return "" if v is None else str(v).strip()


def main():
    with open(os.environ["GITHUB_EVENT_PATH"], encoding="utf-8") as f:
        event = json.load(f)
    p = event.get("client_payload") or event.get("inputs") or {}
    if not isinstance(p, dict):
        fail("payload is not an object")

    sid = clean(p.get("id")).upper()
    status = clean(p.get("status")).lower()
    tier = clean(p.get("tier")).lower()
    name = re.sub(r"\s+", " ", clean(p.get("display_name")))
    domain = clean(p.get("domain")).lower()
    paid = clean(p.get("paid_through"))

    if not ID_RE.match(sid):
        fail("id must look like SS-XXXXXX (6 letters or digits)")
    if status not in STATUSES:
        fail("status must be one of: " + ", ".join(sorted(STATUSES)))
    if status == "accredited" and not tier:
        tier = "local-scout"
    if tier and tier not in TIERS:
        fail("tier must be one of: " + ", ".join(sorted(TIERS)))
    if status in {"active", "past_due"} and not tier:
        fail("tier is required for active and past_due")
    if not name or len(name) > 80 or re.search(r"[<>\x00-\x1f\u2014\u2013]", name):
        fail("display_name must be 1 to 80 plain characters, no angle brackets, no dashes of the long kind")
    domain = re.sub(r"^www\.", "", domain)
    if status in {"active", "past_due", "accredited"} and not domain:
        fail("domain is required for active, past_due and accredited")
    if domain and not HOST_RE.match(domain):
        fail("domain must be a bare hostname such as example.com (no scheme, path or port)")
    if paid:
        if not DATE_RE.match(paid):
            fail("paid_through must be YYYY-MM-DD or empty")
        try:
            date.fromisoformat(paid)
        except ValueError:
            fail("paid_through is not a real date")

    record = {
        "status": status,
        "tier": tier,
        "display_name": name,
        "domain": domain,
        "paid_through": paid,
    }
    os.makedirs("shield-v2/status", exist_ok=True)
    path = "shield-v2/status/%s.json" % sid
    with open(path, "w", encoding="utf-8") as f:
        json.dump(record, f, indent=2, sort_keys=True, ensure_ascii=False)
        f.write("\n")
    print("Wrote %s (status=%s tier=%s)" % (path, status, tier or "none"))
    gho = os.environ.get("GITHUB_OUTPUT")
    if gho:
        with open(gho, "a", encoding="utf-8") as f:
            f.write("id=%s\nstatus=%s\n" % (sid, status))


if __name__ == "__main__":
    main()
