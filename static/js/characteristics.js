
// ===== 全域狀態 =====
const charState = {
  filters: null,             // {study_period, age, sex, ascvd}
  points: [],                // /characteristics?action=scatter 回來的 points
  rows: [],                  // /characteristics?action=table   回來的 rows
  selectedVars: new Set(),   // 被勾選的 VarName
  table: null                // DataTable 實例
};

$(document).ready(function () {
  
  $("#charSubgroupFilter").hide();
  
  charScatter = new CharScatter('charScatter');
  charBox     = new CharBox('charMeanBox');
  charTable   = new CharTable('charTable', charState, () => {
    charScatter.buildFromSelection(charState);
    charBox.buildFromSelection(charState);  // 依照表格勾選重繪散點圖
  });

  const charFilter = new SubgroupFilter({
    container: '#charSubgroupFilter',
    config: SubgroupFilter.defaultConfig,
    tabSelector: '#char',
    applyBtnId: 'charApplyBtn',
    onApply: (filters) => {
      const qp = charFilter.toQueryParams();
      const study_period = $('input[name="study_period"]:checked').val() ?? '0';
      
      fetchAndDrawChart({
        study_period,
        age: qp.age, sex: qp.sex, ascvd: qp.ascvd
      });
    }
  });
  
  $("#search").on("click", function () {
    $("#charSubgroupFilter").show(); 
    charFilter.render();             
  });
  
  // 綁定分頁事件，若一載入就在 #char 也會立即 render
  charFilter.attachToTabOnce();
});

// 拉資料 + 繪圖
async function fetchAndDrawChart({ study_period, age, sex, ascvd }) {
  // 1) 並行抓 scatter + table（後端兩個 action）
  const qs = new URLSearchParams({ study_period, age, sex, ascvd });
  const [scatterResp, boxResp, tableResp] = await Promise.all([
    fetch(`${BASE_URL}/characteristics/?${qs.toString()}&action=scatter`),
    fetch(`${BASE_URL}/characteristics/?${qs.toString()}&action=box`),
    fetch(`${BASE_URL}/characteristics/?${qs.toString()}&action=table`)
  ]);

  if (!scatterResp.ok || !boxResp.ok || !tableResp.ok) {
    console.error('char api error', scatterResp.status, boxResp.status, tableResp.status);
    return;
  }

  const [scatterData, boxData, tableData] = await Promise.all([
    scatterResp.json(),
    boxResp.json(),
    tableResp.json()
  ]);

  // 2) 更新全域 state
  charState.filters = { study_period, age, sex, ascvd };
  charState.points  = Array.isArray(scatterData.points) ? scatterData.points : [];
  charState.meanBox = {
    mean_points: Array.isArray(boxData?.mean_points) ? boxData.mean_points : (boxData?.mean_points ?? []),
    box_points:  Array.isArray(boxData?.box_points)  ? boxData.box_points  : (boxData?.box_points  ?? [])
  };
  charState.rows    = Array.isArray(tableData.rows)     ? tableData.rows     : [];

  // 3) 預設不預選任何變項 → 圖顯示全部
  charState.selectedVars.clear();

  // 4) 依目前 selection（空 = 全部）重繪圖；重建/重載表格
  charScatter.buildFromSelection(charState);
  charTable.buildOrReload(charState.rows);
  if (!charBox) charBox = new CharBox('charMeanBox');
  charBox.setData(charState.meanBox);  // 丟進去 { mean_points, box_points }
  charBox.render();

  // 5) 顯示區塊並捲到圖
  $('#charCharts').show();
  document.getElementById('charCharts')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// === 子篩選框 ===
class SubgroupFilter {
  /**
   * @param {Object} opts
   * @param {string|HTMLElement|jQuery} opts.container  放篩選器的容器（不存在會自動建立）
   * @param {Array}  opts.config                         你的 SUBGROUP_CONFIG
   * @param {string} [opts.title='Subgroup analysis']    卡片標題
   * @param {string} [opts.applyBtnId='charApplyBtn']    Apply 按鈕 id
   * @param {Function} [opts.onApply]                    點擊 Apply 後回調 (filters) => {}
   * @param {string} [opts.tabSelector='#char']          所屬分頁選擇器（用於 shown.bs.tab 初始化）
  */
 static defaultConfig = [
   { key: "age", label: "Age Groups", type: "radio",
    options: [{ value: 0, label: "All", default: true },
      { value: 1, label: "0 - 39" },
      { value: 2, label: "40 - 64" },
      { value: 3, label: "65+" }] },
      { key: "sex", label: "Sex", type: "radio",
        options: [{ value: 0, label: "All", default: true },
          { value: 1, label: "Male" },
          { value: 2, label: "Female" }] },
          { key: "ascvd", label: "History of ASCVD", type: "radio",
            options: [{ value: 0, label: "All", default: true },
              { value: 1, label: "With ASCVD history" },
              { value: 2, label: "Without ASCVD history" }] }
            ];
            
            constructor({ container, config, title = 'Subgroup analysis', applyBtnId = 'charApplyBtn', onApply, tabSelector = '#char' }) {
              this.containerSel = container;
              this.$root = $(container);
              this.config = Array.isArray(config) ? config : SubgroupFilter.defaultConfig;
              this.title = title;
              this.applyBtnId = applyBtnId;
              this.onApply = typeof onApply === 'function' ? onApply : null;
              this.tabSelector = tabSelector;
              this._ns = `.sgf_${Math.random().toString(36).slice(2)}`;
            }
            
            // 建立容器（若不存在）
            _ensureContainer() {
              if ($(this.containerSel).length === 0) {
                // 預設插到對應 tab 裡面
                const $tab = $(this.tabSelector);
                if ($tab.length === 0) throw new Error(`Tab container "${this.tabSelector}" not found`);
                const id = this.containerSel.toString().startsWith('#') ? this.containerSel.slice(1) : 'charSubgroupFilter';
                $tab.append(`<div id="${id}" class="mt-3"></div>`);
                this.$root = $(this.containerSel);
              } else {
                this.$root = $(this.containerSel);
              }
            }
            
            // 渲染 UI
            render() {
              this._ensureContainer();
              this.$root.empty();
              
              const $box = $('<div class="card p-3" />');
              $box.append(`<h6 class="mb-3 fw-bold">${this.title}</h6>`);
              
              this.config.forEach(group => {
                const groupId = `sg_${group.key}`;
                const $row = $('<div class="mb-2 d-flex align-items-center flex-wrap" />');
                $row.append(`<span class="me-3">${group.label}:</span>`);
                
                (group.options || []).forEach(opt => {
                  const id = `${groupId}_${opt.value}`;
                  const checked = !!opt.default;
                  $row.append(`
                    <div class="form-check form-check-inline me-2">
                    <input class="form-check-input" type="${group.type || 'radio'}"
                    name="${group.key}" id="${id}" value="${opt.value}"
                    ${checked ? 'checked' : ''}>
                    <label class="form-check-label" for="${id}">${opt.label}</label>
                    </div>
                    `);
                  });
                  
                  $box.append($row);
                });
                
                $box.append(`
                  <div class="d-flex justify-content-end mt-2">
                  <button id="${this.applyBtnId}" class="btn btn-primary">Apply</button>
                  </div>
                  `);
                  
                  this.$root.append($box);
                  this._bindApply();
                  return this;
                }
                
                // 綁定 Apply
                _bindApply() {
                  this.$root.off(`click${this._ns}`, `#${this.applyBtnId}`);
                  this.$root.on(`click${this._ns}`, `#${this.applyBtnId}`, () => {
                    const filters = this.getValues();   // { age:[v], sex:[v], ascvd:[v] }
                    if (this.onApply) this.onApply(filters);
                  });
                }
                
                // 讀值（維持你原格式）
                getValues() {
                  const result = {};
                  this.config.forEach(group => {
                    const vStr = this.$root.find(`input[name="${group.key}"]:checked`).val();
                    const v = (vStr === undefined) ? 0 : Number(vStr);
                    result[group.key] = [v];
                  });
                  return result;
                }
                
                // 設值（支援 {key:value} 或 {key:[value]}）
                setValues(values = {}) {
                  Object.entries(values).forEach(([key, val]) => {
                    const v = Array.isArray(val) ? val[0] : val;
                    this.$root.find(`input[name="${key}"][value="${v}"]`).prop('checked', true);
                  });
                  return this;
                }
                
                // 給後端的扁平參數
                toQueryParams() {
                  const vals = this.getValues();
                  const flat = {};
                  Object.keys(vals).forEach(k => flat[k] = vals[k][0]);
                  return flat; // { age:0, sex:1, ascvd:2 }
                }
                
                // 動態更新 config 並重繪
                updateConfig(newConfig = []) {
                  this.config = Array.isArray(newConfig) ? newConfig : [];
                  return this.render();
                }
                
                // 綁定 Bootstrap tab 顯示時初始化（只做一次）
                attachToTabOnce() {
                  document.removeEventListener('shown.bs.tab', this._tabHandler, false); // 清舊 handler（若有）
                  this._tabHandler = (e) => {
                    const target = e.target.getAttribute('data-bs-target') || e.target.getAttribute('href');
                    if (target === this.tabSelector) this.render();
                  };
                  document.addEventListener('shown.bs.tab', this._tabHandler, false);
                  
                  // 若一載入就已經在該分頁，立即渲染一次
                  const $tab = $(this.tabSelector);
                  if ($tab.hasClass('active') || $tab.hasClass('show')) this.render();
                  return this;
                }
                
                // 解除事件與清空
                destroy() {
                  if (this._tabHandler) document.removeEventListener('shown.bs.tab', this._tabHandler, false);
                  this.$root.off(this._ns).empty();
                }
}

// === 散點圖 ===
let charScatter = null;
class CharScatter {
  constructor(canvasId) {
    this.canvasId = canvasId;
    this.chart = null;
  }

  static colorByASMD(asmd) {
    const v = Math.abs(Number(asmd ?? 0));
    if (v < 0.1) return '#82d6ab';   // 綠
    if (v <= 0.3) return '#7ac7f4';  // 藍
    return '#f8a8b9';                // 紅
  }

  static diagonalLine(max) {
    const step = Math.ceil(max / 10);
    return Array.from({ length: 11 }, (_, i) => {
      const v = i * step;
      return { x: v, y: v };
    });
  }

  buildFromSelection(state) {
    const useAll = !state || state.selectedVars.size === 0;
    const points = useAll
      ? (state?.points || [])
      : (state.points || []).filter(p => state.selectedVars.has(p.var));
    this.build(points);
  }

  build(points = []) {
    const canvas = document.getElementById(this.canvasId);
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (this.chart) this.chart.destroy();

    // === 動態決定軸範圍 ===
    const xs = points.map(p => p.none_exposure_pct);
    const ys = points.map(p => p.exposure_pct);
    const xMin = Math.min(...xs);
    const xMax = Math.max(...xs);
    const yMin = Math.min(...ys);
    const yMax = Math.max(...ys);
    // 加上 buffer（避免點或文字被切掉）
    const padX = (xMax - xMin) * 0.1 || 5;
    const padY = (yMax - yMin) * 0.1 || 5;
    const xRange = [xMin - padX, xMax + padX];
    const yRange = [yMin - padY, yMax + padY];

    const data = points.map(p => ({
      x: p.none_exposure_pct,
      y: p.exposure_pct,
      _label: p.label || p.var,
      _asmd: p.asmd
    }));

    const line = CharScatter.diagonalLine(Math.max(xRange[1], yRange[1]));

    this.chart = new Chart(ctx, {
      type: 'scatter',
      data: {
        datasets: [
          {
            label: 'Categorical variables',
            data,
            pointBackgroundColor: points.map(p => CharScatter.colorByASMD(p.asmd)),
            pointBorderColor: points.map(p => CharScatter.colorByASMD(p.asmd)),
            pointStyle: 'rectRot',
            pointRadius: 8,
            pointHoverRadius: 8
          },
          {
            label: 'y = x',
            data: line,
            type: 'line',
            borderColor: '#6c757d',
            borderDash: [5, 5],
            borderWidth: 1,
            pointRadius: 0,
            fill: false
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        layout: {
          // 根據軸自動給 padding，避免左下角被切
          padding(ctx) {
            const { scales } = ctx.chart;
            const leftPad = scales?.y?.title?.display ? 80 : 60;
            const bottomPad = scales?.x?.title?.display ? 60 : 40;
            return { top: 30, right: 80, bottom: bottomPad, left: leftPad };
          }
        },
        plugins: {
          legend: { display: false },
          title: {
            display: true,
            text: 'Characteristics Comparison between Very High Risk and High Risk patients',
            font: { size: 16, weight: 'bold' },
            padding: { top: 6, bottom: 16 }
          },
          tooltip: {
            callbacks: {
              title: () => '',
              label: (ctx) => {
                const d = ctx.raw;
                if (!d._label) return null;
                const x = Number(d.x).toFixed(1);
                const y = Number(d.y).toFixed(1);
                const a = (d._asmd == null) ? 'NA' : Math.abs(d._asmd).toFixed(3);
                return [
                  d._label,
                  `High-risk group: ${x}%`,
                  `Very high-risk group: ${y}%`,
                  `ASMD: ${a}`
                ];
              }
            }
          }
        },
        scales: {
          x: {
            title: {
              display: true,
              text: 'Proportions of Characteristics in High Risk Patients (%)',
              font: { size: 14 },
              padding: { top: 10 }
            },
            beginAtZero: false,   // ✅ 關掉自動從 0 開始
            grace: '10%',         // ✅ 在左右兩端加緩衝
            min: xRange[0],
            max: xRange[1],
            ticks: { font: { size: 12 } }
          },
          y: {
            title: {
              display: true,
              text: 'Proportions of Characteristics in Very High Risk Patients (%)',
              font: { size: 14 },
              padding: { bottom: 10 }
            },
            beginAtZero: false,   // ✅ 關掉自動從 0 開始
            grace: '10%',         // ✅ 在上下兩端加緩衝
            min: yRange[0],
            max: yRange[1],
            ticks: { font: { size: 12 } }
          }
        }
      },
      plugins: [
        {
          id: 'asmdLegend',
          afterDraw(chart) {
            const { ctx, chartArea: { right, bottom } } = chart;
            ctx.save();
            ctx.font = '12px sans-serif';
            ctx.textAlign = 'left';

            const legendX = right - 140;
            const legendY = bottom - 80;

            const items = [
              { text: 'ASMD < 0.1', color: '#82d6ab' },
              { text: '0.1 ≤ ASMD < 0.3', color: '#7ac7f4' },
              { text: 'ASMD ≥ 0.3', color: '#f8a8b9' }
            ];

            ctx.fillText('ASMD Group', legendX, legendY);
            items.forEach((it, i) => {
              const y = legendY + 18 * (i + 1);
              ctx.fillStyle = it.color;
              ctx.fillRect(legendX, y - 10, 10, 10);
              ctx.fillStyle = '#000';
              ctx.fillText(it.text, legendX + 15, y);
            });

            ctx.restore();
          }
        }
      ]
    });
  }
}

// === 切換圖表（mean / box） ===
let charBox = null;
class CharBox {
  constructor(canvasId) {
    this.canvasId = canvasId;
    this.chart = null;
    this.mode = 'mean';                 // 'mean' | 'box'
    this.data = { mean_points: [], box_points: [] };
    this.activeSubset = null; 
    this._bindUI();
  }

  static COLORS = {
    exposure:     '#7ac7f4',
    none:         '#f8a8b9',
    exposureFill: 'rgba(34,81,179,0.18)',
    noneFill:     'rgba(224,122,31,0.18)',
  };

  // === 水平誤差線（95% CI）小插件 ===
  static HorizontalErrorBars = {
    id: 'horizontalErrorBars',
    afterDatasetsDraw(chart) {
      const { ctx, chartArea } = chart;

      chart.config.data.datasets.forEach((ds, di) => {
        if (!ds._withErrorBar) return;
        const meta = chart.getDatasetMeta(di);

        // 對整個 dataset 啟用一次 clip
        ctx.save();
        ctx.beginPath();
        ctx.rect(
          chartArea.left,
          chartArea.top,
          chartArea.right - chartArea.left,
          chartArea.bottom - chartArea.top
        );
        ctx.clip();

        ctx.strokeStyle = ds.borderColor || '#333';
        ctx.lineWidth = 1;

        meta.data.forEach((elem, i) => {
          const raw = ds.data[i];
          if (!raw || raw.xMin == null || raw.xMax == null) return;

          const y  = elem.y;
          const x1 = chart.scales.x.getPixelForValue(raw.xMin);
          const x2 = chart.scales.x.getPixelForValue(raw.xMax);

          // 中間水平線
          ctx.beginPath();
          ctx.moveTo(x1, y);
          ctx.lineTo(x2, y);
          ctx.stroke();

          // 端帽
          const hat = 16;
          ctx.beginPath();
          ctx.moveTo(x1, y - hat/2); ctx.lineTo(x1, y + hat/2);
          ctx.moveTo(x2, y - hat/2); ctx.lineTo(x2, y + hat/2);
          ctx.stroke();
        });

        // 結束整個 dataset 的 clip
        ctx.restore();
      });
    }
  };

  // === 水平 boxplot ===
  static HorizontalBoxes = {
    id: 'horizontalBoxes',
    afterDatasetsDraw(chart) {
      const { ctx, chartArea } = chart;

      chart.config.data.datasets.forEach((ds, di) => {
        if (!ds._boxlike) return;
        const meta = chart.getDatasetMeta(di);
        const half = Math.max(8, (meta.data[0]?.height || 14) * 0.35);

        ctx.save();
        ctx.beginPath();
        ctx.rect(
          chartArea.left,
          chartArea.top,
          chartArea.right - chartArea.left,
          chartArea.bottom - chartArea.top
        );
        ctx.clip();

        ctx.lineWidth = 2;
        ctx.fillStyle   = ds.backgroundColor;
        ctx.strokeStyle = ds.borderColor;

        meta.data.forEach((elem, i) => {
          const raw = ds.data[i];
          if (!raw || raw.q1 == null || raw.q3 == null) return;

          const y    = elem.y;
          const yTop = y - half, yBot = y + half;
          const x1   = chart.scales.x.getPixelForValue(raw.q1);
          const x2   = chart.scales.x.getPixelForValue(raw.q3);
          const xm   = (raw.median != null)
            ? chart.scales.x.getPixelForValue(raw.median)
            : null;

          // IQR 盒子
          ctx.beginPath();
          ctx.rect(x1, yTop, x2 - x1, yBot - yTop);
          ctx.fill();
          ctx.stroke();

          // median 線
          if (xm != null && isFinite(xm)) {
            ctx.beginPath();
            ctx.moveTo(xm, yTop);
            ctx.lineTo(xm, yBot);
            ctx.stroke();
          }
        });

        ctx.restore();
      });
    }
  };

  _bindUI() {
    $('#btnMean').off('click').on('click', () => {
      this.mode = 'mean';
      $('#btnMean').removeClass('btn-outline-primary').addClass('btn-primary');
      $('#btnBox').removeClass('btn-primary').addClass('btn-outline-primary');
      this.render();
    });
    $('#btnBox').off('click').on('click', () => {
      this.mode = 'box';
      $('#btnBox').removeClass('btn-outline-primary').addClass('btn-primary');
      $('#btnMean').removeClass('btn-primary').addClass('btn-outline-primary');
      this.render();
    });
  }

  setData(boxApiData) {
    this.data.mean_points = Array.isArray(boxApiData.mean_points) ? boxApiData.mean_points : [];
    this.data.box_points  = Array.isArray(boxApiData.box_points)  ? boxApiData.box_points  : [];
    this.activeSubset = null;
  }

  destroy() { if (this.chart) { this.chart.destroy(); this.chart = null; } }

  // 依「被勾選的 VarName」建立子集合並記住
  buildFromSelection(state) {
    const useAll = !state || state.selectedVars.size === 0;
    const norm = (v) =>
    (typeof v === 'string') ? v.replace(/_(mean|median)$/, '') : v;
    const selectedBases = new Set(
      Array.from(state?.selectedVars ?? []).map(norm)
    );
    const keep = (arr = []) => {
      if (useAll) return arr;
      return arr.filter(p => selectedBases.has(norm(p.var)));
    };
    this.activeSubset = {
      mean_points: keep(this.data.mean_points),
      box_points:  keep(this.data.box_points)
    };
    this.render();
  }

  // 在 CharBox 內新增
  _xScaleConfigFrom(datasets, step = 20) {
    const vals = [];
    datasets.flat().forEach(d => {
      if (d == null) return;
      // mean/CI 型
      if ('x' in d) {
        [d.x, d.xMin, d.xMax].forEach(v => { if (v != null && isFinite(v)) vals.push(v); });
      }
      // box 型
      if ('q1' in d || 'q3' in d || 'median' in d) {
        [d.q1, d.q3, d.median].forEach(v => { if (v != null && isFinite(v)) vals.push(v); });
      }
    });

    if (!vals.length) {
      return {
        type: 'linear',
        ticks: { stepSize: step, callback: (v) => v }
      };
    }

    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const span = Math.max(1e-6, max - min);
    let lo = min - span * 0.05;
    let hi = max + span * 0.05;

    // 把邊界對齊到 step 的整數倍（好看）
    const niceFloor = (x, s) => Math.floor(x / s) * s;
    const niceCeil  = (x, s) => Math.ceil(x / s) * s;
    lo = niceFloor(lo, step);
    hi = niceCeil(hi, step);

    return {
      type: 'linear',
      min: lo,
      max: hi,
      ticks: { stepSize: step, callback: (v) => v }
    };
  }

  _yLabelsFrom(list, accessor) {
    // 依後端順序建立 y 類別標籤
    const set = new Set();
    list.forEach(p => set.add(accessor ? accessor(p) : (p.label || p.var)));
    return Array.from(set);
  }

  render() {
    const canvas = document.getElementById(this.canvasId);
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    this.destroy();

    const src = this.activeSubset ?? this.data;
    if (this.mode === 'mean') this._renderMean(ctx, src.mean_points);
    else this._renderBox(ctx, src.box_points);
  }

  _renderMean(ctx, points = []) {
    if (!points.length) { this.destroy(); return; }

    // 類別清單（依後端順序）
    const cats = this._yLabelsFrom(points, p => p.label || p.var);
    const yIndex = (label) => cats.indexOf(label);
    const SHIFT = 0.18; // 兩組左右位移（可微調 0.15~0.25）

    // 攤平成 dataset（重點：y 用「索引 ± 位移」）
    const exp = [], non = [];
    points.forEach(p => {
      const lab = p.label || p.var;
      const e = p.exposure || {};
      const n = p.none_exposure || {};

      if (e.mean != null) {
        exp.push({ y: yIndex(lab) - SHIFT, x: e.mean, xMin: e.ci_low, xMax: e.ci_high, _lab: lab });
      }
      if (n.mean != null) {
        non.push({ y: yIndex(lab) + SHIFT, x: n.mean, xMin: n.ci_low, xMax: n.ci_high, _lab: lab });
      }
    });

    this.chart = new Chart(ctx, {
      type: 'scatter',
      data: {
        datasets: [
          {
            label: 'Very high-risk group',
            data: exp,
            _withErrorBar: true,
            pointStyle: 'rectRot',
            pointRadius: 8,
            pointBackgroundColor: CharBox.COLORS.exposure,
            pointBorderColor: CharBox.COLORS.exposure,
            borderColor: CharBox.COLORS.exposure
          },
          {
            label: 'High-risk group',
            data: non,
            _withErrorBar: true,
            pointStyle: 'rectRot',
            pointRadius: 8,
            pointBackgroundColor: CharBox.COLORS.none,
            pointBorderColor: CharBox.COLORS.none,
            borderColor: CharBox.COLORS.none
          }
        ]
      },

      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          x: {
            ...this._xScaleConfigFrom([exp, non], 20),
            title: { display: true, text: 'Value' }
          },
          // y 改成數值軸 + 自訂 tick 標籤
          y: {
            type: 'linear',
            min: -0.5,
            max: cats.length - 0.5,
            reverse: true, 
            bounds: 'ticks',            // 讓刻度剛好在邊界
            afterBuildTicks: (axis) => {
              // 只產生 0..N-1 的整數刻度
              axis.ticks = Array.from({ length: cats.length }, (_, i) => ({ value: i }));
            },
            ticks: {
              autoSkip: false,          // 不要自動跳過，確保每列有標籤
              stepSize: 1,
              padding: 6,
              callback: (v) => {
                const i = Math.round(v);
                return cats[i] ?? '';
              }
            },
            title: { display: true, text: 'Variable' }
          }
        },
        plugins: {
          legend: { position: 'top' },
          tooltip: {
            callbacks: {
              title: () => '',
              label: (ctx) => {
                const raw = ctx.raw || {};
                const label = raw._lab ?? cats[Math.round(ctx.parsed.y)] ?? '';
                const m  = raw.x, lo = raw.xMin, hi = raw.xMax;
                return [`${label}`, `${ctx.dataset.label}: mean ${m}`, `95% CI [${lo}, ${hi}]`];
              }
            }
          },
          title: { display: true, text: 'Mean ± 95% CI (Very high-risk group vs High-risk group)' }
        }
      },
      plugins: [CharBox.HorizontalErrorBars]
    });
  }

  _renderBox(ctx, points = []) {
    if (!points.length) { this.destroy(); return; }

    const cats = this._yLabelsFrom(points, p => p.label || p.var);
    const yIndex = (label) => cats.indexOf(label);
    const SHIFT = 0.18;

    const centerX = (q1, q3, med) =>
      (q1 != null && q3 != null) ? (q1 + q3) / 2 : (med ?? null);

    const exp = [], non = [];
    points.forEach(p => {
      const lab = p.label || p.var;
      const e = p.exposure || {};
      const n = p.none_exposure || {};

      if (e.q1 != null && e.q3 != null) {
        exp.push({
          y: yIndex(lab) - SHIFT,
          x: centerX(e.q1, e.q3, e.median),   // ★ 隱形錨點
          q1: e.q1, q3: e.q3, median: e.median,
          _lab: lab
        });
      }
      if (n.q1 != null && n.q3 != null) {
        non.push({
          y: yIndex(lab) + SHIFT,
          x: centerX(n.q1, n.q3, n.median),   // ★ 隱形錨點
          q1: n.q1, q3: n.q3, median: n.median,
          _lab: lab
        });
      }
    });

    this.chart = new Chart(ctx, {
      type: 'scatter', // 用插件畫盒子
      data: {
        datasets: [
          {
            label: 'Very high-risk group',
            data: exp,
            _boxlike: true,
            backgroundColor: CharBox.COLORS.exposureFill,
            borderColor: CharBox.COLORS.exposure,
            pointRadius: 0,
            pointHoverRadius: 0,
            pointHitRadius: 20
          },
          {
            label: 'High-risk group',
            data: non,
            _boxlike: true,
            backgroundColor: CharBox.COLORS.noneFill,
            borderColor: CharBox.COLORS.none,
            pointRadius: 0,
            pointHoverRadius: 0,
            pointHitRadius: 20
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'nearest', intersect: true },
        scales: {
          x: {
            ...this._xScaleConfigFrom([exp, non], 20),
            title: { display: true, text: 'Value' }
          },
          y: {
            type: 'linear',
            min: -0.5,
            max: cats.length - 0.5,
            reverse: true, 
            bounds: 'ticks',            // 讓刻度剛好在邊界
            afterBuildTicks: (axis) => {
              // 只產生 0..N-1 的整數刻度
              axis.ticks = Array.from({ length: cats.length }, (_, i) => ({ value: i }));
            },
            ticks: {
              autoSkip: false,          // 不要自動跳過，確保每列有標籤
              stepSize: 1,
              padding: 6,
              callback: (v) => {
                const i = Math.round(v);
                return cats[i] ?? '';
              }
            },
            title: { display: true, text: 'Variable' }
          }
        },
        plugins: {
          legend: { position: 'top' },
          tooltip: {
            callbacks: {
              title: () => '',
              label: (ctx) => {
                const r = ctx.raw || {};
                const lab = r._lab ?? cats[Math.round(ctx.parsed.y)] ?? '';
                if (r.q1 != null && r.q3 != null) {
                  return [`${lab}`, `${ctx.dataset.label}: median ${r.median ?? 'NA'} (Q1 ${r.q1 ?? 'NA'}, Q3 ${r.q3 ?? 'NA'})`];
                }
                return [`${lab}`, `${ctx.dataset.label}`];
              }
            }
          },
          title: { display: true, text: 'Horizontal Boxplot (Very high-risk group vs High-risk group)' }
        }
      },
      plugins: [CharBox.HorizontalBoxes]
    });
  }
}

// === 總表格 ===
let charTable = null;
class CharTable {
  // onApply: 勾選後按下 Apply 要做的事（通常是重繪圖）
  constructor(tableId, state, onApply) {
    this.tableId = tableId;
    this.state = state;
    this.onApply = typeof onApply === 'function' ? onApply : () => {};
    this.dt = null;
  }

  buildOrReload(rows = []) {
    const tableSel = `#${this.tableId}`;
    const columns = [
      {
        title: '',
        data: null,
        orderable: false,
        className: 'select-checkbox',
        width: '36px',
        render: (data, type, row) => {
          const v = row.var; // 後端 key
          const checked = this.state.selectedVars.has(v) ? 'checked' : '';
          return `<input type="checkbox" class="char-var-check" data-var="${v}" ${checked}>`;
        }
      },
      { title: 'No',                     data: 'no' },
      { title: 'VarLabel',               data: 'label' },
      { title: 'ALL',                    data: 'ALL' },
      { title: 'ALL (%)',                data: 'ALL_bracket' },
      { title: 'Very high-risk group',   data: 'Exposure' },
      { title: 'Very high-risk group (%)',           data: 'Exposure_bracket' },
      { title: 'High-risk group',   data: 'None_exposure' },
      { title: 'High-risk group (%)',      data: 'None_exposure_bracket' },
      { title: 'ASMD',                   data: 'ASMD' }
    ];

    if (!$.fn.DataTable.isDataTable(tableSel)) {
      this.dt = $(tableSel).DataTable({
        data: rows,
        columns,
        deferRender: true,
        autoWidth: true,
        paging: false, 
        lengthChange: false,
        fixedHeader: true,
        scrollX: true,
        order: [[1, 'asc']],
        dom: '<"top"f<"char-actions d-inline-flex gap-2 ms-2">>t<"bottom"lip>',
        columnDefs: [
          { targets: '_all', className: 'dt-head-center dt-body-center align-middle' }
        ],
        initComplete: () => {
          const $act = $('.char-actions');
          if ($act.children().length === 0) {
            $act.append(`
              <button id="charTableApply" class="btn btn-primary btn-sm">Apply</button>
              <button id="charTableReset" class="btn btn-outline-secondary btn-sm">Reset</button>
            `);
          }
        }
      });

      // 事件：checkbox 勾選 → 更新 state（先不重畫圖）
      $(tableSel).on('change', '.char-var-check', (e) => {
        const varName = e.currentTarget.getAttribute('data-var');
        if (!varName) return;
        if (e.currentTarget.checked) this.state.selectedVars.add(varName);
        else this.state.selectedVars.delete(varName);
      });

      // 事件：Apply → 呼叫回調（通常重繪圖）
      $(document).on('click', '#charTableApply', () => {
        this.onApply();
        document.getElementById("charScatter")
          ?.scrollIntoView({ behavior: "smooth", block: "start" });
      });

      // 事件：Reset → 清空勾選並重繪圖（顯示全部）
      $(document).on('click', '#charTableReset', () => {
        this.state.selectedVars.clear();
        $(`${tableSel} input.char-var-check`).prop('checked', false);
        this.onApply();
      });

    } else {
      // 既有表格 → 重載資料
      this.dt.clear();
      this.dt.rows.add(rows);
      this.dt.draw(false);

      // 依 state 同步 checkbox
      $(`${tableSel} input.char-var-check`).each((_, el) => {
        const v = el.getAttribute('data-var');
        el.checked = this.state.selectedVars.has(v);
      });
    }

    $('#charTableWrapper').show();
    if (this.dt && this.dt.fixedHeader && typeof this.dt.fixedHeader.adjust === 'function') {
    setTimeout(() => {
      this.dt.fixedHeader.adjust();
      this.dt.columns.adjust();
    }, 100);

  }
  }
}