"""Offline research only. Run inside the private directory with the eight dump tables."""

from pathlib import Path
from collections import defaultdict
import json, re
import urllib.parse as url


def connect():
    import duckdb

    base = Path.cwd()
    d = duckdb.connect(
        config={
            "threads": 6,
            "memory_limit": "2GB",
            "max_temp_directory_size": "4GB",
            "temp_directory": str(base / "scratch"),
            "enable_external_access": True,
            "autoinstall_known_extensions": False,
            "autoload_known_extensions": False,
        }
    )
    for name, n in dict(
        url=5,
        recording=9,
        isrc=5,
        l_recording_url=9,
        link=11,
        link_type=16,
        link_attribute=3,
        link_attribute_type=8,
    ).items():
        cols = {f"c{i}": "VARCHAR" for i in range(n)}
        d.execute(
            f"""create view mb_{name} as select * from read_csv('{name}.zst', columns={cols},delim='\t',quote='',escape='',header=false,auto_detect=false,compression='zstd',parallel=false)"""
        )
    return d


def index(d):
    d.execute(
        r"""create table yt as select c0::bigint uid,c2 addr from mb_url where contains(lower(c2),'youtu')"""
    )
    d.execute(
        """copy (select yt.uid,addr,r.c2::bigint rid,t.c6 kind,a.c0 is not null flagged,l.c10 ended from yt left join mb_l_recording_url r on yt.uid=r.c3::bigint left join mb_link l on r.c1=l.c0 left join mb_link_type t on l.c1=t.c0 and t.c4='recording' and t.c5='url' left join (select distinct c0 from mb_link_attribute where c1 in (select c0 from mb_link_attribute_type where c5='video')) a on r.c1=a.c0) to 'youtube.parquet' (format parquet)"""
    )


def video(addr):
    try:
        u = url.urlsplit(addr)
    except ValueError:
        return
    host = (u.hostname or "").lower()
    if u.scheme not in ("http", "https"):
        return
    parts = u.path.strip("/").split("/")
    if host in ("youtu.be", "www.youtu.be") and len(parts) == 1:
        v = parts[0]
    elif host in (
        "youtube.com",
        "www.youtube.com",
        "music.youtube.com",
        "m.youtube.com",
        "www.youtube-nocookie.com",
        "youtube-nocookie.com",
    ):
        if parts == ["watch"]:
            vs = url.parse_qs(u.query, keep_blank_values=True).get("v", [])
            if len(vs) != 1:
                return
            v = vs[0]
        elif len(parts) == 2 and parts[0] in ("shorts", "live", "embed", "v"):
            v = parts[1]
        else:
            return
    else:
        return
    if re.fullmatch("[A-Za-z0-9_-]{11}", v):
        return v


def details(d, edges):
    ids = {rid for es in edges.values() for rid, *_ in es}
    d.execute("create temp table wanted(rid varchar)")
    d.executemany("insert into wanted values (?)", [(str(i),) for i in ids])
    codes = defaultdict(set)
    for rid, code in d.sql(
        "select c1::bigint,c2 from mb_isrc where c1 in (select rid from wanted)"
    ).fetchall():
        codes[rid].add(code)
    shared = set()
    for code, n in d.sql(
        "select c2,count(distinct c1) from mb_isrc where c2 in (select c2 from mb_isrc where c1 in (select rid from wanted)) group by c2"
    ).fetchall():
        if n > 1:
            shared.add(code)
    videoFlags = dict(
        d.sql(
            "select c0::bigint,c8 from mb_recording where c0 in (select rid from wanted)"
        ).fetchall()
    )
    if set(videoFlags) != ids or not set(videoFlags.values()) <= set("tf"):
        raise ValueError("Incomplete recording table")
    return codes, shared, videoFlags


def classify(es, codes, shared, flags):
    ids = {r for r, *_ in es}
    if len(ids) != 1:
        return "multiple recordings"
    rid = next(iter(ids))
    if flags[rid] == "t":
        return "video recording"
    if any(f for _, _, f, _ in es):
        return "video attribute"
    if not any(e == "f" and k in ("streaming", "free streaming") for _, k, _, e in es):
        return "no current stream"
    if not codes[rid]:
        return "no code"
    if len(codes[rid]) != 1:
        return "multiple codes"
    code = next(iter(codes[rid]))
    if not re.fullmatch("[A-Z]{2}[A-Z0-9]{3}[0-9]{7}", code):
        return "invalid"
    if code in shared:
        return "shared"
    return "eligible"


def direct_codes(d, targets):
    edges = defaultdict(set)
    cur = d.execute("select * from 'youtube.parquet' where rid is not null")
    while rows := cur.fetchmany(20000):
        for _, addr, rid, kind, flag, ended in rows:
            v = video(addr)
            if v in targets:
                edges[v].add((rid, kind, flag, ended))
    if not edges:
        return {}
    detail = details(d, edges)
    codes = detail[0]
    return {
        v: next(iter(codes[next(iter(es))[0]]))
        for v, es in edges.items()
        if classify(es, *detail) == "eligible"
    }


if __name__ == "__main__":
    d = connect()
    if not Path("youtube.parquet").exists():
        index(d)
    targets = set(json.loads(Path("targets.json").read_text()))
    if not all(
        isinstance(v, str) and re.fullmatch("[A-Za-z0-9_-]{11}", v) for v in targets
    ):
        raise ValueError("Invalid target")
    result = direct_codes(d, targets)
    Path("direct-private.json").write_text(json.dumps(result))
    print(len(targets), len(result))
