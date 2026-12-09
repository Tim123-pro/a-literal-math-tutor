import json
from playwright.sync_api import sync_playwright
URL = "file:///home/claude/test-gw.html"
NODB = """Object.defineProperty(window,'claude',{configurable:true,get(){return this.__c},set(v){this.__c={use:async(n)=>n==='db'?null:v.use(n)}}});"""
def old_browser_data(n_students=3):
    sts = [{"id": "s%d" % i, "name": "HS %d" % i, "transcript": "Câu 1: x = 6 " * 40, "history": [],
            "result": {"questions": [{"q": "1", "score": 1, "max": 2, "parts": []}], "total": 1, "max": 2}} for i in range(n_students)]
    test = {"id": "told", "title": "Kiểm tra cũ", "text": "Câu 1 (2 điểm) …", "questions": [{"q": "1", "label": "Câu 1", "parts": [{"part": "", "marks": 2}]}],
            "key": [{"q": "1", "part": "", "idea": "x=6", "marks": 2}], "keySource": "official", "solutions": [], "students": sts}
    ws = {"profile": {"rules": [{"text": "Thiếu điều kiện: trừ 0,25.", "source": "teacher"}], "exemplars": [], "calib": {"n": 0, "mean": 0}}, "tests": [{"id": "told", "title": "Kiểm tra cũ", "at": 1, "n": n_students}]}
    prob = {"id": "r1", "title": "Bất phương trình cũ", "problem": "1/x > 0", "createdAt": 5, "status": "done", "mechanics": []}
    run = {"id": "r1", "ctx": {"problem": "1/x > 0"}, "status": "done", "tracks": []}
    return {"mpt:problems": [prob], "mpt:run:r1": run, "mpt:mechs": {"m1": {"id": "m1", "name": "Bảng xét dấu"}}, "mpt:kv:gw-ws": ws, "mpt:kv:gw-test-told": test}
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
    # ---- 1. moving old browser data into the account
    ctx = b.new_context(accept_downloads=True); pg = ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(URL); pg.evaluate("localStorage.clear()")
    for k, v in old_browser_data().items(): pg.evaluate("([k,v]) => localStorage.setItem(k, JSON.stringify(v))", [k, json.dumps(v) and v])
    pg.evaluate("localStorage.setItem('mpt-lang','en')"); pg.reload(); pg.wait_for_timeout(2500)
    db = pg.evaluate("JSON.parse(localStorage.getItem('mockdb')||'{}')")
    keys = sorted(k.split('/lib/')[1] for k in db)
    print("1 account now has:", keys)
    print("  test record has students inside?", "students" in db["data/users/u1/lib/kv/gw-test-told"]["v"], "| studentIds:", db["data/users/u1/lib/kv/gw-test-told"]["v"].get("studentIds"))
    pg.click('[data-page="history"]'); pg.wait_for_timeout(500)
    print("  history:", pg.inner_text("#histList")[:60].replace("\n", " "), "| note:", pg.inner_text("#page-history .store-note"))
    pg.click('[data-page="grading"]'); pg.wait_for_timeout(1500)
    print("  grading class:", pg.evaluate("[...document.querySelectorAll('.gw-class tr')].slice(1).map(r=>r.cells[0].textContent+' '+r.cells[r.cells.length-1].textContent)"), "| rules:", pg.inner_text(".gw-sec details summary"))
    pg.reload(); pg.wait_for_timeout(2500)
    db2 = pg.evaluate("JSON.parse(localStorage.getItem('mockdb')||'{}')")
    print("  after reload: moved again?", len(db2) != len(db), "| note:", pg.inner_text("#page-grading .store-note") if pg.query_selector("#page-grading .store-note") else pg.evaluate("document.querySelector('.store-note').textContent"))
    # ---- 2. a class of 40 long papers stays under the 256 KB limit per record
    pg.evaluate("""async () => {
      const big = 'Câu 1: Ta có $\\\\sqrt{x+3}=x-3$ suy ra … '.repeat(200);
      const T = { id: 'tbig', title: 'Lớp 40', text: 'đề', questions: [{q:'1',label:'Câu 1',parts:[{part:'',marks:10}]}], key: [{q:'1',part:'',idea:'x',marks:10}], keySource:'official', solutions: [],
        students: Array.from({length: 40}, (_, i) => ({ id: 'b'+i, name: 'Học sinh '+i, transcript: big, history: [], result: {questions:[{q:'1',score:5,max:10,parts:[]}], total:5, max:10} })) };
      const f = new File([JSON.stringify({app:'math-path-tutor',kind:'grading-backup',version:1,profile:{rules:[],exemplars:[],calib:{n:0,mean:0}},tests:[T]})], 'b.json');
      window.confirm = () => true;
      const inp = document.querySelector('#gwRestoreFile'); const dt = new DataTransfer(); dt.items.add(f); inp.files = dt.files; inp.dispatchEvent(new Event('change'));
    }""")
    pg.wait_for_timeout(3000)
    db3 = pg.evaluate("JSON.parse(localStorage.getItem('mockdb')||'{}')")
    sizes = sorted(len(json.dumps(v, ensure_ascii=False).encode()) for k, v in db3.items() if '/kv/gw-' in k and 'tbig' in k)
    print("2 restored class of 40: records", len(sizes), "| biggest", max(sizes), "bytes | note:", pg.inner_text(".gw-sec .coach-status") if pg.query_selector(".gw-sec .coach-status") else "")
    print("  alert shown?", pg.evaluate("!document.querySelector('#storeAlert').hidden"))
    # ---- 3. backup file contains everything
    with pg.expect_download() as dl: pg.click("text=Back up (JSON)")
    bk = json.load(open(dl.value.path(), encoding="utf-8"))
    print("3 backup:", bk["kind"], "| tests:", [ (t["id"], len(t.get("students", []))) for t in bk["tests"]], "| rules:", sum(len(x["rules"]) for x in bk["profiles"]), "| version:", bk["version"])
    print("  errors:", errs); ctx.close()
    # ---- 4. no account storage: saved in this browser, new format, and a full browser shows the warning on any page
    ctx = b.new_context(); ctx.add_init_script(NODB); pg = ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(URL); pg.evaluate("localStorage.clear(); localStorage.setItem('mpt-lang','en')"); pg.reload(); pg.wait_for_timeout(2500)
    pg.click('[data-page="grading"]'); pg.wait_for_timeout(1500)
    print("4 browser-only note:", pg.inner_text("#gwRoot .store-note"))
    pg.evaluate("""() => { const T = {id:'tl',title:'Local',text:'x',questions:[{q:'1',parts:[{part:'',marks:1}]}],key:[],solutions:[],students:[{id:'a',name:'An',transcript:'t'}]};
      window.confirm = () => true; const f = new File([JSON.stringify({kind:'grading-backup',version:1,profile:{rules:[],exemplars:[]},tests:[T]})],'b.json');
      const inp = document.querySelector('#gwRestoreFile'); const dt = new DataTransfer(); dt.items.add(f); inp.files = dt.files; inp.dispatchEvent(new Event('change')); }""")
    pg.wait_for_timeout(1500)
    print("  browser keys:", sorted(k for k in pg.evaluate("Object.keys(localStorage)") if k.startswith("mpt:kv")))
    pg.evaluate("() => { const real = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (String(k).startsWith('mpt:')) throw new DOMException('full', 'QuotaExceededError'); return real.call(this, k, v); }; }")
    pg.locator(".gw-student textarea").first.fill("changed"); pg.wait_for_timeout(1200)
    pg.click('[data-page="solve"]'); pg.wait_for_timeout(300)
    print("  alert on Solve page:", pg.evaluate("document.querySelector('#storeAlert').hidden ? 'hidden' : document.querySelector('#storeAlert span').textContent"))
    print("  errors:", errs)
    b.close()
