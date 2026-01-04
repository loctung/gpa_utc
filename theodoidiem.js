const LS_KEY = "study_tracker_v2";
const GUIDE_KEY = "study_tracker_guide_collapsed";
const $ = (id) => document.getElementById(id);

function loadState() {
  try {
    const parsed = JSON.parse(localStorage.getItem(LS_KEY));
    const state = parsed || { terms: [] };

    (state.terms || []).forEach(t => {
      if (!t.summary) t.summary = { gpa4: "", credits: "" };
      if (!t.mode) t.mode = "courses";
      if (typeof t.collapsed !== "boolean") t.collapsed = false;
      if (!Array.isArray(t.courses)) t.courses = [];

      (t.courses || []).forEach(c => {
        if (!Array.isArray(c.attempts)) {
          const g10 = c.grade10 ?? "";
          c.attempts = [{ type: "main", grade10: g10 }];
          delete c.grade10;
        }
        if (!c.attempts.length) c.attempts = [{ type: "main", grade10: "" }];
      });
    });

    return state;
  } catch {
    return { terms: [] };
  }
}

let state = loadState();

function saveState() {
  localStorage.setItem(LS_KEY, JSON.stringify(state));
}

// ====== Input helpers (để gõ đẹp, KHÔNG phải tính GPA) ======
function normalizeOneDecimal(raw) {
  let s = String(raw ?? "").trim();
  if (!s) return "";
  s = s.replace(",", ".");
  s = s.replace(/[^\d.]/g, "");
  const firstDot = s.indexOf(".");
  if (firstDot !== -1) {
    s = s.slice(0, firstDot + 1) + s.slice(firstDot + 1).replace(/\./g, "");
    s = s.replace(/^(\d+)\.(\d).*/, "$1.$2");
  } else {
    s = s.replace(/^0+(\d)/, "$1");
  }
  return s;
}

function normalizeTwoDecimals(raw) {
  let s = String(raw ?? "").trim();
  if (!s) return "";
  s = s.replace(",", ".");
  s = s.replace(/[^\d.]/g, "");
  const firstDot = s.indexOf(".");
  if (firstDot !== -1) {
    s = s.slice(0, firstDot + 1) + s.slice(firstDot + 1).replace(/\./g, "");
    s = s.replace(/^(\d+)\.(\d{0,2}).*$/, (m, a, b) => b ? `${a}.${b}` : `${a}.`);
  } else {
    s = s.replace(/^0+(\d)/, "$1");
  }
  return s;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, m => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[m]));
}
function escapeAttr(s) { return escapeHtml(s).replace(/"/g, "&quot;"); }

// ====== Gọi backend để lấy dữ liệu đã tính ======
async function fetchViewModel() {
  const target = Number($("target")?.value || 2.5);

  const res = await fetch("/api/calc", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ state, target })
  });

  if (!res.ok) throw new Error("Không gọi được API /api/calc");
  return await res.json();
}

// ===== UI render =====
async function render() {
  let vm;
  try {
    vm = await fetchViewModel();
  } catch (e) {
    console.error(e);
    return;
  }

  const container = $("terms");
  container.innerHTML = "";

  (vm.terms || []).forEach((term, idx) => {
    const div = document.createElement("div");
    div.className = "term";

    const showToggle = term.mode === "courses";
    const toggleText = term.collapsed ? "Hiện" : "Ẩn";

    div.innerHTML = `
      <div class="row" style="justify-content:space-between;align-items:center">
        <h3 style="margin:0">Kỳ ${idx + 1}</h3>
        <div class="row" style="align-items:center">
          ${showToggle ? `
            <button class="btn ghost small" data-act="toggleTerm" data-idx="${idx}">
              ${toggleText}
            </button>
          ` : ""}
          <button class="btn danger" data-act="del" data-idx="${idx}">Xóa kỳ</button>
        </div>
      </div>

      <div class="row" style="margin-top:10px">
        <div>
          <label>Chế độ nhập</label>
          <select data-act="mode" data-idx="${idx}">
            <option value="courses" ${term.mode === "courses" ? "selected" : ""}>Nhập theo môn</option>
            <option value="summary" ${term.mode === "summary" ? "selected" : ""}>Nhập tổng kết kỳ</option>
          </select>
        </div>
      </div>

      <div data-sec="courses" style="display:${term.mode === "courses" && !term.collapsed ? "block" : "none"};margin-top:10px">
        ${renderCoursesTable(term, idx)}
        <div class="row" style="justify-content:flex-end;margin-top:10px">
          <button class="btn primary" data-act="addCourse" data-idx="${idx}">+ Thêm môn</button>
        </div>
      </div>

      <div data-sec="summary" style="display:${term.mode === "summary" ? "block" : "none"};margin-top:10px">
        <div class="row">
          <div>
            <label>GPA kỳ (hệ 4)</label>
            <input inputmode="decimal" data-act="sumGpa4" data-idx="${idx}"
              value="${escapeAttr(term.summary?.gpa4 ?? "")}"
              placeholder="VD: 3.45 hoặc 3,45 (để trống nếu chưa học)" />
          </div>
          <div>
            <label>Tổng tín chỉ kỳ</label>
            <input inputmode="numeric" data-act="sumCredits" data-idx="${idx}"
              value="${escapeAttr(term.summary?.credits ?? "")}" placeholder="VD: 18" />
          </div>
          <div class="muted" style="max-width:420px">
            * Nếu kỳ này chưa học thì chỉ cần nhập tổng tín chỉ là được.
          </div>
        </div>
      </div>

      ${term.mode === "courses" ? `
        <div class="termSummary" id="termSum-${idx}">
          ${renderTermSummary(term, idx)}
        </div>
      ` : ""}
    `;

    container.appendChild(div);
  });

  // update tổng quan
  $("creditsAll").textContent = String(vm.overview.creditsAll);
  $("creditsPass").textContent = String(vm.overview.creditsPass);
  $("gpaAll").textContent = Number(vm.overview.gpaAll).toFixed(2);
  $("gpaPass").textContent = Number(vm.overview.gpaPass).toFixed(2);
  $("creditsRetake").textContent = String(vm.overview.creditsRetake);
  $("degree").textContent = vm.overview.degree || "—";

  $("unlearnedCredits").textContent = String(vm.goal.unlearnedCredits);
  $("goalLine").textContent = vm.goal.goalLine || "—";
  $("need").textContent = vm.goal.need ?? "—";
  $("needNote").textContent = vm.goal.needNote || "";

  const needBox = $("needBox");
  if (vm.goal.needDanger) needBox.classList.add("danger");
  else needBox.classList.remove("danger");

  saveState();
}

function renderTermSummary(term, idx) {
  const t = term.termSummary;
  return `
    <div class="muted" style="margin-bottom:8px"><b>Tổng kết kỳ</b></div>
    <div class="grid4">
      <div><span class="muted">Tổng TC (đạt + không đạt):</span> <b id="tCAll-${idx}">${t.C_all}</b></div>
      <div><span class="muted">TC tích lũy (chỉ đạt):</span> <b id="tCPass-${idx}">${t.C_pass}</b></div>
      <div><span class="muted">TB hệ 4 (đạt + không đạt):</span> <b id="tGAll-${idx}">${Number(t.gpaAll).toFixed(2)}</b></div>
      <div><span class="muted">TB tích lũy hệ 4 (chỉ đạt):</span> <b id="tGPass-${idx}">${Number(t.gpaPass).toFixed(2)}</b></div>
    </div>
  `;
}

function renderCoursesTable(term, termIdx) {
  const courses = term.courses || [];
  const rows = courses.map((course, cIdx) => {
    const attempts = course.attempts || [];
    const rowspan = attempts.length || 1;

    let attemptRows = "";
    for (let aIdx = 0; aIdx < attempts.length; aIdx++) {
      const att = attempts[aIdx];

      const isExtra = aIdx > 0;
      const rowClass = isExtra ? "retry-row" : "";
      const leftLabel = isExtra ? `<div class="retry-label">${escapeHtml(att.attemptLabel || "")}</div>` : "";

      let actionCell = "";
      if (!isExtra) {
        if (att.action && !course.hasExtra) {
          actionCell = `
            <button class="link-btn ${att.action.kind === "retake" ? "danger" : ""}"
              data-act="addAttempt"
              data-kind="${att.action.kind}"
              data-idx="${termIdx}"
              data-cidx="${cIdx}">
              ${escapeHtml(att.action.label)}
            </button>
          `;
        } else {
          actionCell = `<span class="muted">—</span>`;
        }
      } else {
        actionCell = `
          <button class="link-btn danger"
            data-act="removeAttempt"
            data-idx="${termIdx}"
            data-cidx="${cIdx}"
            data-aidx="${aIdx}">
            Xóa lần này
          </button>
        `;
      }

      attemptRows += `
        <tr class="${rowClass}">
          ${aIdx === 0 ? `
            <td class="nowrap" rowspan="${rowspan}">${cIdx + 1}</td>
            <td rowspan="${rowspan}">
              <input class="course-name" data-act="cName" data-idx="${termIdx}" data-cidx="${cIdx}"
                value="${escapeAttr(course.name || "")}" placeholder=""/>
            </td>
            <td rowspan="${rowspan}">
              <input class="course-credits" inputmode="numeric" data-act="cCredits" data-idx="${termIdx}" data-cidx="${cIdx}"
                value="${escapeAttr(course.credits ?? "")}" placeholder="" />
            </td>
          ` : ""}

          <td>
            ${leftLabel}
            <input class="course-grade" inputmode="decimal"
              data-act="cGrade10"
              data-idx="${termIdx}"
              data-cidx="${cIdx}"
              data-aidx="${aIdx}"
              value="${escapeAttr(att.grade10 ?? "")}"
              placeholder="" />
          </td>

          <td class="nowrap">
            <span class="badge">${escapeHtml(att.letter ?? "—")}</span>
          </td>

          <td class="nowrap">
            <span>${att.gpa4 == null ? "—" : Number(att.gpa4).toFixed(1)}</span>
          </td>

          <td class="nowrap">
            <span class="badge ${att.evalClass || ""}">
              ${escapeHtml(att.eval ?? "—")}
            </span>
          </td>

          <td class="nowrap">
            ${aIdx === 0
              ? `<span>${actionCell}</span>`
              : actionCell
            }
          </td>

          ${aIdx === 0 ? `
            <td rowspan="${rowspan}">
              <button class="btn danger" data-act="delCourse" data-idx="${termIdx}" data-cidx="${cIdx}">Xóa</button>
            </td>
          ` : ""}
        </tr>
      `;
    }

    return attemptRows;
  }).join("");

  return `
    <table>
      <thead>
        <tr>
          <th>STT</th>
          <th>Tên môn</th>
          <th>Tín chỉ *</th>
          <th>Điểm hệ 10 *</th>
          <th>Điểm chữ</th>
          <th>Hệ 4</th>
          <th>Đánh giá</th>
          <th>Ghi chú</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        ${rows || `<tr><td colspan="9" class="muted">Chưa có môn nào.</td></tr>`}
      </tbody>
    </table>
  `;
}

// ===== Events =====
document.addEventListener("click", (e) => {
  const btn = e.target.closest("button");
  if (!btn) return;
  const act = btn.dataset.act;

  if (btn.id === "addTerm") {
    if (state.terms.length >= 10) { alert("Tối đa 10 kỳ."); return; }
    state.terms.push({
      name: "",
      mode: "courses",
      collapsed: false,
      summary: { gpa4: "", credits: "" },
      courses: []
    });
    render();
    return;
  }

  if (btn.id === "reset") {
    if (confirm("Xóa toàn bộ dữ liệu đã lưu?")) {
      localStorage.removeItem(LS_KEY);
      state = loadState();
      render();
    }
    return;
  }

  if (act === "toggleTerm") {
    const idx = +btn.dataset.idx;
    const term = state.terms[idx];
    if (term && term.mode === "courses") {
      term.collapsed = !term.collapsed;
      render();
    }
    return;
  }

  if (act === "del") {
    const idx = +btn.dataset.idx;
    state.terms.splice(idx, 1);
    render();
    return;
  }

  if (act === "addCourse") {
    const idx = +btn.dataset.idx;
    state.terms[idx].courses.push({
      name: "",
      credits: "",
      attempts: [{ type: "main", grade10: "" }]
    });
    render();
    return;
  }

  if (act === "delCourse") {
    const idx = +btn.dataset.idx;
    const cidx = +btn.dataset.cidx;
    state.terms[idx].courses.splice(cidx, 1);
    render();
    return;
  }

  if (act === "addAttempt") {
    const idx = +btn.dataset.idx;
    const cidx = +btn.dataset.cidx;
    const kind = btn.dataset.kind;

    const course = state.terms[idx].courses[cidx];
    if (!Array.isArray(course.attempts) || course.attempts.length === 0) {
      course.attempts = [{ type: "main", grade10: "" }];
    }
    if (course.attempts.length >= 2) return;

    course.attempts.push({ type: kind, grade10: "" });
    render();
    return;
  }

  if (act === "removeAttempt") {
    const idx = +btn.dataset.idx;
    const cidx = +btn.dataset.cidx;
    const aidx = +btn.dataset.aidx;

    const course = state.terms[idx].courses[cidx];
    if (!Array.isArray(course.attempts)) return;

    const ai = Number(aidx);
    if (ai > 0 && course.attempts.length > ai) {
      course.attempts.splice(ai, 1);
      render();
    }
  }
});

document.addEventListener("input", (e) => {
  const el = e.target;
  const act = el.dataset.act;
  if (!act) return;

  const idx = +el.dataset.idx;

  if (act === "mode") {
    state.terms[idx].mode = el.value;
    render();
    return;
  }

  if (act === "sumGpa4") {
    let fixed = normalizeTwoDecimals(el.value);
    state.terms[idx].summary.gpa4 = fixed;
    el.value = fixed;
    render();
    return;
  }

  if (act === "sumCredits") {
    state.terms[idx].summary.credits = String(el.value ?? "").replace(/[^\d]/g, "");
    el.value = state.terms[idx].summary.credits;
    render();
    return;
  }

  if (act === "cName") {
    const cidx = +el.dataset.cidx;
    state.terms[idx].courses[cidx].name = el.value;
    saveState();
    return;
  }

  if (act === "cCredits") {
    const cidx = +el.dataset.cidx;
    state.terms[idx].courses[cidx].credits = String(el.value ?? "").replace(/[^\d]/g, "");
    el.value = state.terms[idx].courses[cidx].credits;
    render();
    return;
  }

  if (act === "cGrade10") {
    const cidx = +el.dataset.cidx;
    const aidx = +el.dataset.aidx;

    const fixed = normalizeOneDecimal(el.value);
    const course = state.terms[idx].courses[cidx];
    if (!Array.isArray(course.attempts) || course.attempts.length === 0) {
      course.attempts = [{ type: "main", grade10: "" }];
    }
    course.attempts[aidx].grade10 = fixed;
    el.value = fixed;

    render();
    return;
  }
});

$("target").addEventListener("change", () => {
  render();
  saveState();
});

// Thu gọn / mở Hướng dẫn + lưu localStorage
function setGuideCollapsed(collapsed) {
  const body = document.getElementById("guideBody");
  const btn = document.getElementById("toggleGuide");
  if (!body || !btn) return;

  body.style.display = collapsed ? "none" : "block";
  btn.textContent = collapsed ? "Mở ra" : "Thu gọn";
  localStorage.setItem(GUIDE_KEY, collapsed ? "1" : "0");
}
document.getElementById("toggleGuide")?.addEventListener("click", () => {
  const cur = localStorage.getItem(GUIDE_KEY) === "1";
  setGuideCollapsed(!cur);
});
setGuideCollapsed(localStorage.getItem(GUIDE_KEY) === "1");

// Init
render();
