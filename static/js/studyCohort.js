// ============================
// Utilities (colors, text, etc.)
// ============================
const Utils = (() => {
  const baseColors = ['#ff6384', '#36a2eb', '#4bc0c0', '#ff9f40', '#9966ff', '#ffce56'];
  const assignedColorMap = {}; // shared legendColor + groupColor

  function hexToRgba(hex, alpha = 1.0) {
    const bigint = parseInt(hex.replace('#', ''), 16);
    const r = (bigint >> 16) & 255;
    const g = (bigint >> 8) & 255;
    const b = bigint & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function assignColor(key, opts = {}) {
    const { index = null, alpha = 1.0, baseHex = null } = opts;
    if (!assignedColorMap[key]) {
      let colorHex;
      if (baseHex) {
        colorHex = hexToRgba(baseHex, alpha);
      } else {
        const colorIdx = index ?? Object.keys(assignedColorMap).length;
        colorHex = baseColors[colorIdx % baseColors.length];
      }
      assignedColorMap[key] = colorHex;
    }
    return assignedColorMap[key];
  }

  function resetAssignedColors() {
    Object.keys(assignedColorMap).forEach(k => delete assignedColorMap[k]);
  }

  const capitalize = (s) => s ? s.charAt(0).toUpperCase() + s.slice(1) : s;

  function formatNumbers(text) {
    return text.replace(/(n=)(\d{1,})(?!\d)/g, (match, prefix, number) => prefix + Number(number).toLocaleString());
  }

  return { baseColors, assignColor, hexToRgba, resetAssignedColors, capitalize, formatNumbers };
})();

// ============================
// Title & Subgroup buttons
// ============================
class TitleManager {
  constructor({ titleSel, authorsSel, updateSel, descSel, primaryContainer, secondaryContainer }) {
    this.$title = $(titleSel);
    this.$authors = $(authorsSel);
    this.$update = $(updateSel);
    this.$desc = $(descSel);
    this.$primary = $(primaryContainer);
    this.$secondary = $(secondaryContainer);
    this.primaryItems = [];
  }

  async init() {
    const res = await fetch(`${BASE_URL}/api/get_title/`);
    const data = await res.json();

    // Fill title info
    this.$title.text(data.study_full_name || 'No Title');
    this.$authors.text(data.aurthorship || 'No Authors');
    this.$update.text(`Update date: ${data.update_date || 'N/A'}`);
    this.$desc.html(`<span style="font-weight:700;font-size:1.0rem;">Study Description:</span><br>
      <span style="display:inline-block;text-align:justify;">${data.Study_description || 'N/A'}</span>`);

    // Buttons
    const varMap = {
      'Very high-risk or high risk group': 'exposure',
      'Sex': 'Sex',
      'Age Groups': 'age_group',
      'History of ASCVD': 'hx_ASCVD'
    };

    this.primaryItems = Object.keys(data)
      .filter(k => k.startsWith('subgroup'))
      .map(k => ({ value: varMap[data[k]], label: data[k] }));

    this.renderRadioGroup(this.$primary, 'main', this.primaryItems, true);
    this.renderRadioGroup(this.$secondary, 'secondary', this.primaryItems, false);

    // keep secondary in sync
    this.$primary.on('change', "input[name='main']", () => {
      const selectedMain = $("input[name='main']:checked").val();
      const filtered = this.primaryItems.filter(item => item.value !== selectedMain);
      this.renderRadioGroup(this.$secondary, 'secondary', filtered, false);
    });
  }

  renderRadioGroup($container, name, items, isPrimary) {
    $container.empty();
    items.forEach(({ value, label }) => {
      const id = `${name}_${value}`;
      const btnColor = isPrimary ? 'btn-blue' : 'btn-pink';
      const group = $(`
        <div class="radio-wrapper d-inline-block m-1">
          <input type="radio" class="custom-radio" name="${name}" id="${id}" value="${value}" autocomplete="off">
          <label class="${btnColor} font-body-bold" for="${id}">${label}</label>
        </div>
      `);
      $container.append(group);
    });
  }
}

// ============================
// Pie Chart
// ============================
class PieChart {
  constructor({ canvasId }) {
    this.canvasId = canvasId;
    this.chart = null;
  }

  reset() {
    if (this.chart) {
      this.chart.destroy();
      this.chart = null;
    }
  }

  draw(pieData, chartTitle) {
    const canvas = document.getElementById(this.canvasId);
    const ctx = canvas.getContext('2d');
    this.reset();

    if (!pieData || pieData.length === 0) return;

    // 1. 基礎資料判斷
    const isGrouped = pieData.length > 0 && pieData[0].main_group && pieData[0].subgroup;
    const totalCount = pieData.reduce((a, b) => a + (b.count || b.value || 0), 0);

    // 2. 計算動態邊距 (不論單雙層，只要標籤在外，就必須預留空間避免被切掉)
    const maxLabelLength = pieData.reduce((max, d) => {
      const val = d.count || d.value || 0;
      const pct = ((val / totalCount) * 100).toFixed(1);
      const text = `${val.toLocaleString()} (${pct}%)`;
      return Math.max(max, text.length);
    }, 0);
    const autoPadding = maxLabelLength * 5; // 稍微增加係數，確保空間充足

    // 3. 準備 Labels, Data, Colors
    let labels, data, backgroundColors;

    if (isGrouped) {
      const mainGroups = [...new Set(pieData.map(d => d.main_group))];
      const groupOrderMap = Object.fromEntries(mainGroups.map((g, i) => [g, i]));
      
      pieData.sort((a, b) => groupOrderMap[a.main_group] - groupOrderMap[b.main_group] || a.subgroup.localeCompare(b.subgroup));
      
      const subgroupCountMap = {};
      pieData.forEach(d => subgroupCountMap[d.main_group] = (subgroupCountMap[d.main_group] || 0) + 1);

      labels = pieData.map(d => `${d.main_group} - ${d.subgroup}`);
      data = pieData.map(d => d.count);
      backgroundColors = pieData.map(d => {
        const index = pieData.filter(x => x.main_group === d.main_group).findIndex(x => x.subgroup === d.subgroup);
        const step = 0.6 / Math.max(subgroupCountMap[d.main_group] - 1, 1);
        const baseColor = Utils.assignColor(d.main_group, { index: groupOrderMap[d.main_group] });
        return Utils.assignColor(`${d.main_group}-${d.subgroup}`, { baseHex: baseColor, alpha: 1 - index * step });
      });
    } else {
      labels = pieData.map(d => d.label);
      data = pieData.map(d => d.count || d.value);
      backgroundColors = labels.map((l, i) => Utils.assignColor(l, { index: i }));
    }

    // 4. 統一圖表配置 (標籤全部在外面)
    this.chart = new Chart(ctx, {
      type: 'pie',
      data: { labels, datasets: [{ data, backgroundColor: backgroundColors, radius: '60%' }] },
      options: {
        responsive: true,
        plugins: {
          title: {
            display: true,
            text: chartTitle,
            font: { size: 18 },
            padding: { bottom: 10 }
          },
          legend: { position: 'top', onClick: null },
          datalabels: {
            color: '#444',      // 標籤在圓餅外，建議用深色
            anchor: 'end',      // 錨點在圓餅邊緣
            align: 'end',       // 對齊方向向外延展
            offset: 2,         // 距離圓餅邊緣的像素
            font: { weight: 'bold', size: 12 },
            formatter: (value) => {
              const percentage = ((value / totalCount) * 100).toFixed(1);
              return `${value.toLocaleString()}\n(${percentage}%)`;
            }
          }
        }
      },
      plugins: [ChartDataLabels]
    });
  }
}

// ============================
// Bar Charts (age & year)
// ============================
class BarCharts {
  constructor({ ageCanvasId, yearCanvasId }) {
    this.ageCanvasId = ageCanvasId;
    this.yearCanvasId = yearCanvasId;
    this.ageChart = null;
    this.yearChart = null;
  }

  reset() {
    if (this.ageChart) { this.ageChart.destroy(); this.ageChart = null; }
    if (this.yearChart) { this.yearChart.destroy(); this.yearChart = null; }
    // Reset canvases height via replacing nodes to clear any lingering context
    $('#ageBarChartCanvas').replaceWith('<canvas id="ageBarChartCanvas" height="600"></canvas>');
    $('#yearBarChartCanvas').replaceWith('<canvas id="yearBarChartCanvas" height="600"></canvas>');
  }

  draw(barData, canvasId, chartTitle) {
    const ctx = document.getElementById(canvasId).getContext('2d');
    const groupKey = canvasId === this.ageCanvasId ? 'age_group' : 'year_group';

    const xLabels = [];
    const subgroups = new Set();
    const mainGroups = new Set();
    const dataMap = {}; // { xLabel: { main_group: { subgroup: count } } }

    barData.forEach(entry => {
      const xLabel = entry[groupKey]
        .replace(/^age/, '')
        .replace(/^index_year_/, '')
        .replace('to', '-');
      xLabels.push(xLabel);
      if (!dataMap[xLabel]) dataMap[xLabel] = {};

      entry.bars.forEach(b => {
        const main = b.main_group;
        const sub = b.subgroup || '';
        subgroups.add(sub);
        mainGroups.add(main);
        if (!dataMap[xLabel][main]) dataMap[xLabel][main] = {};
        dataMap[xLabel][main][sub] = b.count / 1000;
      });
    });

    const sortedSubgroups = [...subgroups];
    const sortedMainGroups = [...mainGroups];
    sortedMainGroups.forEach((main, i) => Utils.assignColor(main, { index: i }));

    const datasets = [];
    if (sortedSubgroups.length === 1 && sortedSubgroups[0] === '') {
      // single layer, no subgroup
      sortedMainGroups.forEach(main => {
        const baseColor = Utils.assignColor(main);
        datasets.push({
          label: main,
          backgroundColor: baseColor,
          data: xLabels.map(x => dataMap[x]?.[main]?.[''] ?? 0)
        });
      });
    } else {
      // with subgroups => stacked
      sortedMainGroups.forEach(main => {
        const baseColor = Utils.assignColor(main);
        sortedSubgroups.forEach((sub, i, allSubs) => {
          const alpha = 1 - (i * 0.6 / Math.max(allSubs.length - 1, 1));
          const color = Utils.assignColor(`${main}-${sub}`, { baseHex: baseColor, alpha });
          datasets.push({
            label: `${main} - ${sub}`,
            stack: main,
            backgroundColor: color,
            data: xLabels.map(x => dataMap[x]?.[main]?.[sub] ?? 0)
          });
        });
      });
    }

    const chart = new Chart(ctx, {
      type: 'bar',
      data: { labels: xLabels, datasets },
      options: {
        responsive: true,
        plugins: {
          title: { display: true, text: chartTitle, font: { size: 18 }, padding: { bottom: 10 } },
          legend: { position: 'top', onClick: null },
          tooltip: {
            callbacks: {
              title: (ctx) => ctx[0].label,
              label: (context) => `${context.dataset.label}: ${(context.raw * 1000).toLocaleString()}`
            }
          }
        },
        scales: {
          x: { stacked: sortedSubgroups.length > 1 },
          y: { stacked: sortedSubgroups.length > 1, beginAtZero: true, title: { display: true, text: 'thousands' } }
        }
      }
    });

    if (canvasId === this.ageCanvasId) this.ageChart = chart;
    if (canvasId === this.yearCanvasId) this.yearChart = chart;
  }
}

// ============================
// Flow Chart (GoJS)
// ============================
class FlowChart {
  constructor({ containerId }) {
    this.containerId = containerId;
    this.diagram = null;
    
    // 🔥 修正：在構造函數中綁定 resize 監聽
    // 使用 debounce 防止頻繁觸發影響效能
    let resizeTimer;
    window.addEventListener('resize', () => {
      if (this.diagram) {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
          // 強制 GoJS 更新畫布邊界並重新適應
          this.diagram.requestUpdate();
          this.diagram.zoomToFit();
        }, 150);
      }
    });
  }

  static formatLabel(title, details) {
    const lines = [];
    details.forEach(item => {
      if (typeof item === 'string') {
        lines.push('  ' + item);
      } else {
        lines.push('  ' + item.label);
        (item.children || []).forEach(child => lines.push('    - ' + child));
      }
    });
    return {
      title: Utils.formatNumbers(title),
      details: Utils.formatNumbers(lines.join('\n'))
    };
  }

  static formatTargetLabel(label) {
    const match = label.match(/^(.+?)\s*\((n=.*)\)$/);
    const title = match ? match[1] : label;
    const count = match ? Utils.formatNumbers(match[2]) : '';
    return { title, details: count ? `(${count})` : '' };
  }

  draw(data) {
    const host = document.getElementById(this.containerId);
    if (this.diagram) { 
      this.diagram.div = null; 
      this.diagram = null; 
    }
    if (host) host.innerHTML = '';

    const $go = go.GraphObject.make;
    this.diagram = $go(go.Diagram, this.containerId, {
      initialContentAlignment: go.Spot.Center,
      autoScale: go.Diagram.Uniform,      // 關鍵：這會讓內容自動縮放以適應視窗
      contentAlignment: go.Spot.Center,

      isEnabled: false,

      "undoManager.isEnabled": false,
      "scrollMode": "document",
    });

    // Node Template
    this.diagram.nodeTemplate = $go(
      go.Node, 'Auto',
      { locationSpot: go.Spot.Center, movable: false },
      new go.Binding('location', 'loc', go.Point.parse).makeTwoWay(go.Point.stringify),
      $go(go.Shape, 'RoundedRectangle', { strokeWidth: 1, stroke: '#000' }, new go.Binding('fill', 'color')),
      $go(go.Panel, 'Vertical', { margin: 8 },
        $go(go.TextBlock, { font: '700 15px Karla', textAlign: 'center' }, new go.Binding('text', 'title')),
        $go(go.TextBlock, { 
          font: '400 14px Karla', 
          wrap: go.TextBlock.WrapFit, 
          width: 800, // 稍微縮減寬度，增加 RWD 寬容度
          textAlign: 'left' 
        }, new go.Binding('text', 'details'))
      )
    );

    this.diagram.nodeTemplateMap.add('invisible',
      $go(go.Node, 'Auto', { locationSpot: go.Spot.Center },
        new go.Binding('location', 'loc', go.Point.parse),
        $go(go.Shape, 'Rectangle', { fill: null, stroke: null }),
        $go(go.TextBlock, { visible: false })
      )
    );

    this.diagram.linkTemplate = $go(
      go.Link,
      { routing: go.Link.Orthogonal, curve: go.Link.None, corner: 10, selectable: false },
      $go(go.Shape, { stroke: '#aaa', strokeWidth: 2 }),
      $go(go.Shape, { toArrow: 'Standard', fill: '#aaa', stroke: null })
    );

    // Data Processing
    const includeLabel = FlowChart.formatLabel(data.include.label, data.include.details);
    const excludeLabel = FlowChart.formatLabel(data.exclude.label, data.exclude.details);
    const targetLabel = FlowChart.formatTargetLabel(data.target.label);

    const nodeDataArray = [
      { key: 'include', ...includeLabel, color: '#eef', loc: '300 0' },
      { key: 'target', ...targetLabel, color: '#efe', loc: '300 300' },
      { key: 'exclude_anchor', category: 'invisible', loc: '300 150' },
      { key: 'exclude', ...excludeLabel, color: '#fee', loc: '600 150' }
    ];

    const linkDataArray = [
      { from: 'include', to: 'target', fromSpot: 'Bottom', toSpot: 'Top' },
      { from: 'include', to: 'exclude_anchor', fromSpot: 'Bottom', toSpot: 'Top' },
      { from: 'exclude_anchor', to: 'exclude', fromSpot: 'Right', toSpot: 'Left' }
    ];

    (data.target.details || []).forEach((l, i) => {
      const id = 'exp' + i;
      const label = FlowChart.formatTargetLabel(typeof l === 'string' ? l : l.label);
      nodeDataArray.push({ key: id, ...label, color: '#fff', loc: `${150 + i * 300} 450` });
      linkDataArray.push({ from: 'target', to: id, fromSpot: 'Bottom', toSpot: 'Top' });
    });

    this.diagram.model = new go.GraphLinksModel(nodeDataArray, linkDataArray);

    // 🔥 初始渲染後立即調整一次
    this.diagram.zoomToFit();
  }
}

// ============================
// App Controller (wires events)
// ============================
class StudyCohortApp {
  constructor(cfg) {
    this.cfg = cfg;
    this.titleMgr = new TitleManager(cfg.title);
    this.pie = new PieChart(cfg.pie);
    this.bars = new BarCharts(cfg.bars);
    this.flow = new FlowChart(cfg.flow);
  }

  async init() {
    await this.titleMgr.init();
    this.bindEvents();
  }

  bindEvents() {
    // Apply button
    $('#applyFilterBtn').on('click', () => this.onApply());

    // Flow chart search
    $('#search').on('click', (e) => {
      e.preventDefault();
      this.onSearch();
    });

    // Clear
    $('#clear').on('click', () => location.reload());
  }
  onSearch() {
    const studyPeriod = $('input[name="study_period"]:checked').val();

    this.resetChartsSection();
    $('#chartArea').hide();
    // ✅ 還原 subgroup 選項為初始
    this.titleMgr.renderRadioGroup(this.titleMgr.$secondary, 'secondary', this.titleMgr.primaryItems, false);

    // 1) 先更新 Flow chart
    fetch(`${BASE_URL}/studycohort/?api=flow&study_period=${studyPeriod}`)
      .then(res => res.json())
      .then(data => {
        this.flow.draw(data);
        $('#cohortTextAndButtons').css({ visibility: 'visible', height: 'auto' }).hide().fadeIn();
      });
  }

  onApply() {
    const selectedPrimary = $("input[name='main']:checked").map((_, el) => el.value).get();
    const selectedSecondary = $("input[name='secondary']:checked").map((_, el) => el.value).get();
    const studyPeriod = $('input[name="study_period"]:checked').val();

    if (selectedPrimary.length === 0) return alert('Please select at least one main variable.');

    const variable = selectedPrimary[0];
    const subgroup = selectedSecondary[0] || '';
    const capLabel = Utils.capitalize($(`input[name='main'][value='${variable}']`).next('label').text());
    const capSubLabel = subgroup ? Utils.capitalize($(`input[name='secondary'][value='${subgroup}']`).next('label').text()) : '';

    this.resetChartsSection();
    $('#chartArea').show();

    fetch(`${BASE_URL}/studycohort/?api=chart&variable=${variable}&study_period=${studyPeriod}&subgroup=${subgroup}`)
      .then(res => res.json())
      .then(data => {
        const fullTitle = subgroup ? `Distribution of ${capLabel} & ${capSubLabel}` : `Distribution of ${capLabel}`;
        this.pie.draw(data.pie, fullTitle);

        this.scrollToPie();

        [
          { key: 'age_bar', id: this.cfg.bars.ageCanvasId, label: 'by Decade of Age' },
          { key: 'year_bar', id: this.cfg.bars.yearCanvasId, label: 'by Calendar Year' }
        ].forEach(({ key, id, label }) => {
          const title = subgroup ? `Distribution of ${capLabel} & ${capSubLabel} ${label}` : `Distribution of ${capLabel} ${label}`;
          this.bars.draw(data[key], id, title);
        });
      });
  }

  resetChartsSection() {
    // reset color assignments so each run is consistent from left to right
    Utils.resetAssignedColors();

    // reset chart instances and containers
    if (this.pie.chart) { this.pie.reset(); }
    this.bars.reset();

    // pie container cleanup
    $('#pieChartGroupContainer').empty();
  }

  scrollToPie() {
    const el = document.getElementById('pieChartCanvas');
    if (!el) return;
    const headerOffset = 80; // 依你的固定導覽列高度調整
    const y = el.getBoundingClientRect().top + window.pageYOffset - headerOffset;
    window.scrollTo({ top: y, behavior: 'smooth' });
  }
}

// ============================
// Bootstrap on DOM ready
// ============================
$(document).ready(function () {
  const app = new StudyCohortApp({
    title: {
      titleSel: '#studyTitle',
      authorsSel: '#studyAuthors',
      updateSel: '#updateDate',
      descSel: '#study_description',
      primaryContainer: '#primaryButtons',
      secondaryContainer: '#secondaryButtons'
    },
    pie: { canvasId: 'pieChartCanvas' },
    bars: { ageCanvasId: 'ageBarChartCanvas', yearCanvasId: 'yearBarChartCanvas' },
    flow: { containerId: 'flowChart' }
  });

  app.init();
});
