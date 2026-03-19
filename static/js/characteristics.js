async function fetchCodingTable() {
  const response = await fetch(`${BASE_URL}/codingtable/`);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

function buildCharSubgroupConfig(codingTable = {}) {
  const toOptions = (items = []) =>
    items.map(item => ({
      value: Number(item.value),
      label: item.label,
      default: String(item.value) === '0'
    }));

  return [
    {
      key: 'age',
      label: 'Age Groups',
      type: 'radio',
      options: toOptions(codingTable.age_group || [])
    },
    {
      key: 'sex',
      label: 'Sex',
      type: 'radio',
      options: toOptions(codingTable.Sex || [])
    },
    {
      key: 'ascvd',
      label: 'History of ASCVD',
      type: 'radio',
      options: toOptions(codingTable.hx_ASCVD || [])
    }
  ];
}

async function loadCharSubgroupConfig() {
  try {
    const data = await fetchCodingTable();
    return buildCharSubgroupConfig(data.coding_table || {});
  } catch (error) {
    console.error('Failed to load coding table:', error);
    return [];
  }
}

// ===== 全域狀態 =====
const charState = {
  filters: null,
  points: [],
  rows: [],
  meanBox: { mean_points: [], box_points: [] },
  selectedVars: new Set(),
  table: null
};

let charScatter = null;
let charBox = null;
let charTable = null;
let charFilter = null;

$(document).ready(async function () {
  $("#charSubgroupFilter").hide();

  const subgroupConfig = await loadCharSubgroupConfig();

  initCharComponents(subgroupConfig);
  bindCharEvents();
});

function initCharComponents(subgroupConfig) {
  charScatter = new CharScatter('charScatter');
  charBox = new CharBox('charMeanBox');
  charTable = new CharTable('charTable', charState, () => {
    charScatter.buildFromSelection(charState);
    charBox.buildFromSelection(charState);
  });

  charFilter = new SubgroupFilter({
    container: '#charSubgroupFilter',
    config: subgroupConfig,
    tabSelector: '#char',
    applyBtnId: 'charApplyBtn',
    onApply: () => {
      const qp = charFilter.toQueryParams();
      const study_period = $('input[name="study_period"]:checked').val() ?? '0';

      fetchAndDrawChart({
        study_period,
        age: qp.age,
        sex: qp.sex,
        ascvd: qp.ascvd
      });
    }
  });

  charFilter.attachToTabOnce();
}

function bindCharEvents() {
  $("#search").on("click", function () {
    $("#charSubgroupFilter").show();
    charFilter.render();
  });
}

// 拉資料 + 繪圖
async function fetchAndDrawChart({ study_period, age, sex, ascvd }) {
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

  updateCharState({
    study_period,
    age,
    sex,
    ascvd,
    scatterData,
    boxData,
    tableData
  });

  renderCharViews();
}

function updateCharState({ study_period, age, sex, ascvd, scatterData, boxData, tableData }) {
  charState.filters = { study_period, age, sex, ascvd };
  charState.points = Array.isArray(scatterData.points) ? scatterData.points : [];
  charState.meanBox = {
    mean_points: Array.isArray(boxData?.mean_points) ? boxData.mean_points : [],
    box_points: Array.isArray(boxData?.box_points) ? boxData.box_points : []
  };
  charState.rows = Array.isArray(tableData.rows) ? tableData.rows : [];
  charState.selectedVars.clear();
}

function renderCharViews() {
  charScatter.buildFromSelection(charState);
  charTable.buildOrReload(charState.rows);
  charBox.setData(charState.meanBox);
  charBox.render();

  $('#charCharts').show();
  document.getElementById('charCharts')?.scrollIntoView({
    behavior: 'smooth',
    block: 'start'
  });
}

// === 子篩選框 ===
class SubgroupFilter {
  constructor({
    container,
    config,
    title = 'Subgroup analysis',
    applyBtnId = 'charApplyBtn',
    onApply,
    tabSelector = '#char'
  }) {
    this.containerSel = container;
    this.$root = $(container);
    this.config = Array.isArray(config) ? config : [];
    this.title = title;
    this.applyBtnId = applyBtnId;
    this.onApply = typeof onApply === 'function' ? onApply : null;
    this.tabSelector = tabSelector;
    this._ns = `.sgf_${Math.random().toString(36).slice(2)}`;
  }

  _ensureContainer() {
    if ($(this.containerSel).length === 0) {
      const $tab = $(this.tabSelector);
      if ($tab.length === 0) {
        throw new Error(`Tab container "${this.tabSelector}" not found`);
      }

      const id = this.containerSel.startsWith('#')
        ? this.containerSel.slice(1)
        : 'charSubgroupFilter';

      $tab.append(`<div id="${id}" class="mt-3"></div>`);
      this.$root = $(this.containerSel);
    } else {
      this.$root = $(this.containerSel);
    }
  }

  render() {
    this._ensureContainer();
    this.$root.empty();

    if (!this.config.length) {
      this.$root.append('<div class="text-muted">No subgroup options available.</div>');
      return this;
    }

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
            <input class="form-check-input"
                   type="${group.type || 'radio'}"
                   name="${group.key}"
                   id="${id}"
                   value="${opt.value}"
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

  _bindApply() {
    this.$root.off(`click${this._ns}`, `#${this.applyBtnId}`);
    this.$root.on(`click${this._ns}`, `#${this.applyBtnId}`, () => {
      if (this.onApply) this.onApply(this.getValues());
    });
  }

  getValues() {
    const result = {};

    this.config.forEach(group => {
      const vStr = this.$root.find(`input[name="${group.key}"]:checked`).val();
      result[group.key] = [vStr === undefined ? 0 : Number(vStr)];
    });

    return result;
  }

  setValues(values = {}) {
    Object.entries(values).forEach(([key, val]) => {
      const v = Array.isArray(val) ? val[0] : val;
      this.$root.find(`input[name="${key}"][value="${v}"]`).prop('checked', true);
    });
    return this;
  }

  toQueryParams() {
    const vals = this.getValues();
    const flat = {};
    Object.keys(vals).forEach(k => {
      flat[k] = vals[k][0];
    });
    return flat;
  }

  updateConfig(newConfig = []) {
    this.config = Array.isArray(newConfig) ? newConfig : [];
    return this.render();
  }

  attachToTabOnce() {
    document.removeEventListener('shown.bs.tab', this._tabHandler, false);

    this._tabHandler = (e) => {
      const target = e.target.getAttribute('data-bs-target') || e.target.getAttribute('href');
      if (target === this.tabSelector) this.render();
    };

    document.addEventListener('shown.bs.tab', this._tabHandler, false);

    const $tab = $(this.tabSelector);
    if ($tab.hasClass('active') || $tab.hasClass('show')) {
      this.render();
    }

    return this;
  }

  destroy() {
    if (this._tabHandler) {
      document.removeEventListener('shown.bs.tab', this._tabHandler, false);
    }
    this.$root.off(this._ns).empty();
  }
}

// === 散點圖 ===
class CharScatter {
  constructor(canvasId) {
    this.canvasId = canvasId;
    this.chart = null;
  }

  static colorByASMD(asmd) {
    const v = Math.abs(Number(asmd ?? 0));
    if (v < 0.1) return '#82d6ab';
    if (v <= 0.3) return '#7ac7f4';
    return '#f8a8b9';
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
    if (!points.length) return;

    const xs = points.map(p => p.none_exposure_pct);
    const ys = points.map(p => p.exposure_pct);

    const xMin = Math.min(...xs);
    const xMax = Math.max(...xs);
    const yMin = Math.min(...ys);
    const yMax = Math.max(...ys);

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
                const a = d._asmd == null ? 'NA' : Math.abs(d._asmd).toFixed(3);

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
            beginAtZero: false,
            grace: '10%',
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
            beginAtZero: false,
            grace: '10%',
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

class CharBox {
  constructor(canvasId) {
    this.canvasId = canvasId;
    this.chart = null;
    this.mode = 'mean';
    this.data = { mean_points: [], box_points: [] };
    this.activeSubset = null;
    this._bindUI();
  }

  static COLORS = {
    exposure: '#7ac7f4',
    none: '#f8a8b9',
    exposureFill: 'rgba(34,81,179,0.18)',
    noneFill: 'rgba(224,122,31,0.18)'
  };

  static HorizontalErrorBars = {
    id: 'horizontalErrorBars',
    afterDatasetsDraw(chart) {
      const { ctx, chartArea } = chart;

      chart.config.data.datasets.forEach((ds, di) => {
        if (!ds._withErrorBar) return;
        const meta = chart.getDatasetMeta(di);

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

          const y = elem.y;
          const x1 = chart.scales.x.getPixelForValue(raw.xMin);
          const x2 = chart.scales.x.getPixelForValue(raw.xMax);
          const hat = 16;

          ctx.beginPath();
          ctx.moveTo(x1, y);
          ctx.lineTo(x2, y);
          ctx.stroke();

          ctx.beginPath();
          ctx.moveTo(x1, y - hat / 2);
          ctx.lineTo(x1, y + hat / 2);
          ctx.moveTo(x2, y - hat / 2);
          ctx.lineTo(x2, y + hat / 2);
          ctx.stroke();
        });

        ctx.restore();
      });
    }
  };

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
        ctx.fillStyle = ds.backgroundColor;
        ctx.strokeStyle = ds.borderColor;

        meta.data.forEach((elem, i) => {
          const raw = ds.data[i];
          if (!raw || raw.q1 == null || raw.q3 == null) return;

          const y = elem.y;
          const yTop = y - half;
          const yBot = y + half;
          const x1 = chart.scales.x.getPixelForValue(raw.q1);
          const x2 = chart.scales.x.getPixelForValue(raw.q3);
          const xm = raw.median != null
            ? chart.scales.x.getPixelForValue(raw.median)
            : null;

          ctx.beginPath();
          ctx.rect(x1, yTop, x2 - x1, yBot - yTop);
          ctx.fill();
          ctx.stroke();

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
    $('#btnMean').off('click').on('click', () => this.setMode('mean'));
    $('#btnBox').off('click').on('click', () => this.setMode('box'));
  }

  setMode(mode) {
    this.mode = mode;

    const isMean = mode === 'mean';
    $('#btnMean')
      .toggleClass('btn-primary', isMean)
      .toggleClass('btn-outline-primary', !isMean);

    $('#btnBox')
      .toggleClass('btn-primary', !isMean)
      .toggleClass('btn-outline-primary', isMean);

    this.render();
  }

  setData(boxApiData = {}) {
    this.data = {
      mean_points: Array.isArray(boxApiData.mean_points) ? boxApiData.mean_points : [],
      box_points: Array.isArray(boxApiData.box_points) ? boxApiData.box_points : []
    };
    this.activeSubset = null;
  }

  destroy() {
    if (this.chart) {
      this.chart.destroy();
      this.chart = null;
    }
  }

  buildFromSelection(state) {
    const useAll = !state || state.selectedVars.size === 0;
    const normalize = (v) =>
      typeof v === 'string' ? v.replace(/_(mean|median)$/, '') : v;

    const selectedBases = new Set(
      Array.from(state?.selectedVars ?? []).map(normalize)
    );

    const filterPoints = (arr = []) => {
      if (useAll) return arr;
      return arr.filter(p => selectedBases.has(normalize(p.var)));
    };

    this.activeSubset = {
      mean_points: filterPoints(this.data.mean_points),
      box_points: filterPoints(this.data.box_points)
    };

    this.render();
  }

  render() {
    const canvas = document.getElementById(this.canvasId);
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    this.destroy();

    const src = this.activeSubset ?? this.data;

    if (this.mode === 'mean') {
      this._renderMean(ctx, src.mean_points);
    } else {
      this._renderBox(ctx, src.box_points);
    }
  }

  _getXScaleConfig(datasets, step = 20) {
    const vals = [];

    datasets.flat().forEach(d => {
      if (!d) return;

      if ('x' in d) {
        [d.x, d.xMin, d.xMax].forEach(v => {
          if (v != null && isFinite(v)) vals.push(v);
        });
      }

      if ('q1' in d || 'q3' in d || 'median' in d) {
        [d.q1, d.q3, d.median].forEach(v => {
          if (v != null && isFinite(v)) vals.push(v);
        });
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

    const floorToStep = (x, s) => Math.floor(x / s) * s;
    const ceilToStep = (x, s) => Math.ceil(x / s) * s;

    lo = floorToStep(lo, step);
    hi = ceilToStep(hi, step);

    return {
      type: 'linear',
      min: lo,
      max: hi,
      ticks: { stepSize: step, callback: (v) => v }
    };
  }

  _getCategoryLabels(list, accessor) {
    const set = new Set();
    list.forEach(item => set.add(accessor ? accessor(item) : (item.label || item.var)));
    return Array.from(set);
  }

  _buildMeanDatasets(points, cats) {
    const yIndex = (label) => cats.indexOf(label);
    const shift = 0.18;

    const exposure = [];
    const none = [];

    points.forEach(p => {
      const label = p.label || p.var;
      const e = p.exposure || {};
      const n = p.none_exposure || {};

      if (e.mean != null) {
        exposure.push({
          y: yIndex(label) - shift,
          x: e.mean,
          xMin: e.ci_low,
          xMax: e.ci_high,
          _lab: label
        });
      }

      if (n.mean != null) {
        none.push({
          y: yIndex(label) + shift,
          x: n.mean,
          xMin: n.ci_low,
          xMax: n.ci_high,
          _lab: label
        });
      }
    });

    return { exposure, none };
  }

  _buildBoxDatasets(points, cats) {
    const yIndex = (label) => cats.indexOf(label);
    const shift = 0.18;

    const centerX = (q1, q3, median) =>
      q1 != null && q3 != null ? (q1 + q3) / 2 : (median ?? null);

    const exposure = [];
    const none = [];

    points.forEach(p => {
      const label = p.label || p.var;
      const e = p.exposure || {};
      const n = p.none_exposure || {};

      if (e.q1 != null && e.q3 != null) {
        exposure.push({
          y: yIndex(label) - shift,
          x: centerX(e.q1, e.q3, e.median),
          q1: e.q1,
          q3: e.q3,
          median: e.median,
          _lab: label
        });
      }

      if (n.q1 != null && n.q3 != null) {
        none.push({
          y: yIndex(label) + shift,
          x: centerX(n.q1, n.q3, n.median),
          q1: n.q1,
          q3: n.q3,
          median: n.median,
          _lab: label
        });
      }
    });

    return { exposure, none };
  }

  _buildYScale(cats) {
    return {
      type: 'linear',
      min: -0.5,
      max: cats.length - 0.5,
      reverse: true,
      bounds: 'ticks',
      afterBuildTicks: (axis) => {
        axis.ticks = Array.from({ length: cats.length }, (_, i) => ({ value: i }));
      },
      ticks: {
        autoSkip: false,
        stepSize: 1,
        padding: 6,
        callback: (v) => cats[Math.round(v)] ?? ''
      },
      title: { display: true, text: 'Variable' }
    };
  }

  _renderMean(ctx, points = []) {
    if (!points.length) return;

    const cats = this._getCategoryLabels(points, p => p.label || p.var);
    const { exposure, none } = this._buildMeanDatasets(points, cats);

    this.chart = new Chart(ctx, {
      type: 'scatter',
      data: {
        datasets: [
          {
            label: 'Very high-risk group',
            data: exposure,
            _withErrorBar: true,
            pointStyle: 'rectRot',
            pointRadius: 8,
            pointBackgroundColor: CharBox.COLORS.exposure,
            pointBorderColor: CharBox.COLORS.exposure,
            borderColor: CharBox.COLORS.exposure
          },
          {
            label: 'High-risk group',
            data: none,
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
            ...this._getXScaleConfig([exposure, none], 20),
            title: { display: true, text: 'Value' }
          },
          y: this._buildYScale(cats)
        },
        plugins: {
          legend: { position: 'top' },
          tooltip: {
            callbacks: {
              title: () => '',
              label: (ctx) => {
                const raw = ctx.raw || {};
                const label = raw._lab ?? cats[Math.round(ctx.parsed.y)] ?? '';
                return [
                  label,
                  `${ctx.dataset.label}: mean ${raw.x}`,
                  `95% CI [${raw.xMin}, ${raw.xMax}]`
                ];
              }
            }
          },
          title: {
            display: true,
            text: 'Mean ± 95% CI (Very high-risk group vs High-risk group)'
          }
        }
      },
      plugins: [CharBox.HorizontalErrorBars]
    });
  }

  _renderBox(ctx, points = []) {
    if (!points.length) return;

    const cats = this._getCategoryLabels(points, p => p.label || p.var);
    const { exposure, none } = this._buildBoxDatasets(points, cats);

    this.chart = new Chart(ctx, {
      type: 'scatter',
      data: {
        datasets: [
          {
            label: 'Very high-risk group',
            data: exposure,
            _boxlike: true,
            backgroundColor: CharBox.COLORS.exposureFill,
            borderColor: CharBox.COLORS.exposure,
            pointRadius: 0,
            pointHoverRadius: 0,
            pointHitRadius: 20
          },
          {
            label: 'High-risk group',
            data: none,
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
            ...this._getXScaleConfig([exposure, none], 20),
            title: { display: true, text: 'Value' }
          },
          y: this._buildYScale(cats)
        },
        plugins: {
          legend: { position: 'top' },
          tooltip: {
            callbacks: {
              title: () => '',
              label: (ctx) => {
                const raw = ctx.raw || {};
                const label = raw._lab ?? cats[Math.round(ctx.parsed.y)] ?? '';

                if (raw.q1 != null && raw.q3 != null) {
                  return [
                    label,
                    `${ctx.dataset.label}: median ${raw.median ?? 'NA'} (Q1 ${raw.q1 ?? 'NA'}, Q3 ${raw.q3 ?? 'NA'})`
                  ];
                }

                return [label, `${ctx.dataset.label}`];
              }
            }
          },
          title: {
            display: true,
            text: 'Horizontal Boxplot (Very high-risk group vs High-risk group)'
          }
        }
      },
      plugins: [CharBox.HorizontalBoxes]
    });
  }
}

class CharTable {
  constructor(tableId, state, onApply) {
    this.tableId = tableId;
    this.state = state;
    this.onApply = typeof onApply === 'function' ? onApply : () => {};
    this.dt = null;
  }

  get tableSelector() {
    return `#${this.tableId}`;
  }

  get columns() {
    return [
      {
        title: '',
        data: null,
        orderable: false,
        className: 'select-checkbox',
        width: '36px',
        render: (data, type, row) => this.renderCheckbox(row)
      },
      { title: 'No', data: 'no' },
      { title: 'VarLabel', data: 'label' },
      { title: 'ALL', data: 'ALL' },
      { title: 'ALL (%)', data: 'ALL_bracket' },
      { title: 'Very high-risk group', data: 'Exposure' },
      { title: 'Very high-risk group (%)', data: 'Exposure_bracket' },
      { title: 'High-risk group', data: 'None_exposure' },
      { title: 'High-risk group (%)', data: 'None_exposure_bracket' },
      { title: 'ASMD', data: 'ASMD' }
    ];
  }

  renderCheckbox(row) {
    const checked = this.state.selectedVars.has(row.var) ? 'checked' : '';
    return `<input type="checkbox" class="char-var-check" data-var="${row.var}" ${checked}>`;
  }

  buildOrReload(rows = []) {
    if (!$.fn.DataTable.isDataTable(this.tableSelector)) {
      this.initTable(rows);
      this.bindEvents();
    } else {
      this.reloadTable(rows);
    }

    this.showWrapper();
    this.adjustLayout();
  }

  initTable(rows = []) {
    this.dt = $(this.tableSelector).DataTable({
      data: rows,
      columns: this.columns,
      deferRender: true,
      autoWidth: false,
      paging: false,
      lengthChange: false,
      fixedHeader: true,
      scrollX: false,
      order: [[1, 'asc']],
      dom: '<"top"f<"char-actions d-inline-flex gap-2 ms-2">>t<"bottom"lip>',
      columnDefs: [
        { targets: '_all', className: 'dt-head-center dt-body-center align-middle' }
      ],
      initComplete: () => this.renderActionButtons()
    });
  }

  reloadTable(rows = []) {
    this.dt.clear();
    this.dt.rows.add(rows);
    this.dt.draw(false);
    this.syncCheckboxState();
  }

  renderActionButtons() {
    const $actions = $('.char-actions');
    if ($actions.children().length) return;

    $actions.append(`
      <button id="charTableApply" class="btn btn-primary btn-sm">Apply</button>
      <button id="charTableReset" class="btn btn-outline-secondary btn-sm">Reset</button>
    `);
  }

  bindEvents() {
    $(this.tableSelector).on('change', '.char-var-check', (e) => {
      const varName = e.currentTarget.getAttribute('data-var');
      if (!varName) return;

      if (e.currentTarget.checked) {
        this.state.selectedVars.add(varName);
      } else {
        this.state.selectedVars.delete(varName);
      }
    });

    $(document).on('click', '#charTableApply', () => {
      this.onApply();
      document.getElementById('charScatter')?.scrollIntoView({
        behavior: 'smooth',
        block: 'start'
      });
    });

    $(document).on('click', '#charTableReset', () => {
      this.state.selectedVars.clear();
      $(`${this.tableSelector} input.char-var-check`).prop('checked', false);
      this.onApply();
    });
  }

  syncCheckboxState() {
    $(`${this.tableSelector} input.char-var-check`).each((_, el) => {
      const varName = el.getAttribute('data-var');
      el.checked = this.state.selectedVars.has(varName);
    });
  }

  showWrapper() {
    $('#charTableWrapper').show();
  }

  adjustLayout() {
    if (!this.dt || !this.dt.fixedHeader || typeof this.dt.fixedHeader.adjust !== 'function') {
      return;
    }

    setTimeout(() => {
      this.dt.fixedHeader.adjust();
      this.dt.columns.adjust();
    }, 100);
  }
}