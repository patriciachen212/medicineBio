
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
  charTable   = new CharTable('charTable', charState, () => {
    charScatter.buildFromSelection(charState); // 依照表格勾選重繪散點圖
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

// 子篩選框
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
              
// 散點圖
let charScatter = null;
class CharScatter {
  constructor(canvasId) {
    this.canvasId = canvasId;
    this.chart = null;
  }
  
  static colorByASMD(asmd) {
    const v = Math.abs(Number(asmd ?? 0));
    if (v < 0.1) return '#82d6ab';   // 綠
    if (v <= 0.3) return '#7ac7f4';  // 黃
    return '#f8a8b9';                // 紅
  }
  
  static diagonalLine(step = 10) {
    return Array.from({ length: 101 / step + 1 }, (_, i) => {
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
    
    const data = points.map(p => ({
      x: p.none_exposure_pct,
      y: p.exposure_pct,
      _label: p.label || p.var,
      _asmd: p.asmd
    }));
    
    const line = CharScatter.diagonalLine(10);
    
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
                  `None-exposure: ${x}%`,
                  `Exposure: ${y}%`,
                  `ASMD: ${a}`
                ];
              }
            }
          }
        },
        scales: {
          x: {
          title: { display: true, text: 'Proportions of Characteristics in High Risk Patients (%)', font: { size: 14 } },
          min: 0, max: 100, ticks: { stepSize: 10, font: { size: 12 } }
          },
          y: {
          title: { display: true, text: 'Proportions of Characteristics in Very High Risk Patients (%)', font: { size: 14 } },
          min: 0, max: 100, ticks: { stepSize: 10, font: { size: 12 } }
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

// 總表格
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
      { title: 'VarLabel',               data: 'label' },
      { title: 'ALL',                    data: 'ALL' },
      { title: 'ALL (%)',                data: 'ALL_bracket' },
      { title: 'Exposure (Very high)',   data: 'Exposure' },
      { title: 'Exposure (%)',           data: 'Exposure_bracket' },
      { title: 'None-exposure (High)',   data: 'None_exposure' },
      { title: 'None-exposure (%)',      data: 'None_exposure_bracket' },
      { title: 'ASMD',                   data: 'ASMD' }
    ];

    if (!$.fn.DataTable.isDataTable(tableSel)) {
      this.dt = $(tableSel).DataTable({
        data: rows,
        columns,
        deferRender: true,
        autoWidth: false,
        pageLength: 10,
        lengthMenu: [10, 25, 50, 100],
        order: [[1, 'asc']],
        dom: '<"top"f<"char-actions d-inline-flex gap-2 ms-2">>t<"bottom"lip>',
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

    // 顯示表格 wrapper（若你頁面有包一層）
    $('#charTableWrapper').show();
  }
}

// 拉資料 + 繪圖
async function fetchAndDrawChart({ study_period, age, sex, ascvd }) {
  // 1) 並行抓 scatter + table（後端兩個 action）
  const qs = new URLSearchParams({ study_period, age, sex, ascvd });
  const [scatterResp, tableResp] = await Promise.all([
    fetch(`${BASE_URL}/characteristics/?${qs.toString()}&action=scatter`),
    fetch(`${BASE_URL}/characteristics/?${qs.toString()}&action=table`)
  ]);
  if (!scatterResp.ok || !tableResp.ok) {
    console.error('char api error', scatterResp.status, tableResp.status);
    return;
  }

  const [scatterData, tableData] = await Promise.all([
    scatterResp.json(),
    tableResp.json()
  ]);

  // 2) 更新全域 state
  charState.filters = { study_period, age, sex, ascvd };
  charState.points  = Array.isArray(scatterData.points) ? scatterData.points : [];
  charState.rows    = Array.isArray(tableData.rows)     ? tableData.rows     : [];

  // 3) 預設不預選任何變項 → 圖顯示全部
  charState.selectedVars.clear();

  // 4) 依目前 selection（空 = 全部）重繪圖；重建/重載表格
  charScatter.buildFromSelection(charState);
  charTable.buildOrReload(charState.rows);

  // 5) 顯示區塊並捲到圖
  $('#charCharts').show();
  document.getElementById('charCharts')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
