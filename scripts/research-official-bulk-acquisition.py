"""Read-only public registry acquisition; never writes to a production database."""
import csv
import hashlib
import html
import http.cookiejar
import io
import json
import re
import sys
import zipfile
import urllib.parse
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from html.parser import HTMLParser

BASE = "https://www.data.go.kr"
SCHOOLZONE = "https://schoolzone.emac.kr/publicData/publicDataList.do"
HOSTS = {"www.data.go.kr", "data.go.kr", "schoolzone.emac.kr"}
SOURCES = {
    "school": ("15021148", "standard", ("학교ID", "학교명", "학교급구분", "운영상태", "소재지도로명주소", "위도", "경도")),
    "postal": ("15070368", "fileData", ("우체국명", "주소(도로명)", "전화번호")),
    "medical": ("15051059", "fileData", ("요양기관명", "주소")),
}
LIMIT = 80 * 1024 * 1024

class OfficialOnly(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        parsed = urllib.parse.urlsplit(newurl)
        if parsed.scheme != "https" or parsed.hostname not in HOSTS:
            raise ValueError("redirect outside approved portal")
        return super().redirect_request(req, fp, code, msg, headers, newurl)

OPENER = urllib.request.build_opener(OfficialOnly(), urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))

def fetch(url, referer=BASE + "/", form=None):
    parsed = urllib.parse.urlsplit(url)
    if parsed.scheme != "https" or parsed.hostname not in HOSTS:
        raise ValueError("unapproved origin")
    req = urllib.request.Request(url, data=urllib.parse.urlencode(form).encode() if form else None, headers={"User-Agent": "Dongjak-public-data-research/1.0", "Referer": referer, "Accept": "*/*"})
    with OPENER.open(req, timeout=60) as response:
        data = response.read(LIMIT + 1)
    if len(data) > LIMIT:
        raise ValueError("download limit exceeded")
    return data

def parse_csv(raw, required):
    for encoding in ("utf-8-sig", "cp949"):
        try:
            reader = csv.DictReader(io.StringIO(raw.decode(encoding)))
            if not reader.fieldnames:
                continue
            reader.fieldnames = [x.strip() for x in reader.fieldnames]
            if not set(required).issubset(reader.fieldnames):
                continue
            rows = list(reader)
            if not rows or any(None in row for row in rows):
                raise ValueError("empty or malformed CSV")
            return rows
        except UnicodeError:
            continue
    raise ValueError("official CSV schema not recognized")

def read_medical_tables(raw, required, report):
    # Official HIRA releases may contain multiple workbook/CSV files.
    # Read only institution tables, never personnel, equipment, or detailed patient data.
    max_uncompressed = 250 * 1024 * 1024
    tables = []
    inspected = []
    allowed_fields = ("요양기관명", "주소", "종별코드명", "전화번호", "병원홈페이지", "좌표(X)", "좌표(Y)", "시군구코드명", "시도코드명", "개설일자")
    def inspect_table(headers, values, label):
        headers = [str(x or "").strip() for x in headers]
        inspected.append({"table": label[:120], "columns": headers[:40]})
        if not set(required).issubset(headers):
            return
        indices = [(key, headers.index(key)) for key in allowed_fields if key in headers]
        count = 0
        local = []
        for values_row in values:
            if not any(v is not None and str(v).strip() for v in values_row):
                continue
            if len(values_row) < len(headers):
                raise ValueError("truncated institution row")
            count += 1
            if count > 300000:
                raise ValueError("medical table row cap exceeded")
            row = {key: str(values_row[i] or "").strip() for key, i in indices}
            if dongjak(row["주소"]):
                local.append(row)
        if count >= 1000 and local:
            tables.append((count, local, label))
    def workbook(data, label):
        import openpyxl
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            if sum(x.file_size for x in archive.infolist()) > max_uncompressed:
                raise ValueError("workbook expansion limit")
        book = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True, keep_links=False)
        try:
            for sheet in book.worksheets[:30]:
                if sheet.max_row and sheet.max_row > 300001:
                    raise ValueError("medical sheet row cap exceeded")
                rows = sheet.iter_rows(values_only=True)
                headers = next(rows, ())
                inspect_table(headers, rows, label + "/" + sheet.title)
        finally:
            book.close()
    def csv_table(data, label):
        for enc in ("utf-8-sig", "cp949"):
            try:
                rows = csv.reader(io.StringIO(data.decode(enc)))
                headers = next(rows, [])
                inspect_table(headers, rows, label)
                return
            except UnicodeError:
                continue
    try:
        if zipfile.is_zipfile(io.BytesIO(raw)):
            with zipfile.ZipFile(io.BytesIO(raw)) as archive:
                files = archive.infolist()
                if len(files) > 100 or sum(x.file_size for x in files) > max_uncompressed:
                    raise ValueError("medical archive expansion limit")
                if "[Content_Types].xml" in archive.namelist():
                    workbook(raw, "workbook")
                else:
                    for info in files:
                        name = info.filename
                        if info.is_dir() or not name.lower().endswith((".xlsx", ".csv")):
                            continue
                        # HIRA publishes the hospital and pharmacy basic tables separately.
                        if re.search(r"인력|장비|시설|간호|의료인력|진료과목|특수진료|세부", name):
                            continue
                        data = archive.read(info)
                        if name.lower().endswith(".xlsx"):
                            workbook(data, name)
                        else:
                            csv_table(data, name)
        else:
            csv_table(raw, "CSV")
    finally:
        report["medical_tables_inspected"] = inspected[:40]
    if not tables:
        raise ValueError("no qualifying medical institution table")
    # Keep distinct facility types; identical rows are collapsed, ambiguous identities remain.
    combined = {}
    total = 0
    for count, rows, label in tables:
        total += count
        for row in rows:
            key = (row["요양기관명"], row["주소"], row.get("종별코드명", ""), row.get("전화번호", ""))
            combined[key] = row
    report["medical_tables_accepted"] = [{"table": label[:120], "rows": count, "district_rows": len(rows)} for count, rows, label in tables]
    fields = [key for key in allowed_fields if any(key in row for row in combined.values())]
    return total, [{key: row.get(key, "") for key in fields} for row in combined.values()]

def dongjak(address):
    return bool(re.match(r"^\s*(서울특별시|서울시|서울)\s+동작구(?:\s|$)", address or ""))

def select_rows(kind, rows):
    address_field = {"school": "소재지도로명주소", "postal": "주소(도로명)", "medical": "주소"}[kind]
    selected = []
    for row in rows:
        address = (row.get(address_field) or "").strip()
        if kind == "school" and not address:
            address = (row.get("소재지지번주소") or "").strip()
        if not dongjak(address):
            continue
        if kind == "school":
            if row.get("운영상태", "").strip() != "운영":
                continue
            try:
                lat, lng = float(row["위도"]), float(row["경도"])
            except (TypeError, ValueError):
                continue
            if not (37.44 <= lat <= 37.54 and 126.89 <= lng <= 127.01):
                continue
            if not row["학교ID"].strip() or not row["학교명"].strip():
                continue
        selected.append(row)
    if not selected:
        raise ValueError("no Dongjak records; do not treat as an empty authoritative registry")
    if kind == "school":
        ids = [r["학교ID"] for r in selected]
        if len(set(ids)) != len(ids):
            raise ValueError("duplicate school identifiers")
    return selected

def discover(page):
    # Only portal-origin official file attachment references, never arbitrary links.
    html = page.decode("utf-8", errors="replace")
    pairs = re.findall(r"""(?:fn_fileDownload|fileDownload)\s*\(\s*['"](FILE_[A-Za-z0-9_-]+)['"]\s*,\s*['"]?(\d+)['"]?""", html, flags=re.I)
    pairs += re.findall(r"atchFileId=(FILE_[A-Za-z0-9_-]+)(?:&amp;|&)fileDetailSn=(\d+)", html, flags=re.I)
    return [BASE + "/cmm/cmm/fileDownload.do?" + urllib.parse.urlencode({"atchFileId": a, "fileDetailSn": b}) for a, b in list(dict.fromkeys(pairs))[:3]]

def portal_file_links(raw, dataset, page, fetcher=fetch):
    doc = html.unescape(raw.decode("utf-8", errors="replace"))
    ids = re.findall(r"""fn_fileDataDown\s*\(\s*['"]?(\d+)['"]?\s*,\s*['"](uddi:[0-9a-f-]+)['"]""", doc, re.I)
    # Exact dataset from its own published button, no guessed identifiers.
    class DetailInput(HTMLParser):
        key = None
        def handle_starttag(self, tag, attrs):
            values = dict(attrs)
            if tag == "input" and (values.get("name") == "publicDataDetailPk" or values.get("id") == "publicDataDetailPk"):
                candidate = values.get("value", "")
                if re.fullmatch(r"uddi:[0-9a-f-]+", candidate, re.I):
                    self.key = candidate
    parser = DetailInput()
    parser.feed(doc)
    ids = list(dict.fromkeys([detail for pk, detail in ids if pk == dataset] + ([parser.key] if parser.key else [])))[:3]
    urls = []
    for detail in ids:
        form = {"publicDataPk": dataset, "publicDataDetailPk": detail, "fileDetailSn": "1", "publicDataTyCode": "PR0051"}
        meta = json.loads(fetcher(BASE + "/tcs/dss/selectFileDataDownload.do", page, form))
        def walk(node):
            if isinstance(node, dict):
                aid = node.get("atchFileId")
                if isinstance(aid, str) and re.fullmatch(r"FILE_[A-Za-z0-9_-]+", aid):
                    sn = str(node.get("fileDetailSn") or "1")
                    if re.fullmatch(r"\d{1,3}", sn):
                        yield BASE + "/cmm/cmm/fileDownload.do?" + urllib.parse.urlencode({"atchFileId": aid, "fileDetailSn": sn})
                for item in node.values():
                    yield from walk(item)
            elif isinstance(node, list):
                for item in node:
                    yield from walk(item)
        urls.extend(walk(meta))
    return list(dict.fromkeys(urls))[:3]

def standard_school_csv(dataset, page, fetcher=fetch):
    meta = json.loads(fetcher(BASE + "/download/columList.json?" + urllib.parse.urlencode({"pk": dataset, "ext": "CSV"}), page))
    codes = meta["tableVO"]["colNmList"]
    names = {column["columCode"]: column["columNm"] for column in meta["columList"]}
    total = int(meta["totalCount"])
    table = meta["tableVO"]["svcTableNm"]
    if not 1000 <= total <= 30000 or not re.fullmatch(r"[A-Za-z0-9_]+", table) or not isinstance(codes, list) or len(codes) > 100:
        raise ValueError("unexpected school standard table metadata")
    columns = [names[code] for code in codes]
    if not set(SOURCES["school"][2]).issubset(columns):
        raise ValueError("school standard schema mismatch")
    sink = io.StringIO()
    writer = csv.writer(sink)
    writer.writerow(columns)
    seen = set()
    id_code = codes[columns.index("학교ID")]
    per_page = 2000
    for n in range(1, (total + per_page - 1) // per_page + 1):
        params = {"publicDataPk": dataset, "totalCount": total, "svcTableNm": table, "perPage": per_page, "page": n, "colNmList": codes}
        rows = json.loads(fetcher(BASE + "/download/standard.json?" + urllib.parse.urlencode(params, doseq=True), page))
        if not isinstance(rows, list) or len(rows) != min(per_page, total - (n - 1) * per_page):
            raise ValueError("school standard page length mismatch")
        for row in rows:
            key = str(row.get(id_code) or "").strip()
            if not key or key in seen:
                raise ValueError("missing or duplicate school identity")
            seen.add(key)
            writer.writerow([row.get(code) for code in codes])
    if len(seen) != total:
        raise ValueError("school standard count mismatch")
    return sink.getvalue().encode("utf-8-sig")

def direct_downloads(raw, page_url):
    # Only explicitly linked public files on approved official origins.
    doc = html.unescape(raw.decode("utf-8", errors="replace"))
    links = []
    for href in re.findall(r"""href\s*=\s*["']([^"']+)["']""", doc, re.I):
        absolute = urllib.parse.urljoin(page_url, href)
        parts = urllib.parse.urlsplit(absolute)
        if parts.scheme == "https" and parts.hostname in HOSTS and re.search(r"(?:filedownload|downloadfile|[.]csv$)", parts.path, re.I):
            links.append(absolute)
    return list(dict.fromkeys(links))[:5]

def metadata(raw):
    doc = raw.decode("utf-8", errors="replace")
    title = re.search(r"<title[^>]*>(.*?)</title>", doc, re.I | re.S)
    return {"bytes": len(raw), "title": re.sub(r"\s+", " ", html.unescape(title.group(1)))[:150] if title else "",
            "download_function_names": sorted(set(re.findall(r"\b([A-Za-z_$][\w$]*(?:download|filedown)[\w$]*)\s*\(", doc, re.I)))[:25]}

def schoolzone_links(raw):
    doc = raw.decode("utf-8", errors="replace")
    for row in re.findall(r"<tr\b[^>]*>.*?</tr>", doc, re.I | re.S):
        if "초중고 학교 위치" in row and "2026.09.20" in row:
            return direct_downloads(row.encode(), SCHOOLZONE)
    return []

def run(output):
    output.mkdir(parents=True, exist_ok=True)
    report = {"time_utc": datetime.now(timezone.utc).isoformat(), "production_writes": False, "sources": {}}
    for kind, (dataset, family, required) in SOURCES.items():
        page = f"{BASE}/data/{dataset}/{family}.do"
        result = {"dataset": dataset, "catalog": page, "status": "blocked", "errors": []}
        report["sources"][kind] = result
        urls = [BASE + "/download/standard.json"] if family == "standard" else []
        try:
            raw_page = fetch(page)
            result["catalog_metadata"] = metadata(raw_page)
            urls += discover(raw_page) + direct_downloads(raw_page, page)
            if family == "fileData":
                try:
                    urls += portal_file_links(raw_page, dataset, page)
                except Exception as exc:
                    result["errors"].append("file metadata: " + type(exc).__name__)
        except Exception as exc:
            result["errors"].append("catalog: " + type(exc).__name__)
        if kind == "school":
            try:
                alt = fetch(SCHOOLZONE)
                result["schoolzone_metadata"] = metadata(alt)
                urls += schoolzone_links(alt)
            except Exception as exc:
                result["errors"].append("schoolzone: " + type(exc).__name__)
        for url in dict.fromkeys(urls):
            try:
                raw = standard_school_csv(dataset, page) if family == "standard" and url == BASE + "/download/standard.json" else fetch(url, SCHOOLZONE if urllib.parse.urlsplit(url).hostname == "schoolzone.emac.kr" else page)
                if kind == "medical":
                    national_count, local = read_medical_tables(raw, required, result)
                else:
                    rows = parse_csv(raw, required)
                    national_count = len(rows)
                    if national_count < 1000:
                        raise ValueError("nationwide file unexpectedly small")
                    local = select_rows(kind, rows)
                fields = list(local[0])
                with (output / f"{kind}-dongjak-candidates.csv").open("w", encoding="utf-8-sig", newline="") as f:
                    writer = csv.DictWriter(f, fieldnames=fields)
                    writer.writeheader()
                    writer.writerows(local)
                result.update(status="acquired_candidates", national_rows=national_count, district_rows=len(local), sha256=hashlib.sha256(raw).hexdigest(), source_url=url)
                if kind == "postal":
                    result["caution"] = "Registry may include suspended offices and lacks coordinates. Not approved for publication."
                if kind == "medical":
                    result["caution"] = "Quarterly extract; not proof of current operating status."
                break
            except urllib.error.HTTPError as exc:
                result["errors"].append(f"HTTP {exc.code} on official download")
            except Exception as exc:
                result["errors"].append(type(exc).__name__ + ": " + (str(exc) if isinstance(exc, ValueError) else "request failed"))
        if not urls:
            result["errors"].append("no supported direct attachment link discovered")
    (output / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0 if any(x["status"] == "acquired_candidates" for x in report["sources"].values()) else 1

def selftest():
    school = {"학교ID":"a", "학교명":"테스트중학교", "학교급구분":"중학교", "운영상태":"운영", "소재지도로명주소":"서울특별시 동작구 상도로 1", "위도":"37.50", "경도":"126.94"}
    assert dongjak(school["소재지도로명주소"])
    assert not dongjak("서울특별시 관악구 동작구길 1")
    assert select_rows("school", [school, dict(school, 운영상태="폐교")]) == [school]
    try:
        select_rows("school", [school, school])
        raise AssertionError("duplicate accepted")
    except ValueError:
        pass
    for encoding in ("utf-8-sig", "cp949"):
        f = io.StringIO()
        w = csv.DictWriter(f, fieldnames=list(school))
        w.writeheader()
        w.writerow(school)
        assert parse_csv(f.getvalue().encode(encoding), SOURCES["school"][2]) == [school]
    assert discover(b"fn_fileDownload('FILE_123','1')") == [BASE + "/cmm/cmm/fileDownload.do?atchFileId=FILE_123&fileDetailSn=1"]
    assert discover(b'<html>no file</html>') == []
    stub = b"""fn_fileDataDown('15070368','uddi:12345678-abcd')"""
    expected = BASE + "/cmm/cmm/fileDownload.do?atchFileId=FILE_123&fileDetailSn=1"
    assert portal_file_links(stub, "15070368", BASE, lambda url, ref, form: b'{"result":{"atchFileId":"FILE_123","fileDetailSn":1}}') == [expected]
    assert portal_file_links(stub, "15051059", BASE, lambda url, ref, form: None) == []
    # One qualifying synthetic workbook and one irrelevant table.
    import openpyxl
    book = openpyxl.Workbook()
    sheet = book.active
    sheet.append(["요양기관명", "주소", "종별코드명", "전화번호"])
    for n in range(1000):
        sheet.append([f"기관{n}", "서울특별시 동작구 상도로 1" if n == 0 else "서울특별시 관악구 중앙로 1", "의원", ""])
    other = book.create_sheet("unrelated")
    other.append(["항목", "값"])
    mem = io.BytesIO()
    book.save(mem)
    book.close()
    outer = io.BytesIO()
    with zipfile.ZipFile(outer, "w") as z:
        z.writestr("기관기본.xlsx", mem.getvalue())
    count, local = read_medical_tables(outer.getvalue(), SOURCES["medical"][2], {})
    assert count == 1000 and len(local) == 1 and local[0]["요양기관명"] == "기관0"
    print("official bulk acquisition fixtures passed")

if __name__ == "__main__":
    if sys.argv[1:] == ["--selftest"]:
        selftest()
    else:
        sys.exit(run(Path(sys.argv[1])))
