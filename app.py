from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from pydantic import BaseModel
from typing import Any, Dict, List, Optional
import math

app = FastAPI(
    title="GPA UTC",
    description="API tính GPA và theo dõi kết quả học tập UTC",
    version="1.0.0"
)

# Static files: css/js ở thư mục hiện tại
app.mount("/static", StaticFiles(directory=".", html=False), name="static")


# ====== CONFIG ======
DEGREE_THRESHOLDS = [
    {"name": "Xuất sắc", "min": 3.60},
    {"name": "Giỏi", "min": 3.20},
    {"name": "Khá", "min": 2.50},
    {"name": "Trung bình", "min": 2.00},
    {"name": "Yếu", "min": 1.00},
    {"name": "Kém", "min": 0.00},
]

LETTER_THRESHOLDS = [
    {"letter": "A+", "min10": 9.5, "gpa4": 4.0},
    {"letter": "A",  "min10": 8.5, "gpa4": 3.8},
    {"letter": "B+", "min10": 8.0, "gpa4": 3.5},
    {"letter": "B",  "min10": 7.0, "gpa4": 3.0},
    {"letter": "C+", "min10": 6.0, "gpa4": 2.5},
    {"letter": "C",  "min10": 5.5, "gpa4": 2.0},
    {"letter": "D+", "min10": 4.5, "gpa4": 1.5},
    {"letter": "D",  "min10": 4.0, "gpa4": 1.0},
    {"letter": "F+", "min10": 2.0, "gpa4": 0.5},
    {"letter": "F",  "min10": -math.inf, "gpa4": 0.0},
]


# ====== Helpers parse ======
def clamp(x: float, a: float, b: float) -> float:
    return max(a, min(b, x))

def normalize_one_decimal(raw: Any) -> str:
    s = str(raw if raw is not None else "").strip()
    if not s:
        return ""
    s = s.replace(",", ".")
    s = "".join(ch for ch in s if (ch.isdigit() or ch == "."))
    first_dot = s.find(".")
    if first_dot != -1:
        left = s[:first_dot + 1]
        right = s[first_dot + 1:].replace(".", "")
        s = left + right
        # keep 1 decimal
        parts = s.split(".")
        if len(parts) == 2 and len(parts[1]) > 1:
            s = parts[0] + "." + parts[1][:1]
    else:
        s = s.lstrip("0") or "0"
    return s

def normalize_two_decimals(raw: Any) -> str:
    s = str(raw if raw is not None else "").strip()
    if not s:
        return ""
    s = s.replace(",", ".")
    s = "".join(ch for ch in s if (ch.isdigit() or ch == "."))
    first_dot = s.find(".")
    if first_dot != -1:
        left = s[:first_dot + 1]
        right = s[first_dot + 1:].replace(".", "")
        s = left + right
        # keep 2 decimals
        parts = s.split(".")
        if len(parts) == 2 and len(parts[1]) > 2:
            s = parts[0] + "." + parts[1][:2]
    else:
        s = s.lstrip("0") or "0"
    return s

def parse_decimal_1(raw: Any) -> Optional[float]:
    s = normalize_one_decimal(raw)
    if not s or s == ".":
        return None
    try:
        n = float(s)
        return n if math.isfinite(n) else None
    except:
        return None

def parse_decimal_2(raw: Any) -> Optional[float]:
    s = normalize_two_decimals(raw)
    if not s or s == ".":
        return None
    try:
        n = float(s)
        return n if math.isfinite(n) else None
    except:
        return None

def parse_int_safe(raw: Any) -> Optional[int]:
    s = str(raw if raw is not None else "").strip()
    s = "".join(ch for ch in s if ch.isdigit())
    if not s:
        return None
    try:
        return int(s)
    except:
        return None

def letter_from_10(score10: float) -> str:
    for t in LETTER_THRESHOLDS:
        if score10 >= t["min10"]:
            return t["letter"]
    return "F"

def gpa4_from_letter(letter: str) -> float:
    for t in LETTER_THRESHOLDS:
        if t["letter"] == letter:
            return float(t["gpa4"])
    return 0.0

def from10_to_letter_gpa4(score10: Optional[float]):
    if score10 is None:
        return {"letter": "—", "gpa4": None}
    letter = letter_from_10(score10)
    return {"letter": letter, "gpa4": gpa4_from_letter(letter)}

def evaluation_from_gpa4(gpa4: Optional[float]) -> str:
    if gpa4 is None:
        return "—"
    return "HOCLAI" if gpa4 < 1 else "DAT"

def eval_class(evalv: str) -> str:
    if evalv == "DAT":
        return "ok"
    if evalv == "HOCLAI":
        return "danger"
    return ""

def degree_from_cgpa(cgpa: float) -> str:
    for t in DEGREE_THRESHOLDS:
        if cgpa >= t["min"]:
            return t["name"]
    return "—"

def get_course_action(letter: str):
    if letter in ["C+", "C", "D+", "D"]:
        return {"kind": "upgrade", "label": "Học nâng điểm"}
    if letter in ["F", "F+"]:
        return {"kind": "retake", "label": "Học lại"}
    return None

def attempt_label(type_: str) -> str:
    if type_ == "main": return "Lần 1"
    if type_ == "upgrade": return "Nâng điểm"
    if type_ == "retake": return "Học lại"
    return "Lần khác"

def ensure_course_shape(course: Dict[str, Any]):
    atts = course.get("attempts")
    if not isinstance(atts, list) or len(atts) == 0:
        course["attempts"] = [{"type": "main", "grade10": ""}]

def best_attempt_gpa4(course: Dict[str, Any]) -> Optional[float]:
    ensure_course_shape(course)
    best = None
    for att in course.get("attempts", []):
        g10 = parse_decimal_1(att.get("grade10"))
        conv = from10_to_letter_gpa4(g10)
        gpa4 = conv["gpa4"]
        if gpa4 is None:
            continue
        if best is None or gpa4 > best:
            best = gpa4
    return best

def calc_term_totals(term: Dict[str, Any]):
    S_all = 0.0
    C_all = 0
    S_pass = 0.0
    C_pass = 0

    mode = term.get("mode")
    if mode == "summary":
        summ = term.get("summary") or {}
        g4 = parse_decimal_2(summ.get("gpa4"))
        c = parse_int_safe(summ.get("credits")) or 0
        if g4 is not None and c > 0:
            S_all += g4 * c; C_all += c
            if g4 >= 1:
                S_pass += g4 * c; C_pass += c
    else:
        for course in term.get("courses", []) or []:
            ensure_course_shape(course)
            cr = parse_int_safe(course.get("credits")) or 0
            best = best_attempt_gpa4(course)
            if best is not None and cr > 0:
                S_all += best * cr; C_all += cr
                if best >= 1:
                    S_pass += best * cr; C_pass += cr

    gpaAll = (S_all / C_all) if C_all > 0 else 0.0
    gpaPass = (S_pass / C_pass) if C_pass > 0 else 0.0
    return {
        "C_all": C_all,
        "C_pass": C_pass,
        "gpaAll": round(gpaAll + 1e-12, 2),
        "gpaPass": round(gpaPass + 1e-12, 2),
    }

def calc_totals(terms: List[Dict[str, Any]]):
    S_all = 0.0
    C_all = 0
    S_pass = 0.0
    C_pass = 0

    for term in terms:
        mode = term.get("mode")
        if mode == "summary":
            summ = term.get("summary") or {}
            g4 = parse_decimal_2(summ.get("gpa4"))
            c = parse_int_safe(summ.get("credits")) or 0
            if g4 is not None and c > 0:
                S_all += g4 * c; C_all += c
                if g4 >= 1:
                    S_pass += g4 * c; C_pass += c
        else:
            for course in term.get("courses", []) or []:
                ensure_course_shape(course)
                cr = parse_int_safe(course.get("credits")) or 0
                best = best_attempt_gpa4(course)
                if best is not None and cr > 0:
                    S_all += best * cr; C_all += cr
                    if best >= 1:
                        S_pass += best * cr; C_pass += cr

    gpaAll = (S_all / C_all) if C_all > 0 else 0.0
    gpaPass = (S_pass / C_pass) if C_pass > 0 else 0.0
    return {
        "S_all": S_all, "C_all": C_all, "gpaAll": gpaAll,
        "S_pass": S_pass, "C_pass": C_pass, "gpaPass": gpaPass
    }

def calc_retake_credits(terms: List[Dict[str, Any]]) -> int:
    s = 0
    for term in terms:
        if term.get("mode") != "courses":
            continue
        for course in term.get("courses", []) or []:
            ensure_course_shape(course)
            cr = parse_int_safe(course.get("credits")) or 0
            if cr <= 0:
                continue
            is_retake = False
            for att in course.get("attempts", []):
                g10 = parse_decimal_1(att.get("grade10"))
                if g10 is not None and g10 < 4:
                    is_retake = True
                    break
            if is_retake:
                s += cr
    return s

def calc_unlearned_credits(terms: List[Dict[str, Any]]) -> int:
    s = 0
    for term in terms:
        if term.get("mode") != "summary":
            continue
        summ = term.get("summary") or {}
        g4 = parse_decimal_2(summ.get("gpa4"))
        c = parse_int_safe(summ.get("credits")) or 0
        if c > 0 and g4 is None:
            s += c
    return s


# ====== API ======
class CalcRequest(BaseModel):
    state: Dict[str, Any]
    target: float

@app.get("/")
def home():
    return FileResponse("index.html")

@app.post("/api/calc")
def api_calc(req: CalcRequest):
    raw_state = req.state or {}
    terms_in = raw_state.get("terms") or []

    # Build view model for terms (tính sẵn chữ/hệ4/đánh giá/ghi chú...)
    terms_vm = []
    for term in terms_in:
        t = {
            "mode": term.get("mode") or "courses",
            "collapsed": bool(term.get("collapsed", False)),
            "summary": term.get("summary") or {"gpa4": "", "credits": ""},
            "courses": []
        }

        courses_in = term.get("courses") or []
        if t["mode"] == "courses":
            for course in courses_in:
                ensure_course_shape(course)
                course_vm = {
                    "name": course.get("name") or "",
                    "credits": course.get("credits") or "",
                    "attempts": [],
                    "hasExtra": len(course.get("attempts", [])) >= 2
                }

                atts = course.get("attempts", [])
                for i, att in enumerate(atts):
                    g10 = parse_decimal_1(att.get("grade10"))
                    conv = from10_to_letter_gpa4(g10)
                    evalv = evaluation_from_gpa4(conv["gpa4"])

                    action = None
                    if i == 0 and conv["letter"] != "—":
                        action = get_course_action(conv["letter"])

                    course_vm["attempts"].append({
                        "type": att.get("type") or ("main" if i == 0 else "upgrade"),
                        "attemptLabel": attempt_label(att.get("type") or ("main" if i == 0 else "upgrade")),
                        "grade10": att.get("grade10") if att.get("grade10") is not None else "",
                        "letter": conv["letter"],
                        "gpa4": conv["gpa4"],
                        "eval": evalv,
                        "evalClass": eval_class(evalv),
                        "action": action
                    })

                t["courses"].append(course_vm)

        # term summary
        t["termSummary"] = calc_term_totals(term)
        terms_vm.append(t)

    totals = calc_totals(terms_in)
    retake_credits = calc_retake_credits(terms_in)
    unlearned_credits = calc_unlearned_credits(terms_in)

    # Goal 계산
    target = float(req.target)
    degName = "Xuất sắc" if target >= 3.6 else "Giỏi" if target >= 3.2 else "Khá" if target >= 2.5 else "—"
    goalLine = f"Mục tiêu của bạn là loại bằng: {degName} (>= {target:.2f})"

    S_cur = totals["S_pass"]
    C_cur = totals["C_pass"]

    if unlearned_credits <= 0:
        need = "—"
        need_note = "Hãy tạo các kỳ chưa học (Nhập tổng kết kỳ), nhập tín chỉ và để trống GPA."
        need_danger = False
    else:
        need_val = (target * (C_cur + unlearned_credits) - S_cur) / unlearned_credits
        need_clamped = clamp(need_val, 0.0, 4.0)
        need = f"{need_clamped:.2f}"
        if need_val > 4:
            need_note = f"Để lấy được bằng {degName}, các kỳ còn lại trung bình bạn phải đạt > 4.00 (không khả thi)."
            need_danger = True
        else:
            need_note = f"Để lấy được bằng {degName}, các kỳ học còn lại trung bình bạn phải đạt {need_clamped:.2f} (hệ 4)."
            need_danger = False

    return {
        "terms": terms_vm,
        "overview": {
            "creditsAll": totals["C_all"],
            "creditsPass": totals["C_pass"],
            "gpaAll": round((totals["gpaAll"] if totals["C_all"] else 0.0) + 1e-12, 2),
            "gpaPass": round((totals["gpaPass"] if totals["C_pass"] else 0.0) + 1e-12, 2),
            "creditsRetake": retake_credits,
            "degree": degree_from_cgpa(totals["gpaPass"] if totals["C_pass"] else 0.0),
        },
        "goal": {
            "unlearnedCredits": unlearned_credits,
            "goalLine": goalLine,
            "need": need,
            "needNote": need_note,
            "needDanger": need_danger
        }
    }
