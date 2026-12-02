"""Read-only reconciliation of official facility candidates against public map snapshots."""
import csv, collections, json, math, re, unicodedata
from pathlib import Path
from shapely.geometry import shape, Point
import osmium

def norm(v):
    return re.sub(r"[\W_]+", "", unicodedata.normalize("NFKC", str(v or "")).lower())

def address(v):
    # Include building numbers; no fuzzy matches from road names alone.
    m = re.search(r"([가-힣0-9]+(?:대로|로|길))\s+(\d+(?:-\d+)?)", str(v or ""))
    return (norm(m[1]), m[2]) if m else None

def phone(v):
    p = re.sub(r"\D", "", str(v or ""))
    if p.startswith("82"):
        p = "0" + p[2:].lstrip("0")
    return p if 9 <= len(p) <= 11 else ""

def group(t):
    t = str(t or "").lower()
    if t in ("school","education","elementary_school","middle_school","high_school","primary_school","secondary_school","special_education_school","초등학교","중학교","고등학교","특수학교","각종학교"):
        return "school"
    if t in ("post_office","postal_service","postal","우체국","우편취급국"):
        return "postal"
    if t in ("pharmacy","약국"):
        return "pharmacy"
    if t in ("hospital","clinic","doctors","doctor","dentist","doctors_office","dental_clinic","medical","general_dentistry","dermatology","internal_medicine","orthopedics","ear_nose_and_throat","family_practice","obstetrics_and_gynecology","plastic_and_reconstructive_surgery","종합병원","상급종합병원","병원","의원","치과병원","치과의원","한방병원","한의원","요양병원","정신병원","보건소","보건지소","보건진료소"):
        return "medical"
    return ""

def xy(lng, lat):
    try:
        x,y = float(lng), float(lat)
        if math.isfinite(x) and math.isfinite(y) and 126.89 <= x <= 127.01 and 37.44 <= y <= 37.54:
            return x,y
    except (ValueError,TypeError):
        pass
    return None

def dist(a,b):
    return math.hypot((a[0]-b[0])*88300,(a[1]-b[1])*111320) if a and b else math.inf

def evidence(a,b):
    if a["group"] != b["group"] or not a["group"]:
        return ""
    same_name = norm(a["name"]) == norm(b["name"]) and bool(norm(a["name"]))
    aa,ba = address(a.get("address")),address(b.get("address"))
    ap,bp = phone(a.get("phone")),phone(b.get("phone"))
    same_address = bool(aa and ba and aa == ba)
    same_phone = bool(ap and bp and ap == bp)
    d = dist(a["xy"],b["xy"])
    if (aa and ba and not same_address) or (ap and bp and not same_phone):
        return "conflict" if same_name and (d < 100 or same_phone or same_address) else ""
    if same_name and (d <= 50 or same_address or same_phone):
        return "strong" if d <= 100 or not (a["xy"] and b["xy"]) else "conflict"
    if same_name or d <= 35 or same_address or same_phone:
        return "review"
    return ""

def compare(a, candidates):
    hits = collections.Counter(evidence(a,b) for b in candidates if b["group"] == a["group"])
    if hits["strong"] == 1 and not hits["conflict"]:
        return "unique_identity_candidate"
    if hits["strong"] > 1 or hits["conflict"]:
        return "ambiguous_or_conflicting"
    if hits["review"]:
        return "possible_match_review"
    return "no_match_in_snapshot"

def read_csv(p):
    with p.open(encoding="utf-8-sig",newline="") as f:
        return list(csv.DictReader(f))

def main():
    source = Path("official")
    report = json.loads((source/"report.json").read_text())
    assert all(x["status"] == "acquired_candidates" for x in report["sources"].values())
    boundary = shape(json.loads(Path("app/public/data/dongjak_sig_reference.geojson").read_text())["features"][0]["geometry"])
    official=[]
    for kind in ("school","postal","medical"):
        rows=read_csv(source/f"{kind}-dongjak-candidates.csv")
        assert len(rows)==report["sources"][kind]["district_rows"]
        for row in rows:
            if kind=="school":
                a=dict(name=row["학교명"],group="school",address=row.get("소재지도로명주소"),phone=row.get("전화번호"),xy=xy(row.get("경도"),row.get("위도")))
            elif kind=="postal":
                a=dict(name=row["우체국명"],group="postal",address=row.get("주소(도로명)"),phone=row.get("전화번호"),xy=None)
            else:
                a=dict(name=row["요양기관명"],group=group(row.get("종별코드명")),address=row.get("주소"),phone=row.get("전화번호"),xy=xy(row.get("좌표(X)"),row.get("좌표(Y)")))
            official.append(a)
    assert len(official)==873
    osm=[]
    class Handler(osmium.SimpleHandler):
        def emit(self,obj,x,y):
            tags=obj.tags
            name=tags.get("name:ko") or tags.get("name")
            g=next((group(tags.get(k)) for k in ("amenity","healthcare","shop","office") if group(tags.get(k))),"")
            point=xy(x,y)
            if not name or not g or not point or not boundary.covers(Point(*point)):
                return
            road=tags.get("addr:street") or ""
            number=tags.get("addr:housenumber") or ""
            osm.append(dict(name=name,group=g,xy=point,address=f"{road} {number}",phone=tags.get("contact:phone") or tags.get("phone")))
        def node(self,n):
            if n.location.valid(): self.emit(n,n.location.lon,n.location.lat)
        def way(self,w):
            coords=[(n.location.lon,n.location.lat) for n in w.nodes if n.location.valid()]
            if coords and len(coords)==len(w.nodes):
                self.emit(w,(min(x for x,y in coords)+max(x for x,y in coords))/2,(min(y for x,y in coords)+max(y for x,y in coords))/2)
    Handler().apply_file("local-places.osm.pbf",locations=True,idx="flex_mem")
    assert len(osm)>30
    overture=[]
    for p in Path("overture").glob("*.jsonl"):
        for line in p.read_text().splitlines():
            b=json.loads(line)
            g=group(b.get("category")) or group(b.get("group"))
            if not g or not b.get("name"):
                continue
            addr=b.get("address")
            if not isinstance(addr,str): addr=""
            overture.append(dict(name=b["name"],group=g,xy=xy(b.get("lng"),b.get("lat")),address=addr,phone=b.get("phone") if isinstance(b.get("phone"),str) else ""))
    assert len(overture)>30
    out=Path("reconciliation");out.mkdir(exist_ok=True)
    counts=collections.defaultdict(collections.Counter)
    records=[]
    for a in official:
        g=a["group"] or "unknown_medical_type"
        loc="unavailable" if not a["xy"] else "inside_boundary" if boundary.covers(Point(*a["xy"])) else "outside_boundary_review"
        record={**a,"location_status":loc,"osm_status":compare(a,osm),"overture_status":compare(a,overture),"approved_for_import":False}
        counts[g]["total"]+=1
        for k in ("location_status","osm_status","overture_status"):
            counts[g][k+":"+record[k]]+=1
        records.append(record)
    assert len(records)==873 and not any(r["approved_for_import"] for r in records)
    (out/"review.jsonl").write_text("".join(json.dumps(r,ensure_ascii=False)+"\n" for r in records),encoding="utf-8")
    summary={"official_rows":len(records),"osm_named_node_way_rows":len(osm),"overture_relevant_rows":len(overture),"by_group":{k:dict(v) for k,v in counts.items()},"approved_imports":0,"note":"Read-only snapshot comparison, not exact live vector-tile coverage or operating status. OSM relations not evaluated. No production D1 read/write in this run. Official coordinates outside boundary or missing require review. OSM © OpenStreetMap contributors; Overture source notices preserved."}
    (out/"summary.json").write_text(json.dumps(summary,ensure_ascii=False,indent=2),encoding="utf-8")
    print(json.dumps(summary,ensure_ascii=False,indent=2))

if __name__=="__main__":
    a=dict(name="테스트약국",group="pharmacy",xy=(126.94,37.50),address="상도로 1",phone="02-123-4567")
    assert compare(a,[dict(a)])=="unique_identity_candidate"
    assert compare(a,[dict(a),dict(a)])=="ambiguous_or_conflicting"
    assert compare(a,[dict(a,address="상도로 2")])=="ambiguous_or_conflicting"
    assert compare(a,[dict(a,group="school")])=="no_match_in_snapshot"
    assert compare(dict(a,xy=None),[dict(a,xy=None,address="",phone="")])=="possible_match_review"
    main()
