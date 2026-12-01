#!/usr/bin/env python3
"""네이버 카페 게시판 분석 (2026-12-01~)
다른 팀 글의 제목 · 조회수 · 댓글 · 올린 시각을 모아 잘 되는 제목 모양을 보고,
우리 글(naver_cafe_log 의 주소)이 제목별로 조회수가 얼마나 나왔는지 같이 보여 준다.
본문은 네이버 로그인이 있어야 읽혀서 제목만 본다.
쓰기: python3 learn.py [config_id]   (기본 2 = 모두의풋살)
"""
import json, sys, time, re, subprocess, urllib.request, statistics as st, collections

CID = int(sys.argv[1]) if len(sys.argv) > 1 else 2
PSQL = ["/Users/beulaiteubideu/server/office-db/scripts/mac-psql.sh", "-At", "-c"]

def q(sql):
    return subprocess.run(PSQL + [sql], capture_output=True, text=True, check=True).stdout.strip()

club, menu = q(f"select club_id||' '||menu_id from naver_cafe_config where id={CID}").split()
rows = []
for p in range(1, 13):
    u = f"https://apis.naver.com/cafe-web/cafe-boardlist-api/v1/cafes/{club}/menus/{menu}/articles?page={p}&pageSize=50&sortBy=TIME&viewType=L"
    req = urllib.request.Request(u, headers={"user-agent": "Mozilla/5.0"})
    try:
        j = json.load(urllib.request.urlopen(req, timeout=15))
    except Exception as e:
        print("받기 실패", p, e); break
    items = [a.get("item") or {} for a in j.get("result", {}).get("articleList", [])]
    items = [i for i in items if "subject" in i]
    if not items: break
    rows += items
    time.sleep(0.5)

now = time.time() * 1000
for r in rows:
    r["age"] = (now - r["writeDateTimestamp"]) / 86400000
    r["hour"] = time.localtime(r["writeDateTimestamp"] / 1000).tm_hour

urls = q(f"select string_agg(detail, ' ') from naver_cafe_log where config_id={CID} and ok and detail like '올림 %'") or ""
mine_ids = set(int(x) for x in re.findall(r"/(\d{5,})", urls))

def avg(xs):
    xs = list(xs); return round(sum(xs) / len(xs), 1) if xs else None

win = [r for r in rows if 1 <= r["age"] <= 7 and r["articleId"] not in mine_ids]
print(f"# 게시판 {club}/{menu} · 글 {len(rows)}개 · 비교(1~7일 된 다른 팀 글) {len(win)}개 · 평균 조회 {avg(r['readCount'] for r in win)}")
print("\n## 조회 상위 20 (조회 · 댓글 · 사진 · 올린 시 · 제목)")
for r in sorted(win, key=lambda r: -r["readCount"])[:20]:
    print(r["readCount"], r["commentCount"], "사진" if r["hasImage"] else "-", f"{r['hour']}시", r["subject"])
print("\n## 조회 하위 10")
for r in sorted(win, key=lambda r: r["readCount"])[:10]:
    print(r["readCount"], f"{r['hour']}시", r["subject"])
print("\n## 올린 시각별 평균 조회 (3시간 묶음: 평균, 개수)")
hb = collections.defaultdict(list)
for r in win: hb[r["hour"] // 3 * 3].append(r["readCount"])
print({f"{h}시": (avg(v), len(v)) for h, v in sorted(hb.items())})
print("\n## 제목 길이별 평균 조회")
for lo, hi in [(0, 25), (25, 35), (35, 45), (45, 999)]:
    g = [r["readCount"] for r in win if lo <= len(r["subject"]) < hi]
    print(f"{lo}~{hi}자", avg(g), len(g))
print("\n## 우리 글 (조회 · 댓글 · 며칠 전 · 제목)")
for r in sorted([r for r in rows if r["articleId"] in mine_ids], key=lambda r: r["age"]):
    print(r["readCount"], r["commentCount"], round(r["age"], 1), r["subject"])
print("\n## 지금 쓰는 제목 후보")
print(q(f"select options->'subjects' from naver_cafe_posts where config_id={CID} and status='ready' order by id limit 1"))
