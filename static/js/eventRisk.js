async function fetchCodingTable() {
  const response = await fetch(`${BASE_URL}/codingtable/`);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return response.json();
}

document.addEventListener('DOMContentLoaded', async () => {
  let codingTable = {};

  try {
    const data = await fetchCodingTable();
    codingTable = data.coding_table || {};
  } catch (error) {
    console.error('coding table load failed:', error);
  }

  const eventRatesManager = new EventRates({
    outcomeSelector: '#outcome-select',
    apiUrl: `${BASE_URL}/eventrates/`,
    tableBodySelector: '#eventRatesTableBody',
    analysisListSelector: '#analysis-list',
    addSubgroupBtnSelector: '#add-subgroup-btn',
    codingTable
  });

  eventRatesManager.init();
  window.eventRatesManager = eventRatesManager;

  const riskEstimateManager = new RiskEstimate({
    outcomeSelector: '#risk-outcome-select',
    estimatorSelector: '#risk-estimator-select',
    apiUrl: `${BASE_URL}/riskestimate/`,
    chartSelector: '#riskEstimateChart',
    analysisListSelector: '#risk-analysis-list',
    addSubgroupBtnSelector: '#risk-add-subgroup-btn',
    codingTable
  });

  riskEstimateManager.init();
  window.riskEstimateManager = riskEstimateManager;

  const mainSearchBtn = document.getElementById('search');
  if (mainSearchBtn) {
    mainSearchBtn.addEventListener('click', () => {
      const studyPeriod = document.querySelector('input[name="study_period"]:checked')?.value;

      if (!studyPeriod) {
        alert('Please select study period first');
        return;
      }

      const eventFilterSection = document.getElementById('event-filter-section');
      if (eventFilterSection) {
        eventFilterSection.style.display = 'block';
      }

      const riskFilterSection = document.getElementById('risk-filter-section');
      if (riskFilterSection) {
        riskFilterSection.style.display = 'block';
      }

      eventRatesManager.reset();
      eventRatesManager.loadOutcomes();

      riskEstimateManager.reset();
      riskEstimateManager.loadOutcomes();
      riskEstimateManager.loadEstimators();
    });
  }
});


class OutcomeManager {
  constructor(selector) {
    this.selector = selector;
    this.el = document.querySelector(selector);
    this.choices = null;
  }

  init(onChange) {
    if (!this.el) {
      console.error('OutcomeManager init failed: missing outcome element');
      return;
    }

    this.choices = new Choices(this.el, {
      removeItemButton: true,
      searchEnabled: true,
      searchPlaceholderValue: 'Search outcome',
      placeholder: true,
      placeholderValue: 'Select outcome(s)',
      itemSelectText: '',
      shouldSort: false
    });

    if (onChange) {
      this.el.addEventListener('addItem', onChange);
      this.el.addEventListener('removeItem', onChange);
    }
  }

  getSelectedValues() {
    if (!this.choices) return [];
    const values = this.choices.getValue(true);
    return Array.isArray(values) ? values : values ? [values] : [];
  }

  renderOptions(outcomes = []) {
    if (!this.choices) return;

    const choicesData = outcomes.map(item => ({
      value: item.value,
      label: item.label,
      selected: false
    }));

    this.choices.clearStore();
    this.choices.setChoices(choicesData, 'value', 'label', true);
  }

  clear() {
    if (!this.choices) return;
    this.choices.clearStore();
  }
}

class AnalysisManager {
  constructor(options = {}) {
    this.listEl = document.querySelector(options.analysisListSelector);
    this.addBtn = document.querySelector(options.addSubgroupBtnSelector);
    this.codingTable = options.codingTable || {};

    this.subgroupCount = 0;
    this.analysisConfigs = [];
    this.onChange = null;
  }

  init(onChange) {
    this.onChange = onChange || null;
    this.reset();

    if (this.addBtn) {
      this.addBtn.addEventListener('click', () => {
        this.addSubgroupRow();
      });
    }
  }

  reset() {
    this.analysisConfigs = [
      {
        id: 'main-analysis',
        label: 'Main analysis (default)',
        age_group: '0',
        Sex: '0',
        hx_ASCVD: '0',
        isDefault: true
      }
    ];
    this.subgroupCount = 0;
    this.render();
  }

  renderOptions(variable, selectedValue) {
    const items = this.codingTable[variable] || [];
    return items.map(item => `
      <option value="${item.value}" ${String(item.value) === String(selectedValue) ? 'selected' : ''}>
        ${item.label}
      </option>
    `).join('');
  }

  getParams() {
    return this.analysisConfigs.map(item => ({
      label: item.label,
      age_group: item.age_group,
      Sex: item.Sex,
      hx_ASCVD: item.hx_ASCVD
    }));
  }

  addSubgroupRow() {
    this.subgroupCount += 1;

    this.analysisConfigs.push({
      id: `subgroup-${this.subgroupCount}`,
      label: `Subgroup analysis ${this.subgroupCount}`,
      age_group: '0',
      Sex: '0',
      hx_ASCVD: '0',
      isDefault: false
    });

    this.render();
    this.triggerChange();
  }

  removeSubgroupRow(rowId) {
    this.analysisConfigs = this.analysisConfigs.filter(item => item.id !== rowId);
    this.render();
    this.triggerChange();
  }

  updateValue(rowId, field, value) {
    const row = this.analysisConfigs.find(item => item.id === rowId);
    if (!row) return;

    row[field] = value;
    this.triggerChange();
  }

  render() {
    if (!this.listEl) return;

    this.listEl.innerHTML = '';

    this.analysisConfigs.forEach(item => {
      const row = document.createElement('div');
      row.className = 'analysis-row';
      row.dataset.rowId = item.id;

      row.innerHTML = `
        <div class="analysis-left">
          <div>
            <div class="analysis-title">${item.label}</div>
            ${item.isDefault ? '<div class="analysis-subtitle text-muted"></div>' : ''}
          </div>
        </div>

        <div class="analysis-right analysis-controls">
          <div class="analysis-control-block">
            <label>Age</label>
            <select class="form-select subgroup-age" data-row-id="${item.id}">
              ${this.renderOptions('age_group', item.age_group)}
            </select>
          </div>

          <div class="analysis-control-block">
            <label>Sex</label>
            <select class="form-select subgroup-sex" data-row-id="${item.id}">
              ${this.renderOptions('Sex', item.Sex)}
            </select>
          </div>

          <div class="analysis-control-block">
            <label>History of ASCVD</label>
            <select class="form-select subgroup-ascvd" data-row-id="${item.id}">
              ${this.renderOptions('hx_ASCVD', item.hx_ASCVD)}
            </select>
          </div>

          ${
            item.isDefault
              ? ''
              : `<button type="button" class="analysis-remove-btn" data-row-id="${item.id}">×</button>`
          }
        </div>
      `;

      this.listEl.appendChild(row);
    });

    this.bindRowEvents();
  }

  bindRowEvents() {
    this.listEl.querySelectorAll('.subgroup-age').forEach(el => {
      el.addEventListener('change', e => {
        this.updateValue(e.target.dataset.rowId, 'age_group', e.target.value);
      });
    });

    this.listEl.querySelectorAll('.subgroup-sex').forEach(el => {
      el.addEventListener('change', e => {
        this.updateValue(e.target.dataset.rowId, 'Sex', e.target.value);
      });
    });

    this.listEl.querySelectorAll('.subgroup-ascvd').forEach(el => {
      el.addEventListener('change', e => {
        this.updateValue(e.target.dataset.rowId, 'hx_ASCVD', e.target.value);
      });
    });

    this.listEl.querySelectorAll('.analysis-remove-btn').forEach(btn => {
      btn.addEventListener('click', e => {
        this.removeSubgroupRow(e.target.dataset.rowId);
      });
    });
  }

  triggerChange() {
    if (typeof this.onChange === 'function') {
      this.onChange();
    }
  }
}

class EstimatorManager {
  constructor(selector) {
    this.selector = selector;
    this.el = document.querySelector(selector);
    this.choices = null;
  }

  init(onChange) {
    if (!this.el) {
      console.error('EstimatorManager init failed: missing estimator element');
      return;
    }

    this.choices = new Choices(this.el, {
      searchEnabled: false,
      shouldSort: false,
      itemSelectText: '',
      placeholder: true,
      placeholderValue: 'Select estimator'
    });

    if (onChange) {
      this.el.addEventListener('change', onChange);
    }
  }

  getValue() {
    if (!this.choices) return '';
    const value = this.choices.getValue(true);
    return Array.isArray(value) ? (value[0] || '') : (value || '');
  }

  renderOptions(estimators = []) {
    if (!this.choices) return;

    const choicesData = estimators.map((item, index) => ({
      value: item.value,
      label: this.formatEstimatorLabel(item.value),
      selected: index === 0
    }));

    this.choices.clearStore();
    this.choices.setChoices(choicesData, 'value', 'label', true);
  }

  clear() {
    if (!this.choices) return;
    this.choices.clearStore();
  }

  formatEstimatorLabel(estimator) {
    const estimatorMap = {
      HR: 'Hazard ratio (default)',
      HR_FG: 'Hazard ratio (Fine-Gray)',
      IRR: 'Incidence rate ratio'
    };
    return estimatorMap[estimator] || estimator;
  }
}

class EventRates {
  constructor(options = {}) {
    this.apiUrl = options.apiUrl;
    this.tableBodyEl = document.querySelector(options.tableBodySelector);
    this.tableSectionEl = document.querySelector('#event-table-section');
    this.codingTable = options.codingTable || {};

    this.outcomeManager = new OutcomeManager(options.outcomeSelector);
    this.analysisManager = new AnalysisManager({
      analysisListSelector: options.analysisListSelector,
      addSubgroupBtnSelector: options.addSubgroupBtnSelector,
      codingTable: this.codingTable
    });
  }

  init() {
    if (!this.tableBodyEl) {
      console.error('EventRates init failed: missing table body element');
      return;
    }

    this.outcomeManager.init(() => this.loadTable());
    this.analysisManager.init(() => this.loadTable());
    this.clearTable();
  }

  reset() {
    this.outcomeManager.clear();
    this.analysisManager.reset();
    this.clearTable();
  }

  getCodingLabel(variable, value, fallback = 'All') {
    const items = this.codingTable[variable] || [];
    const match = items.find(item => String(item.value) === String(value));
    return match ? match.label : fallback;
  }

  getStudyPeriod() {
    const checked = document.querySelector('input[name="study_period"]:checked');
    return checked ? checked.value : '';
  }

  async postJson(payload) {
    const response = await fetch(this.apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify(payload)
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    return response.json();
  }

  async loadOutcomes() {
    try {
      const studyPeriod = this.getStudyPeriod();

      if (!studyPeriod) {
        this.outcomeManager.renderOptions([]);
        return;
      }

      const data = await this.postJson({
        action: 'outcome_options',
        study_period: studyPeriod
      });

      const outcomes = Array.isArray(data.outcomes) ? data.outcomes : [];
      this.outcomeManager.renderOptions(outcomes);
    } catch (error) {
      console.error('loadOutcomes failed:', error);
      this.outcomeManager.renderOptions([]);
    }
  }

  async loadTable() {
    try {
      const studyPeriod = this.getStudyPeriod();
      const selectedOutcomes = this.outcomeManager.getSelectedValues();
      const analyses = this.analysisManager.getParams();

      if (!studyPeriod || !selectedOutcomes.length) {
        this.clearTable();
        return;
      }

      const requests = selectedOutcomes.map(outcome =>
        this.postJson({
          action: 'table',
          study_period: studyPeriod,
          outcome,
          analyses
        })
      );

      const results = await Promise.all(requests);
      const groups = results.filter(item => item && Array.isArray(item.sections));

      this.renderGroupedTable(groups);
    } catch (error) {
      console.error('loadTable failed:', error);
      this.clearTable();
    }
  }

  getSectionSummary(section) {
    const age = this.getCodingLabel('age_group', section.age_group, 'All');
    const sex = this.getCodingLabel('Sex', section.Sex, 'All');
    const history = this.getCodingLabel('hx_ASCVD', section.hx_ASCVD, 'All');

    return `Age: ${age} | Sex: ${sex} | History: ${history}`;
  }

  renderGroupedTable(groups) {
    if (!groups.length) {
      this.clearTable();
      return;
    }

    if (this.tableSectionEl) {
      this.tableSectionEl.style.display = 'block';
    }

    let html = '';

    groups.forEach((group, index) => {
      const groupClass = `event-group-${index}`;
      const outcomeTitle = group.outcome || group.outcome_value || '';

      html += `
        <tr class="event-outcome-header">
          <td colspan="5" class="text-start">
            <button type="button" class="event-toggle-btn" data-target="${groupClass}">▶</button>
            <span class="fw-bold ms-2">${outcomeTitle}</span>
          </td>
        </tr>
      `;

      (group.sections || []).forEach(section => {
        const sectionSummary = this.getSectionSummary(section);

        html += `
          <tr class="event-section-row ${groupClass}" style="display: none;">
            <td colspan="5" class="text-start">
              <span class="event-section-title">${section.section || ''}</span>
              <span class="event-section-meta">${sectionSummary}</span>
            </td>
          </tr>
        `;

        (section.rows || []).forEach(row => {
          html += `
            <tr class="event-detail-row ${groupClass}" style="display: none;">
              <td>${row.population || ''}</td>
              <td>${row.group || ''}</td>
              <td>${row.event || ''}</td>
              <td>${row.fu || ''}</td>
              <td>${row.ir || ''}</td>
            </tr>
          `;
        });
      });
    });

    this.tableBodyEl.innerHTML = html;
    this.bindToggleEvents();
  }

  bindToggleEvents() {
    this.tableBodyEl.querySelectorAll('.event-toggle-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.target;
        const rows = this.tableBodyEl.querySelectorAll(`.${target}`);
        const shouldOpen = Array.from(rows).every(row => row.style.display === 'none');

        rows.forEach(row => {
          row.style.display = shouldOpen ? '' : 'none';
        });

        btn.textContent = shouldOpen ? '▼' : '▶';
      });
    });
  }

  clearTable() {
    if (!this.tableBodyEl) return;

    if (this.tableSectionEl) {
      this.tableSectionEl.style.display = 'none';
    }

    this.tableBodyEl.innerHTML = `
      <tr>
        <td colspan="5" class="text-muted text-center">No data loaded.</td>
      </tr>
    `;
  }
}

class RiskEstimate {
  constructor(options = {}) {
    this.apiUrl = options.apiUrl;
    this.chartEl = document.querySelector(options.chartSelector);
    this.estimatorEl = document.querySelector(options.estimatorSelector);
    this.codingTable = options.codingTable || {};
    this.chartInstance = null;
    this.chartAreaEl = document.querySelector('#riskChartArea');
    this.chartSectionEl = document.querySelector('#risk-chart-section');

    this.outcomeManager = new OutcomeManager(options.outcomeSelector);
    this.estimatorManager = new EstimatorManager(options.estimatorSelector);
    this.analysisManager = new AnalysisManager({
      analysisListSelector: options.analysisListSelector,
      addSubgroupBtnSelector: options.addSubgroupBtnSelector,
      codingTable: this.codingTable
    });
  }

  init() {
    if (!this.chartEl) {
      console.error('RiskEstimate init failed: missing chart element');
      return;
    }

    this.outcomeManager.init(() => this.loadChart());
    this.analysisManager.init(() => this.loadChart());
    this.estimatorManager.init(() => this.loadChart());

    this.clearChart();
  }

  reset() {
    this.outcomeManager.clear();
    this.estimatorManager.clear();
    this.analysisManager.reset();
    this.clearChart();
  }

  getCodingLabel(variable, value, fallback = 'All') {
    const items = this.codingTable[variable] || [];
    const match = items.find(item => String(item.value) === String(value));
    return match ? match.label : fallback;
  }

  getStudyPeriod() {
    const checked = document.querySelector('input[name="study_period"]:checked');
    return checked ? checked.value : '';
  }

  getEstimator() {
    return this.estimatorManager.getValue();
  }

  async postJson(payload) {
    const response = await fetch(this.apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify(payload)
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    return response.json();
  }

  async loadOutcomes() {
    try {
      const studyPeriod = this.getStudyPeriod();

      if (!studyPeriod) {
        this.outcomeManager.renderOptions([]);
        return;
      }

      const data = await this.postJson({
        action: 'outcome_options',
        study_period: studyPeriod
      });

      const outcomes = Array.isArray(data.outcomes) ? data.outcomes : [];
      this.outcomeManager.renderOptions(outcomes);
    } catch (error) {
      console.error('risk loadOutcomes failed:', error);
      this.outcomeManager.renderOptions([]);
    }
  }

  async loadEstimators() {
    try {
      const studyPeriod = this.getStudyPeriod();

      if (!studyPeriod || !this.estimatorEl) {
        this.renderEstimators([]);
        return;
      }

      const data = await this.postJson({
        action: 'estimator_options',
        study_period: studyPeriod
      });

      const estimators = Array.isArray(data.estimators) ? data.estimators : [];
      this.renderEstimators(estimators);
    } catch (error) {
      console.error('loadEstimators failed:', error);
      this.renderEstimators([]);
    }
  }

  async loadChart() {
    try {
      const studyPeriod = this.getStudyPeriod();
      const selectedOutcomes = this.outcomeManager.getSelectedValues();
      const analyses = this.analysisManager.getParams();
      const estimator = this.getEstimator();

      if (!studyPeriod || !selectedOutcomes.length || !estimator) {
        this.clearChart();
        return;
      }

      const requests = selectedOutcomes.map(outcome =>
        this.postJson({
          action: 'chart',
          study_period: studyPeriod,
          outcome,
          estimator,
          analyses
        })
      );

      const results = await Promise.all(requests);
      const groups = results.filter(item => item && Array.isArray(item.points));

      this.renderChart(groups, estimator);
    } catch (error) {
      console.error('risk loadChart failed:', error);
      this.clearChart();
    }
  }

  setChartHeight(pointCount) {
    if (!this.chartAreaEl) return;

    const rowHeight = 78;   // 每列大約高度
    const baseHeight = 120; // 上下留白 + x軸空間
    const minHeight = 560;

    const height = Math.max(minHeight, baseHeight + pointCount * rowHeight);
    this.chartAreaEl.style.height = `${height}px`;
  }

  formatEstimatorLabel(estimator) {
    const estimatorMap = {
      HR: 'Hazard ratio (default)',
      HR_FG: 'Hazard ratio (Fine-Gray)',
      IRR: 'Incidence rate ratio'
    };
    return estimatorMap[estimator] || estimator;
  }

  renderEstimators(estimators = []) {
    this.estimatorManager.renderOptions(estimators);
  }

  buildPointLabel(point) {
    const age = this.getCodingLabel('age_group', point.age_group, 'All');
    const sex = this.getCodingLabel('Sex', point.Sex, 'All');
    const history = this.getCodingLabel('hx_ASCVD', point.hx_ASCVD, 'All');

    return `${point.analysis} | Age: ${age} | Sex: ${sex} | History: ${history}`;
  }

  renderChart(groups, estimator) {
    if (!this.chartEl) return;

    const allPoints = [];

    groups.forEach(group => {
      const outcomeTitle = group.outcome || group.outcome_value || '';

      (group.points || []).forEach(point => {
        allPoints.push({
          outcome: outcomeTitle,
          analysis: point.analysis || '',
          age_group: point.age_group,
          Sex: point.Sex,
          hx_ASCVD: point.hx_ASCVD,
          point: point.point,
          low: point.low,
          up: point.up,
          text: point.text || 'NA'
        });
      });
    });

    if (!allPoints.length) {
      this.clearChart();
      return;
    }

    if (this.chartSectionEl) {
      this.chartSectionEl.style.display = 'block';
    }

    this.setChartHeight(allPoints.length);

    const labels = allPoints.map(item => {
      const age = this.getCodingLabel('age_group', item.age_group, 'All');
      const sex = this.getCodingLabel('Sex', item.Sex, 'All');
      const history = this.getCodingLabel('hx_ASCVD', item.hx_ASCVD, 'All');

      return [
        `${item.outcome} | ${item.analysis}`,
        `Age: ${age} | Sex: ${sex} | History: ${history}`,
        `${this.formatEstimatorLabel(estimator)}: ${item.text}`
      ];
    });

    const values = allPoints.map((item, i) => ({ x: item.point, y: i }));

    const nums = allPoints
      .flatMap(item => [item.low, item.point, item.up])
      .filter(v => typeof v === 'number' && !Number.isNaN(v));

    nums.push(1);

    const minVal = Math.min(...nums);
    const maxVal = Math.max(...nums);
    const pad = Math.max((maxVal - minVal) * 0.1, 0.1);

    const xMin = Math.max(0, minVal - pad);
    const xMax = maxVal + pad;

    if (this.chartInstance) {
      this.chartInstance.destroy();
      this.chartInstance = null;
    }

    const ctx = this.chartEl.getContext('2d');

    this.chartInstance = new Chart(ctx, {
      type: 'scatter',
      data: {
        datasets: [
          {
            label: this.formatEstimatorLabel(estimator),
            data: values,
            pointRadius: 5,
            pointHoverRadius: 6
          },
          {
            type: 'line',
            data: [
              { x: 1, y: -1 },
              { x: 1, y: allPoints.length }
            ],
            borderDash: [6, 6],
            pointRadius: 0,
            borderWidth: 1
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        indexAxis: 'y',
        animation: false,
        layout: {
          padding: {
            left: 10,
            right: 20,
            top: 10,
            bottom: 10
          }
        },
        plugins: {
          legend: {
            display: false
          },
          tooltip: {
            callbacks: {
              title: items => {
                const idx = items[0]?.raw?.y;
                return Number.isInteger(idx) ? allPoints[idx].outcome : '';
              },
              label: context => {
                const idx = context.raw?.y;
                if (!Number.isInteger(idx)) return '';
                const item = allPoints[idx];

                const age = this.getCodingLabel('age_group', item.age_group, 'All');
                const sex = this.getCodingLabel('Sex', item.Sex, 'All');
                const history = this.getCodingLabel('hx_ASCVD', item.hx_ASCVD, 'All');

                return [
                  item.analysis,
                  `Age: ${age} | Sex: ${sex}`,
                  `History: ${history}`,
                  `${this.formatEstimatorLabel(estimator)}: ${item.text}`
                ];
              }
            }
          }
        },
        scales: {
          x: {
            min: xMin,
            max: xMax,
            title: {
              display: true,
              text: this.formatEstimatorLabel(estimator)
            }
          },
          y: {
            reverse: true,
            min: -0.5,
            max: allPoints.length - 0.5,
            ticks: {
              callback: value => labels[value] || '',
              font: {
                size: 12
              },
              padding: 12
            }
          }
        }
      },
      plugins: [
        {
          id: 'riskErrorBars',
          afterDatasetsDraw: chart => {
            const { ctx, scales: { x, y } } = chart;

            ctx.save();
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = '#4f82a8';

            allPoints.forEach((item, index) => {
              if (item.low == null || item.up == null) return;

              const py = y.getPixelForValue(index);
              const pxLow = x.getPixelForValue(item.low);
              const pxUp = x.getPixelForValue(item.up);

              ctx.beginPath();
              ctx.moveTo(pxLow, py);
              ctx.lineTo(pxUp, py);
              ctx.stroke();

              ctx.beginPath();
              ctx.moveTo(pxLow, py - 6);
              ctx.lineTo(pxLow, py + 6);
              ctx.moveTo(pxUp, py - 6);
              ctx.lineTo(pxUp, py + 6);
              ctx.stroke();
            });

            ctx.restore();
          }
        }
      ]
    });
  }

  clearChart() {
    if (this.chartInstance) {
      this.chartInstance.destroy();
      this.chartInstance = null;
    }

    if (this.chartSectionEl) {
      this.chartSectionEl.style.display = 'none';
    }

    if (!this.chartEl) return;

    const ctx = this.chartEl.getContext('2d');
    ctx.clearRect(0, 0, this.chartEl.width, this.chartEl.height);
  }
}
