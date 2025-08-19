// 放 title 以及 study cohort 相關的js //
// ===== 全域變數 =====
let pieChart = null;
let ageBarChart = null;
let yearBarChart = null;

$(document).ready(function () {
  fetchTitleAndInit();

  // Apply 點擊事件
  $("#applyFilterBtn").on("click", handleApplyClick);

  // Flow chart 查詢事件
  $("#search").on("click", function (e) {
    e.preventDefault();
    const selectedPeriod = $('input[name="study_period"]:checked').val();
    fetch(`${BASE_URL}/studycohort/?api=flow&study_period=${selectedPeriod}`)
      .then(res => res.json())
      .then(data => {
        drawFlowChart(data);
        $("#cohortTextAndButtons").css({ visibility: "visible", height: "auto" }).hide().fadeIn();
      });
  });

  // Clear 清除事件
  $("#clear").on("click", () => location.reload());
});
 
function fetchTitleAndInit() {
  fetch(`${BASE_URL}/api/get_title/`)
    .then(res => res.json())
    .then(data => {
      // 填入標題資訊
      $("#studyTitle").text(data.study_full_name || "No Title");
      $("#studyAuthors").text(data.aurthorship || "No Authors");
      $("#updateDate").text(`Update date: ${data.update_date || "N/A"}`);
      $("#study_description").html(`<span style="font-weight: 700; font-size: 1.0rem;">Study Description:</span><br>
        <span style="display: inline-block; text-align: justify;">${data.Study_description || "N/A"}</span>`);

      // 處理 primary & secondary buttons
      const varMap = {
        "Very high-risk or high risk group": "exposure",
        "Sex": "Sex",
        "Age Groups": "age_group",
        "History of ASCVD": "hx_ASCVD"
      };

      const primaryItems = Object.keys(data)
        .filter(k => k.startsWith("subgroup"))
        .map(k => ({
          value: varMap[data[k]],
          label: data[k]
        }));

      renderRadioGroup("primaryButtons", "main", primaryItems);
      renderRadioGroup("secondaryButtons", "secondary", primaryItems);

      $("#primaryButtons").on("change", "input[name='main']", function () {
        const selectedMain = $("input[name='main']:checked").val();
        const filtered = primaryItems.filter(item => item.value !== selectedMain);
        renderRadioGroup("secondaryButtons", "secondary", filtered);
      });
    });
}

function handleApplyClick() {
  const selectedPrimary = $("input[name='main']:checked").map((_, el) => el.value).get();
  const selectedSecondary = $("input[name='secondary']:checked").map((_, el) => el.value).get();
  const studyPeriod = $('input[name="study_period"]:checked').val();

  if (selectedPrimary.length === 0) return alert("Please select at least one main variable.");

  const variable = selectedPrimary[0];
  const subgroup = selectedSecondary[0] || "";
  const capLabel = capitalize($(`input[name='main'][value='${variable}']`).next("label").text());
  const capSubLabel = subgroup ? capitalize($(`input[name='secondary'][value='${subgroup}']`).next("label").text()) : "";

  resetCharts();
  $("#chartArea").show();

  fetch(`${BASE_URL}/studycohort/?api=chart&variable=${variable}&study_period=${studyPeriod}&subgroup=${subgroup}`)
    .then(res => res.json())
    .then(data => {
      const fullTitle = subgroup ? `Distribution of ${capLabel} & ${capSubLabel}` : `Distribution of ${capLabel}`;
      drawPieChart(data.pie, fullTitle);

      [
        { key: "age_bar", id: "ageBarChartCanvas", label: "by Decade of Age" },
        { key: "year_bar", id: "yearBarChartCanvas", label: "by Calendar Year" }
      ].forEach(({ key, id, label }) => {
        const title = subgroup ? `Distribution of ${capLabel} & ${capSubLabel} ${label}` : `Distribution of ${capLabel} ${label}`;
        drawBarChart(data[key], id, title);
      });
    });
}

function resetCharts() {
  if (pieChart) pieChart.destroy(); pieChart = null;
  if (ageBarChart) ageBarChart.destroy(); ageBarChart = null;
  if (yearBarChart) yearBarChart.destroy(); yearBarChart = null;

  $("#pieChartGroupContainer").empty();
  $("#ageBarChartCanvas").replaceWith('<canvas id="ageBarChartCanvas" height="600"></canvas>');
  $("#yearBarChartCanvas").replaceWith('<canvas id="yearBarChartCanvas" height="600"></canvas>');
}

function capitalize(str) {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

// ===== study cohort 流程圖相關 ===== //
function drawFlowChart(data) {
  const $ = go.GraphObject.make;

  const diagram = $(go.Diagram, "flowChart", {
    initialContentAlignment: go.Spot.Center,
    layout: $(go.Layout), // 停用自動排版，手動位置
    "undoManager.isEnabled": false,
    "scrollMode": "document",                // ✅ 正確寫法：允許滾動範圍為圖形內容
    "panningTool.isEnabled": false,          // ✅ 禁止滑鼠拖動整張圖
    "draggingTool.isEnabled": false,         // ✅ 禁止拖動節點（搭配 nodeTemplate 裡的 movable: false）
    "allowVerticalScroll": false   
  });

  // 🟩 一般節點樣式
  diagram.nodeTemplate = $(
    go.Node, "Auto",
    { locationSpot: go.Spot.Center, movable: false },
    new go.Binding("location", "loc", go.Point.parse).makeTwoWay(go.Point.stringify),

    $(go.Shape, "RoundedRectangle", {
      strokeWidth: 1, stroke: "#000"
    }, new go.Binding("fill", "color")),

    // ✅ 這裡是替代區塊
    $(go.Panel, "Vertical",
      { margin: 8 },

      // ✅ 第一行標題（粗體 Karla）
      $(go.TextBlock, {
        font: "700 15px Karla",
        textAlign: "center",
        alignment: go.Spot.Center
      }, new go.Binding("text", "title")),

      // ✅ 第二段內文（Karla）
      $(go.TextBlock, {
        font: "400 14px Karla",
        wrap: go.TextBlock.WrapFit,
        width: 1000,
        textAlign: "left",
        alignment: go.Spot.Center
      }, new go.Binding("text", "details"))
    )
  );


  // 🟧 隱藏節點樣式（透明無框）
  diagram.nodeTemplateMap.add("invisible",
    $(go.Node, "Auto",
      { locationSpot: go.Spot.Center },
      new go.Binding("location", "loc", go.Point.parse).makeTwoWay(go.Point.stringify),
      $(go.Shape, "Rectangle", {
        fill: null, stroke: null  // 完全透明
      }),
      $(go.TextBlock, { visible: false })
    )
  );

  // 🔵 連線樣式
  diagram.linkTemplate = $(
    go.Link,
    {
      routing: go.Link.Orthogonal,
      curve: go.Link.None,
      corner: 10,
      selectable: false
    },
    $(go.Shape, { stroke: "#aaa", strokeWidth: 2 }),
    $(go.Shape, { toArrow: "Standard", fill: "#aaa", stroke: null })
  );

  const includeLabel = formatLabel(data.include.label, data.include.details);
  const excludeLabel = formatLabel(data.exclude.label, data.exclude.details);
  const targetLabel = formatTargetLabel(data.target.label);
  // 📦 節點資料
  const nodeDataArray = [
    {
      key: "include",
      ...includeLabel, 
      color: "#eef",
      loc: "300 0"
    },
    {
      key: "target",
      ...targetLabel,
      color: "#efe",
      loc: "300 300"
    },
    {
      key: "exclude_anchor",
      category: "invisible",
      loc: "300 150"
    },
    {
      key: "exclude",
      ...excludeLabel,
      color: "#fee",
      loc: "600 150"
    }
  ];


  // 🔗 連線資料
  const linkDataArray = [
    { from: "include", to: "target", fromSpot: "Bottom", toSpot: "Top" },
    { from: "include", to: "exclude_anchor", fromSpot: "Bottom", toSpot: "Top" },
    { from: "exclude_anchor", to: "exclude", fromSpot: "Right", toSpot: "Left" }
  ];

  // 🔽 加入 exposure 分支節點
  (data.target.details || []).forEach((l, i) => {
    const id = "exp" + i;
    const label = formatTargetLabel(typeof l === "string" ? l : l.label);
    nodeDataArray.push({
      key: id,
      ...label,
      color: "#fff",
      loc: `${150 + i * 300} 450`
    });
    linkDataArray.push({ from: "target", to: id, fromSpot: "Bottom", toSpot: "Top" });
  });

  // 📌 設定模型資料
  diagram.model = new go.GraphLinksModel(nodeDataArray, linkDataArray);
}

function formatNumbers(text) {
  return text.replace(/(n=)(\d{1,})(?!\d)/g, (match, prefix, number) => {
    return prefix + Number(number).toLocaleString();
  });
}

function formatLabel(title, details) {
  const detailLines = [];

  details.forEach(item => {
    if (typeof item === "string") {
      detailLines.push("  " + item);
    } else {
      detailLines.push("  " + item.label);
      (item.children || []).forEach(child => {
        detailLines.push("    - " + child);
      });
    }
  });

  return {
    title: formatNumbers(title),                          // 第一行：粗體
    details: formatNumbers(detailLines.join("\n"))        // 其餘：內文
  };
}

function formatTargetLabel(label) {
  const match = label.match(/^(.+?)\s*\((n=.*)\)$/);
  const title = match ? match[1] : label;
  const count = match ? formatNumbers(match[2]) : "";
  return {
    title: title,
    details: count ? `(${count})` : ""
  };
}

function centerGraph(svg, g, inner) {
  const graphWidth = g.graph().width;
  const svgWidth = svg.node().getBoundingClientRect().width;
  const xOffset = (svgWidth - graphWidth) / 2;
  inner.attr("transform", `translate(${xOffset},50)`);
}

// ===== study cohort pie和 bar 圖相關 ===== //
const baseColors = ['#ff6384', '#36a2eb', '#4bc0c0', '#ff9f40', '#9966ff', '#ffce56'];
const assignedColorMap = {};  // 可當作 legendColor + groupColor 統一用

function hexToRgba(hex, alpha = 1.0) {
  const bigint = parseInt(hex.replace("#", ""), 16);
  const r = (bigint >> 16) & 255;
  const g = (bigint >> 8) & 255;
  const b = bigint & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * 通用取色工具，key 可為主群組、子群組或 label
 * @param {string} key - 要配色的名稱
 * @param {object} opts - 額外選項
 *    index: 自定顏色順序索引
 *    alpha: 若為 rgba，設定透明度（預設 1.0）
 *    baseHex: 若為子群組，可以指定主色
 */
function assignColor(key, opts = {}) {
  const { index = null, alpha = 1.0, baseHex = null } = opts;

  if (!assignedColorMap[key]) {
    let colorHex;

    if (baseHex) {
      // 子群組或透明變化色
      colorHex = hexToRgba(baseHex, alpha);
    } else {
      const colorIdx = index ?? Object.keys(assignedColorMap).length;
      colorHex = baseColors[colorIdx % baseColors.length];
    }

    assignedColorMap[key] = colorHex;
  }

  return assignedColorMap[key];
}

let legendColor = {}; // 讓 pie 和 bar 共用於存儲圖例顏色
function drawPieChart(pieData, chartTitle) {
  const container = $("#pieChartGroupContainer");
  container.empty();

  const canvasId = "pieChartCanvas";
  const canvas = document.getElementById(canvasId);
  const ctx = canvas.getContext('2d');

  const isGroupedFlat = pieData.length > 0 && pieData[0].main_group && pieData[0].subgroup;

  if (pieChart) pieChart.destroy();

  if (isGroupedFlat) {
    const mainGroups = [...new Set(pieData.map(d => d.main_group))];
    const groupOrderMap = Object.fromEntries(mainGroups.map((g, i) => [g, i]));

    mainGroups.forEach((group, i) => assignColor(group, { index: i }));

    pieData.sort((a, b) => {
      const groupOrderA = groupOrderMap[a.main_group];
      const groupOrderB = groupOrderMap[b.main_group];
      if (groupOrderA !== groupOrderB) return groupOrderA - groupOrderB;
      return a.subgroup.localeCompare(b.subgroup); 
    });

    const subgroupCountMap = {};
    pieData.forEach(d => {
      const g = d.main_group;
      subgroupCountMap[g] = (subgroupCountMap[g] || 0) + 1;
    });

    const labels = pieData.map(d => `${d.main_group} - ${d.subgroup}`);
    const data = pieData.map(d => d.count);
    const backgroundColors = pieData.map(d => {
      const total = subgroupCountMap[d.main_group];
      const index = pieData.filter(x => x.main_group === d.main_group)
                           .findIndex(x => x.subgroup === d.subgroup);
      const step = 0.6 / Math.max(total - 1, 1);
      const alpha = 1 - index * step;
      const baseColor = assignColor(d.main_group);
      return assignColor(`${d.main_group} - ${d.subgroup}`, { baseHex: baseColor, alpha });
    });

    pieChart = new Chart(ctx, {
      type: 'pie',
      data: {
        labels,
        datasets: [{ data, backgroundColor: backgroundColors }]
      },
      options: {
        responsive: true,
        // maintainAspectRatio: true,
        // aspectRatio: 1,
        plugins: {
          title: { display: true, text: chartTitle, font: { size: 18 }, padding: { bottom: 5 } },
          legend: { position: 'top', onClick: null },
          datalabels: {
            color: '#fff',
            formatter: (value, context) => {
              const total = context.chart.data.datasets[0].data.reduce((a, b) => a + b, 0);
              const percentage = ((value / total) * 100).toFixed(1);
              return `${value.toLocaleString()}\n(${percentage}%)`;
            },
            font: { weight: 'bold', size: 14 }
          }
        }
      },
      plugins: [ChartDataLabels]
    });

  } else {
    const labels = pieData.map(d => d.label);
    const data = pieData.map(d => d.count);
    const backgroundColors = labels.map((l, i) => assignColor(l, { index: i }));

    pieChart = new Chart(ctx, {
      type: 'pie',
      data: {
        labels,
        datasets: [{ data, backgroundColor: backgroundColors }]
      },
      options: {
        responsive: true,
        plugins: {
          title: { display: true, text: chartTitle, font: { size: 18 }, padding: { bottom: 5 } },
          legend: { position: 'top', onClick: null },
          datalabels: {
            color: '#fff',
            formatter: (value, context) => {
              const total = context.chart.data.datasets[0].data.reduce((a, b) => a + b, 0);
              const percentage = ((value / total) * 100).toFixed(1);
              return `${value.toLocaleString()}\n(${percentage}%)`;
            },
            font: { weight: 'bold', size: 14 }
          }
        }
      },
      plugins: [ChartDataLabels]
    });
  }
}

function drawBarChart(barData, canvasId, chartTitle) {
  const ctx = document.getElementById(canvasId).getContext("2d");
  if (canvasId === "ageBarChartCanvas" && ageBarChart) ageBarChart.destroy();
  if (canvasId === "yearBarChartCanvas" && yearBarChart) yearBarChart.destroy();

  const groupKey = canvasId === "ageBarChartCanvas" ? "age_group" : "year_group";

  const xLabels = [];
  const subgroups = new Set();
  const mainGroups = new Set();
  const dataMap = {}; // { xLabel: { main_group: { subgroup: count } } }

  barData.forEach(entry => {
    const xLabel = entry[groupKey]
      .replace(/^age/, "")
      .replace(/^index_year_/, "")
      .replace("to", "-");
    xLabels.push(xLabel);
    if (!dataMap[xLabel]) dataMap[xLabel] = {};

    entry.bars.forEach(b => {
      const main = b.main_group;
      const sub = b.subgroup || ""; // ✅ 若無 subgroup，給空字串
      subgroups.add(sub);
      mainGroups.add(main);

      if (!dataMap[xLabel][main]) dataMap[xLabel][main] = {};
      dataMap[xLabel][main][sub] = b.count / 1000;
    });
  });

  const sortedSubgroups = [...subgroups];
  const sortedMainGroups = [...mainGroups];

  // 先指定主色
  sortedMainGroups.forEach((main, i) => assignColor(main, { index: i }));

  const datasets = [];

  // ✅ 判斷是否有 subgroup：有就堆疊，沒有就一般 grouped bar
  if (sortedSubgroups.length === 1 && sortedSubgroups[0] === "") {
    // ✅ 單層主變項，無 subgroup
    sortedMainGroups.forEach((main, i) => {
      const baseColor = assignColor(main);
      datasets.push({
        label: main,
        backgroundColor: baseColor,
        data: xLabels.map(x => dataMap[x]?.[main]?.[""] ?? 0)
      });
    });
  } else {
    // ✅ 有 subgroup，照 stack 邏輯處理
    sortedMainGroups.forEach(main => {
      const baseColor = assignColor(main);
      sortedSubgroups.forEach((sub, i, allSubs) => {
        const alpha = 1 - (i * 0.6 / Math.max(allSubs.length - 1, 1));
        const color = assignColor(`${main}-${sub}`, { baseHex: baseColor, alpha });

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
    type: "bar",
    data: {
      labels: xLabels,
      datasets
    },
    options: {
      responsive: true,
      plugins: {
        title: {
          display: true,
          text: chartTitle,
          font: { size: 18 },
          padding: { bottom: 10 }
        },
        legend: {
          position: "top",
          onClick: null
        },
        tooltip: {
          callbacks: {
            title: (ctx) => ctx[0].label,
            label: (context) => {
              const value = context.raw;
              return `${context.dataset.label}: ${(value * 1000).toLocaleString()}`;
            }
          }
        }
      },
      scales: {
        x: {
          stacked: sortedSubgroups.length > 1,  // ✅ 有 subgroup 才 stack
          title: { display: false }
        },
        y: {
          stacked: sortedSubgroups.length > 1,
          beginAtZero: true,
          title: { display: true, text: "thousands" }
        }
      }
    }
  });

  if (canvasId === "ageBarChartCanvas") ageBarChart = chart;
  if (canvasId === "yearBarChartCanvas") yearBarChart = chart;
}

// ===== study cohort 按鈕相關 ===== //
function renderRadioGroup(containerId, name, items) {
  const container = $(`#${containerId}`);
  container.empty();

  items.forEach(({ value, label }) => {
    const id = `${name}_${value}`;
    const isPrimary = name === "main";
    const btnColor = isPrimary ? "btn-blue" : "btn-pink";

    const group = $(`
      <div class="radio-wrapper d-inline-block m-1">
        <input type="radio" class="custom-radio" name="${name}" id="${id}" value="${value}" autocomplete="off">
        <label class="${btnColor} font-body-bold" for="${id}">${label}</label>
      </div>
    `);

    container.append(group);
  });
}