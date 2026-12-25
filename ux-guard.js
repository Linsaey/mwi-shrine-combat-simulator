/*!
 * MWI 神龛战斗模拟器 — 交互防呆层 (ux-guard)
 *
 * 放置要求（重要）：本文件必须与 bundle.js 同级（站点根目录），不要放进 js/ 等子目录。
 * 原因：bundle.js 的 webpack 自动探测 publicPath 时会取“最后一个带绝对 src 的 <script>”，
 * 若本文件在 js/ 下，worker 分包会被解析成 /js/2.bundle.js（404），表现为点“开始模拟”后一直 0%。
 *
 * 作用：
 *   1. 把阻塞式原生 alert() 换成不阻塞的 toast 提示（内置浏览器/移动端 WebView 里
 *      原生弹窗会挂住主线程，表现为“点了开始模拟没反应、页面假死”）。
 *   2. 未勾选任何玩家就点“开始模拟”时，给出明确提示并中止本次派发，而不是静默/假死。
 *   3. 选了地下城但没勾“模拟地下城”时给出提示，避免误按区域模拟。
 * 可整层回滚：删除 index.html 中对本文件的 <script> 引用即可。
 */
(function () {
  "use strict";

  var TOAST_ID = "mwiUxToast";
  var toastEl = null;
  var toastTimer = null;

  function ensureToast() {
    if (toastEl && document.body && document.body.contains(toastEl)) return toastEl;
    toastEl = document.createElement("div");
    toastEl.id = TOAST_ID;
    toastEl.setAttribute("role", "status");
    toastEl.setAttribute("aria-live", "polite");
    toastEl.style.cssText = [
      "position:fixed",
      "left:50%",
      "bottom:96px",
      "transform:translateX(-50%)",
      "max-width:min(92vw, 460px)",
      "padding:10px 14px",
      "border-radius:10px",
      "background:rgba(28,30,36,.94)",
      "color:#fff",
      "font-size:14px",
      "line-height:1.45",
      "box-shadow:0 6px 20px rgba(0,0,0,.28)",
      "z-index:3000",
      "pointer-events:none",
      "opacity:0",
      "transition:opacity .18s ease",
      "text-align:center",
    ].join(";");
    document.body.appendChild(toastEl);
    return toastEl;
  }

  function showToast(message, kind) {
    var text = String(message == null ? "" : message).trim();
    if (!text || !document.body) return;
    var el = ensureToast();
    el.textContent = text;
    el.style.background = kind === "warn" ? "rgba(176,60,48,.96)" : "rgba(28,30,36,.94)";
    el.style.opacity = "1";
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.style.opacity = "0";
    }, kind === "warn" ? 4200 : 2800);
  }

  window.__mwiToast = showToast;

  // 1) 原生 alert 会阻塞主线程，这里统一改成 toast。
  window.alert = function (message) {
    showToast(message, "info");
  };

  // 2) “开始模拟”前置检查
  function selectedPlayerCount() {
    return document.querySelectorAll(".player-checkbox:checked").length;
  }

  function firstInvalidInModal() {
    var modal = document.getElementById("startSimulationModal");
    if (!modal) return null;
    return modal.querySelector(":invalid");
  }

  function labelOf(el) {
    if (!el) return "";
    var byFor = el.id
      ? document.querySelector('label[for="' + el.id.replace(/"/g, '\\"') + '"]')
      : null;
    var text =
      (byFor && byFor.textContent) ||
      el.getAttribute("aria-label") ||
      el.id ||
      el.tagName;
    return String(text).replace(/\s+/g, " ").trim().slice(0, 24);
  }

  // 面板内的常驻提示：未勾选玩家时直接显示在“开始模拟”按钮上方
  var HINT_ID = "mwiPlayerHint";

  function refreshPlayerHint() {
    var modal = document.getElementById("startSimulationModal");
    if (!modal) return;
    var startBtn = modal.querySelector("#buttonStartSimulation");
    if (!startBtn) return;
    var hint = document.getElementById(HINT_ID);
    if (!hint) {
      hint = document.createElement("div");
      hint.id = HINT_ID;
      hint.style.cssText =
        "margin:8px 0 0;font-size:13px;line-height:1.4;color:#d94f3d;text-align:center;";
      startBtn.parentNode.insertBefore(hint, startBtn);
    }
    var empty = selectedPlayerCount() === 0;
    hint.textContent = empty ? "请至少勾选一名玩家" : "";
    hint.style.display = empty ? "block" : "none";
  }

  // 原生 alert 被替换后，Bootstrap 仍会把面板关掉，这里补回打开状态
  function keepModalOpen() {
    var modal = document.getElementById("startSimulationModal");
    if (!modal) return;
    setTimeout(function () {
      if (!modal.classList.contains("show") && window.bootstrap && window.bootstrap.Modal) {
        window.bootstrap.Modal.getOrCreateInstance(modal).show();
      }
      refreshPlayerHint();
    }, 120);
  }

  function onDocumentClickCapture(event) {
    var target = event.target;
    var startBtn = target && target.closest ? target.closest("#buttonStartSimulation") : null;
    if (!startBtn) return;

    // 未勾选玩家：原来的 alert 会假死，这里直接拦下并提示。
    if (selectedPlayerCount() === 0) {
      event.preventDefault();
      event.stopImmediatePropagation();
      showToast("请先勾选至少一个玩家（Player 1–5）再开始模拟", "warn");
      keepModalOpen();
      refreshPlayerHint();
      var firstBox = document.querySelector("input.player-checkbox");
      if (firstBox && firstBox.scrollIntoView) {
        firstBox.scrollIntoView({ block: "center", behavior: "smooth" });
      }
      return;
    }

    // 有必填项没填：给出可读提示（仍保留浏览器自带校验）。
    var invalid = firstInvalidInModal();
    if (invalid) {
      showToast("有必填项未填写：" + labelOf(invalid), "warn");
      return;
    }

    // 选了地下城但没勾“模拟地下城”：本次会按区域跑，先提醒。
    var dungeonToggle = document.getElementById("simDungeonToggle");
    var dungeonSelect = document.getElementById("selectDungeon");
    if (
      dungeonToggle &&
      dungeonSelect &&
      !dungeonToggle.checked &&
      dungeonSelect.value &&
      dungeonSelect.selectedIndex > 0
    ) {
      showToast("提醒：未勾选“模拟地下城”，本次将按已选区域模拟", "info");
    }
  }

  document.addEventListener("click", onDocumentClickCapture, true);

  // 3) 模拟进行中给出可感知反馈（避免长任务看起来“没反应”）
  var lastTickLog = 0;
  function watchRunState() {
    var bar = document.getElementById("simulationProgressBar");
    var stopBtn = document.getElementById("buttonStopSimulation");
    if (!bar || !stopBtn) return;
    var running = stopBtn.style.display === "block";
    var text = (bar.textContent || "").trim();
    if (running && text) {
      var now = Date.now();
      if (now - lastTickLog > 6000) {
        lastTickLog = now;
        showToast("模拟进行中：" + text, "info");
      }
    }
  }
  setInterval(watchRunState, 1500);

  // 4) 玩家勾选变化 / 面板打开时刷新提示
  document.addEventListener(
    "change",
    function (event) {
      var t = event.target;
      if (t && t.classList && t.classList.contains("player-checkbox")) {
        refreshPlayerHint();
      }
    },
    true
  );
  document.addEventListener("shown.bs.modal", refreshPlayerHint, true);
  window.addEventListener("load", refreshPlayerHint);
  if (document.readyState !== "loading") refreshPlayerHint();
})();
