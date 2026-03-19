import re
import json
import pandas as pd
import numpy as np
import pandas as pd
from django.views import View
from django.shortcuts import render
from django.http import JsonResponse
from django.http import HttpResponse
from django.views.decorators.csrf import csrf_exempt
from django.utils.decorators import method_decorator
from django.db import connection

@csrf_exempt
def search(request):
    return render(request, "search.html")

def read_table(table_name):
    with connection.cursor() as cursor:
        cursor.execute(f'SELECT * FROM "data_20260130"."{table_name}"')
        columns = [col[0] for col in cursor.description]
        rows = cursor.fetchall()
    return pd.DataFrame(rows, columns=columns)

def convert_for_json(obj):
    if isinstance(obj, (np.integer, np.int64, np.int32)):
        return int(obj)
    if isinstance(obj, (np.floating, np.float64, np.float32)):
        return float(obj)
    if isinstance(obj, pd.Timestamp):
        return obj.isoformat()
    return str(obj) 

@csrf_exempt
def get_title(request):
    """
    取得 study_info 的標題資訊，包含 study_full_name, aurthorship, update_date, Study_description
    並抓取以 subgroup 開頭的變數作為 study_cohort 的按鈕。
    """
    df = read_table('table0_study_info')
    target_vars = ['study_full_name', 'aurthorship', 'update_date', 'Study_description']
    result = {}

    for var in target_vars:
        match = df.loc[df['VarName'] == var, 'VarLabel']
        result[var] = match.values[0] if not match.empty else None

    # 抓 subgroup 開頭的變數作為 study_cohort 的按鈕
    subgroup_rows = df[df['VarName'].str.startswith('subgroup')]
    for _, row in subgroup_rows.iterrows():
        result[row['VarName']] = row['VarLabel']
    return JsonResponse(result)

@csrf_exempt
def get_coding_table(request):
    df = read_table("coding_table").copy()

    df["Variable"] = df["Variable"].astype(str).str.strip()
    df["Code"] = df["Code"].astype(str).str.strip()
    df["Label"] = df["Label"].astype(str).str.strip()

    result = {}

    for var_name, sub_df in df.groupby("Variable", sort=False):
        result[var_name] = [
            {
                "value": row["Code"],
                "label": row["Label"]
            }
            for _, row in sub_df.iterrows()
        ]

    return JsonResponse(
        {"coding_table": result},
        json_dumps_params={"ensure_ascii": False}
    )


@method_decorator(csrf_exempt, name='dispatch')
class StudyCohort(View):
    
    def get(self, request, *args, **kwargs):
        api = (request.GET.get('api') or '').lower()
        if api in ('', 'flow'):
            return self.flow(request)
        if api == 'chart':
            return self.chart(request)
        return JsonResponse({"error": "invalid api, use ?api=flow or ?api=chart"}, status=400)
    
    def flow(self,request):
        study_period = request.GET.get('study_period')

        df = read_table('table1_study_cohort')
        df = df[df['study_period'].astype(str) == study_period]

        data = {
            "include": {"label": "", "details": []},
            "exclude": {"label": "", "details": []},
            "target": {"label": "", "details": []}
        }

        group_map = { "include": {}, "exclude": {}, "target": {} }

        def find_group(varname):
            '''根據 varname 判斷是哪個 group (include/exclude/target)'''
            for g in group_map.keys():
                if varname.startswith(g):
                    return g
            return None

        def parse_suffix(varname, group):
            '''去掉 group 前綴，回傳後綴編號拆解為 list'''
            suffix = varname.replace(group, "").strip("_")
            parts = suffix.split("_") if suffix else []
            return suffix, parts

        def add_to_group(group, parts, label_text):
            '''把資料放進 group_map 對應層級'''
            try:
                top = int(parts[0])
            except (IndexError, ValueError):
                top = parts[0] if parts else varname

            if top not in group_map[group]:
                group_map[group][top] = { "label": "", "children": [] }

            if len(parts) > 1:
                group_map[group][top]["children"].append(f"• {label_text}")
            else:
                prefix = f"{top}. " if isinstance(top, int) else ""
                group_map[group][top]["label"] = f"{prefix}{label_text}"

        def assemble_result():
            '''將 group_map 資料轉成 data 結構'''
            for g in group_map.keys():
                for k in sorted(group_map[g].keys(), key=lambda x: (not isinstance(x, int), x)):
                    item = group_map[g][k]
                    if item["children"]:
                        data[g]["details"].append({
                            "label": item["label"],
                            "children": item["children"]
                        })
                    else:
                        data[g]["details"].append(item["label"])

        for _, row in df.iterrows():
            varname = row['VarName']
            varlabel = row['VarLabel']
            numbers = row['Numbers']
            label_text = f"{varlabel} (n={numbers})"

            group = find_group(varname)
            if not group:
                continue

            suffix, parts = parse_suffix(varname, group)

            if not suffix or suffix == "all":
                data[group]["label"] = label_text
                continue

            add_to_group(group, parts, label_text)

        assemble_result()

        # print(json.dumps(data, indent=2, ensure_ascii=False))
        return JsonResponse(data)

    def chart(self, request):
        """
        mode: 'pie' -> 取 total_number 畫圓餅圖
            'age_bar' -> 取年齡資料畫柱狀圖
            'year_bar' -> 取年度資料畫柱狀圖
        """
        variable = request.GET.get('variable')
        subgroup = request.GET.get('subgroup')  # ✅ 新增：可為 None
        study_period = request.GET.get('study_period')   

        df = read_table('table2_characteristics')
        df = df[df['study_period'].astype(str) == study_period]
        
        def get_var_map():
            """從 coding_table 動態生成 VAR_MAP，排除 study_period"""
            df_coding = read_table('coding_table')
            unique_vars = df_coding['Variable'].unique()
            var_map = {}

            for var in unique_vars:
                if var != 'study_period':
                    var_map[var.lower()] = var 

            var_map['exposure'] = 'Exposure'
            var_map['ascvd_history'] = 'hx_ASCVD'
            return var_map 

        def get_label(variable):
            df_coding = read_table('coding_table')
            df_coding = df_coding[df_coding['Variable'] == variable]
            return {row['Code']: row['Label'] for _, row in df_coding.iterrows()}
        
        def get_exposure_label(var_name):
            df_info = read_table('table0_study_info')
            s = df_info['VarName'].astype(str).str.strip().str.lower()
            target = str(var_name).strip().lower()
            match = df_info.loc[s == target, 'VarLabel'].astype(str).str.strip()
            return match.iloc[0] if not match.empty else var_name

        exposure_label = get_exposure_label("Exposure")
        none_exposure_label = get_exposure_label("None_exposure")

        VAR_MAP = get_var_map()
        col_name = VAR_MAP.get(variable.lower())

        label_mapping = get_label(col_name)

        result = {
            "pie": [],
            "age_bar": [],
            "year_bar": []
        }

        # === PIE 資料 ===
        df_pie = df[df['VarName'] == 'Total_n'] # 舊資料欄位名稱是 total_number

        all_variables = [v for v in VAR_MAP.values() if v != 'Exposure']

        if subgroup:
            main_col = VAR_MAP.get(variable.lower())
            sub_col = VAR_MAP.get(subgroup.lower())

            df_pie = df[df['VarName'] == 'Total_n']
            df_pie = df_pie[df_pie[sub_col] != 0]

            for col in VAR_MAP.values():
                if col not in [main_col, sub_col, 'Exposure']:
                    df_pie = df_pie[df_pie[col] == 0]

            main_labels = get_label(main_col)
            sub_labels = get_label(sub_col)

            result_pie = []

            # maingroup 是 exposure 的邏輯
            if variable.lower() == "exposure":
                for _, row in df_pie.iterrows():
                    sval = row[sub_col]
                    subgroup_label = sub_labels.get(sval, sval) # ✅ 這裡應該把 code 轉成 label
                    result_pie.append({
                        "main_group": exposure_label,
                        "subgroup": subgroup_label,
                        "count": row['Exposure']
                    })
                    result_pie.append({
                        "main_group": none_exposure_label,
                        "subgroup": subgroup_label,
                        "count": row['None_exposure']
                    })
            # subgroup 是 exposure 的邏輯
            elif subgroup.lower() == "exposure":
                df_pie = df_pie[df_pie[main_col] != 0]
                for _, row in df_pie.iterrows():
                    mval = row[main_col]
                    label_main = main_labels.get(mval, mval)

                    result_pie.append({
                        "main_group": label_main,
                        "subgroup": exposure_label,
                        "count": row["Exposure"]
                    })
                    result_pie.append({
                        "main_group": label_main,
                        "subgroup": none_exposure_label,
                        "count": row["None_exposure"]
                    })
            else:
                df_pie = df_pie[df_pie[main_col] != 0]
                for _, row in df_pie.iterrows():
                    mval = row[main_col]
                    sval = row[sub_col]
                    result_pie.append({
                        "main_group": main_labels.get(mval, mval),
                        "subgroup": sub_labels.get(sval, sval),
                        "count": row["ALL"]
                    })

            result["pie"] = result_pie
            # print(json.dumps(result["pie"], indent=2, ensure_ascii=False))

        else:
            # 原本邏輯保留
            if variable.lower() == "exposure":
                row = df_pie[(df_pie['Sex'] == 0) & (df_pie['age_group'] == 0) & (df_pie['hx_ASCVD'] == 0)].iloc[0]
                result["pie"] = [
                    {"label": exposure_label, "count": row['Exposure']},
                    {"label": none_exposure_label, "count": row['None_exposure']}
                ]
            else:
                for col in all_variables:
                    if col == col_name:
                        df_pie = df_pie[df_pie[col] != 0]
                    else:
                        df_pie = df_pie[df_pie[col] == 0]

                for _, row in df_pie.iterrows():
                    code = row[col_name]
                    label = label_mapping.get(code, f"{col_name} = {code}")
                    count = row.get("ALL", 0)
                    result["pie"].append({"label": label, "count": count})


        # 共用的 bar 邏輯 function
        def build_bar_data(df_bar, target, main_col, sub_col=None, label_mapping={}, subgroup_mapping={}):
            bars_result = []

            def sort_key(x):
                if target == 'age':
                    return int(x[3:].split('to')[0]) if 'to' in x else 999
                elif target == 'year':
                    return int(x.split('_')[-1])
                return x

            # === 共通篩選：只保留 main/sub 以外的欄位為 0 的資料 ===
            for col in all_variables:
                if col not in [main_col, sub_col]:
                    df_bar = df_bar[df_bar[col] == 0]

            # === Exposure 特例處理 ===
            if (main_col == 'Exposure') or (sub_col == 'Exposure'):
                for varname in sorted(df_bar['VarName'].unique(), key=sort_key):
                    group_df = df_bar[df_bar['VarName'] == varname]
                    bars = []

                    if sub_col == 'Exposure':
                        # subgroup 是 exposure
                        main_vals = group_df[main_col].unique()
                        main_vals = [v for v in main_vals if v != 0]

                        for mval in main_vals:
                            row = group_df[group_df[main_col] == mval].iloc[0]
                            bars.append({
                                "main_group": label_mapping.get(mval, str(mval)),
                                "subgroup": exposure_label,
                                "count": row.get("Exposure", 0)
                            })
                            bars.append({
                                "main_group": label_mapping.get(mval, str(mval)),
                                "subgroup": none_exposure_label,
                                "count": row.get("None_exposure", 0)
                            })

                    elif main_col == 'Exposure':
                        # main 是 exposure
                        sub_vals = group_df[sub_col].unique()
                        sub_vals = [v for v in sub_vals if v != 0]

                        for sval in sub_vals:
                            row = group_df[group_df[sub_col] == sval].iloc[0]
                            bars.append({
                                "main_group": exposure_label,
                                "subgroup": subgroup_mapping.get(sval, str(sval)),
                                "count": row.get("Exposure", 0)
                            })
                            bars.append({
                                "main_group": none_exposure_label,
                                "subgroup": subgroup_mapping.get(sval, str(sval)),
                                "count": row.get("None_exposure", 0)
                            })

                    bars_result.append({
                        f"{target}_group": varname,
                        "bars": bars
                    })

                return bars_result

            # === 一般邏輯 ===
            for varname in sorted(df_bar['VarName'].unique(), key=sort_key):
                group_df = df_bar[df_bar['VarName'] == varname]
                bars = []

                if sub_col:
                    # 有次變項，雙層組合
                    main_vals = group_df[main_col].unique()
                    sub_vals = group_df[sub_col].unique()

                    main_vals = [v for v in main_vals if v != 0]
                    sub_vals = [v for v in sub_vals if v != 0]

                    for mval in main_vals:
                        for sval in sub_vals:
                            row = group_df[(group_df[main_col] == mval) & (group_df[sub_col] == sval)]
                            if not row.empty:
                                r = row.iloc[0]
                                bars.append({
                                    "main_group": label_mapping.get(mval, str(mval)),
                                    "subgroup": subgroup_mapping.get(sval, str(sval)),
                                    "count": r.get("ALL", 0)
                                })
                else:
                    # 單層主變項
                    main_vals = [v for v in group_df[main_col].unique() if v != 0]
                    for mval in main_vals:
                        row = group_df[group_df[main_col] == mval].iloc[0]
                        bars.append({
                            "main_group": label_mapping.get(mval, str(mval)),
                            "count": row.get("ALL", 0)
                        })

                bars_result.append({
                    f"{target}_group": varname,
                    "bars": bars
                })
            # print(json.dumps(bars_result, indent=2, ensure_ascii=False))
            return bars_result

        # === Bar Chart: 年齡
        df_age = df[df['VarName'].str.startswith('age')]

        if variable.lower() == "exposure" and not subgroup:
            result["age_bar"] = []
            for varname in sorted(df_age['VarName'].unique(), key=lambda x: int(x[3:].split('to')[0]) if 'to' in x else 999):
                group_df = df_age[df_age['VarName'] == varname]
                row = group_df[(group_df['Sex'] == 0) & (group_df['age_group'] == 0) & (group_df['hx_ASCVD'] == 0)].iloc[0]
                result["age_bar"].append({
                    "age_group": varname,
                    "bars": [
                        {"main_group": exposure_label, "count": row['Exposure']},
                        {"main_group": none_exposure_label, "count": row['None_exposure']}
                    ]
                })
        else:
            result["age_bar"] = build_bar_data(
                df_age,
                target='age',
                main_col=col_name,
                sub_col=VAR_MAP.get(subgroup.lower()) if subgroup else None,
                label_mapping=label_mapping,
                subgroup_mapping=get_label(VAR_MAP.get(subgroup.lower())) if subgroup else {}
            )


        # === Bar Chart: 年度
        df_year = df[df['VarName'].str.startswith('index_year')]

        if variable.lower() == "exposure" and not subgroup:
            result["year_bar"] = []
            for varname in sorted(df_year['VarName'].unique(), key=lambda x: int(x.split('_')[-1])):
                group_df = df_year[df_year['VarName'] == varname]
                row = group_df[(group_df['Sex'] == 0) & (group_df['age_group'] == 0) & (group_df['hx_ASCVD'] == 0)].iloc[0]
                result["year_bar"].append({
                    "year_group": varname,
                    "bars": [
                        {"main_group": exposure_label, "count": row['Exposure']},
                        {"main_group": none_exposure_label, "count": row['None_exposure']}
                    ]
                })
            print(json.dumps(result["year_bar"], indent=2, ensure_ascii=False))
        else:
            result["year_bar"] = build_bar_data(
                df_year,
                target='year',
                main_col=col_name,
                sub_col=VAR_MAP.get(subgroup.lower()) if subgroup else None,
                label_mapping=label_mapping,
                subgroup_mapping=get_label(VAR_MAP.get(subgroup.lower())) if subgroup else {}
            )


        return HttpResponse(
            json.dumps(result, ensure_ascii=False, default=convert_for_json),
            content_type="application/json"
        )

@method_decorator(csrf_exempt, name='dispatch')
class Characteristics(View):

    def get(self, request, *args, **kwargs):
        action = (request.GET.get('action') or 'scatter').lower()
        if action == 'scatter':
            return self.scatter(request)
        elif action == 'box':
            return self.box(request)
        elif action == 'table':                
            return self.table(request)   
        return JsonResponse({"error": f"unknown action: {action}"}, status=400)
    
    @staticmethod
    def filtered_df(request):
        """同時抓 GET 參數 + 過濾 table2_characteristics，回傳 (df, filters)"""
        filters = {
            "study_period": (request.GET.get('study_period')),
            "age":   (request.GET.get('age')),
            "sex":   (request.GET.get('sex')),
            "ascvd": (request.GET.get('ascvd')),
        }

        df = read_table('table2_characteristics')
        df = df[
            (df['study_period'].astype(str) == filters['study_period']) &
            (df['age_group'].astype(str)   == filters['age']) &
            (df['Sex'].astype(str)         == filters['sex']) &
            (df['hx_ASCVD'].astype(str)    == filters['ascvd'])
        ]
        return df, filters

    def scatter(self, request):

        df, f = Characteristics.filtered_df(request)
            
        # 只留類別變項：VarName 不含 mean/median/min/max
        df = df[~df['VarName'].str.contains(r'(mean|median|min|max)', flags=re.I, na=False)].copy()
        df['exposure_pct']  = pd.to_numeric(df['Exposure_bracket'], errors='coerce')
        df['none_expo_pct'] = pd.to_numeric(df['None_exposure_bracket'], errors='coerce')
        df['asmd']          = pd.to_numeric(df['SMD'], errors='coerce').abs() # absolutely 取絕對值

        # 組輸出（去除缺值列）
        out = df[['VarName','VarLabel','exposure_pct','none_expo_pct','asmd']].dropna()

        data = {
            "action": "scatter",
            "filters": f,
            "points": [
                {
                    "var": r.VarName,
                    "label": r.VarLabel,
                    "exposure_pct": float(r.exposure_pct),
                    "none_exposure_pct": float(r.none_expo_pct),
                    "asmd": float(r.asmd)
                }
                for _, r in out.iterrows()
            ]
        }
        return JsonResponse(data)

    def box(self, request):
        """
        回傳兩組資料：
        - mean_points：菱形平均值 + 95%CI（1.96*SD），取 VarName 結尾 _mean
        - box_points：盒鬚圖需要的 median/Q1/Q3，取 VarName 結尾 _median（bracket 為 'Q1 - Q3'）
        （min/max 先不回傳）
        """
        df, f = Characteristics.filtered_df(request)

        # 只留 _mean 或 _median 的列
        df = df[df['VarName'].str.contains(r'_(mean|median)$', regex=True, na=False)].copy()

        # 拆 base/stat，例如 Age_mean -> base=Age, stat=mean
        parts = df['VarName'].str.extract(r'^(?P<base>.+?)_(?P<stat>mean|median)$')
        df['base'] = parts['base']
        df['stat'] = parts['stat']

        # 每個 base 的顯示名稱
        label_map = df.groupby('base')['VarLabel'].first().to_dict()

        def _to_float(x):
            """將輸入轉為 float；遇到 NaN/inf 或轉換失敗則回傳 None。"""
            try:
                v = float(x)
            except Exception:
                return None
            # 注意：float('nan') != float('nan')，用 pandas 判斷最穩
            if pd.isna(v) or np.isinf(v):
                return None
            return v

        def _parse_q1_q3(text):
            # 'XX - YY' -> (Q1, Q3)
            if isinstance(text, str):
                m = re.match(r'\s*([-+]?\d*\.?\d+)\s*-\s*([-+]?\d*\.?\d+)\s*$', text)
                if m: return (_to_float(m.group(1)), _to_float(m.group(2)))
            return (None, None)

        def mean_points(df_in):
            rows = df_in[df_in['stat'] == 'mean']
            out = []
            for _, r in rows.iterrows():
                base  = r['base']
                label = label_map.get(base, r.get('VarLabel') or base)

                exp_mean = _to_float(r.get('Exposure'))
                exp_sd   = _to_float(r.get('Exposure_bracket'))
                non_mean = _to_float(r.get('None_exposure'))
                non_sd   = _to_float(r.get('None_exposure_bracket'))

                def _ci(m, sd):
                    if m is None or sd is None:
                        return (None, None)
                    low  = m - 1.96 * sd
                    high = m + 1.96 * sd
                    # 任何低於 0 的 CI 端點直接設為 0，不呈現負數
                    return (max(low, 0), max(high, 0))

                exp_ci_low, exp_ci_high = _ci(exp_mean, exp_sd)
                non_ci_low, non_ci_high = _ci(non_mean, non_sd)

                out.append({
                    "var": base,
                    "label": label,
                    "exposure": {
                        "mean": exp_mean,
                        "ci_low": exp_ci_low, "ci_high": exp_ci_high
                    },
                    "none_exposure": {
                        "mean": non_mean,
                        "ci_low": non_ci_low, "ci_high": non_ci_high
                    }
                })
            return out

        def box_points(df_in):
            rows = df_in.loc[df_in['stat'].eq('median')].copy()
            out = []
            for _, r in rows.iterrows():
                base  = r['base']
                label = (r.get('VarLabel') or label_map.get(base) or base)

                exp_median = _to_float(r.get('Exposure'))
                non_median = _to_float(r.get('None_exposure'))

                exp_q1, exp_q3   = _parse_q1_q3(r.get('Exposure_bracket'))
                non_q1, non_q3   = _parse_q1_q3(r.get('None_exposure_bracket'))

                out.append({
                    "var": base,
                    "label": label,
                    "exposure": {
                        "median": exp_median, "q1": exp_q1, "q3": exp_q3,
                    },
                    "none_exposure": {
                        "median": non_median, "q1": non_q1, "q3": non_q3
                    }
                })
            return out

        mean_pts = mean_points(df)
        box_pts  = box_points(df)

        return JsonResponse({
            "action": "box",
            "filters": f,
            "mean_points": mean_pts,  # 菱形 + 95%CI
            "box_points": box_pts,    # 盒鬚圖（median/Q1/Q3）
        }, json_dumps_params={"ensure_ascii": False})

    def table(self, request):
        """
        回傳 DataTables 用資料（不改動任何欄位的格式與小數位）；
        只把 SMD 轉成 ASMD = |SMD|。
        """
        df, f = Characteristics.filtered_df(request)
        df = df.copy()

        # 只處理 SMD -> ASMD；其餘欄位原樣輸出
        asmd = pd.to_numeric(df.get('SMD'), errors='coerce').abs()

        # 轉成 Python 原生型別（避免 numpy 型別無法 JSON 序列化）
        def py(v):
            if pd.isna(v):
                return None
            if isinstance(v, (np.generic,)):
                return v.item()
            return v

        rows = []
        for idx, r in df.iterrows():
            rows.append({
                "no":    py(r.get('no')) if 'no' in df.columns else int(idx) + 1,
                "var":  py(r.get('VarName')),
                "label": py(r.get('VarLabel')),
                "ALL":                   py(r.get('ALL')),
                "ALL_bracket":           py(r.get('ALL_bracket')),
                "Exposure":              py(r.get('Exposure')),
                "Exposure_bracket":      py(r.get('Exposure_bracket')),
                "None_exposure":         py(r.get('None_exposure')),
                "None_exposure_bracket": py(r.get('None_exposure_bracket')),
                "ASMD":                  py(asmd.loc[r.name]),
            })

        return JsonResponse({
            "action": "table",
            "filters": f,
            "rows": rows
        })

class RateAndRatio(View):

    TABLE_NAME = "table3_rate&ratios"

    def val(self, v, t=float, digits=None, raw=False):
        if pd.isna(v) or v == "":
            return None if raw else "NA"

        v = t(v)

        if raw:
            return v

        if digits is not None and isinstance(v, float):
            return f"{v:.{digits}f}"

        return v

    # 共用：讀資料 + study_period filter
    def get_df(self, study_period):

        df = read_table(self.TABLE_NAME)

        if "study_period" in df.columns:
            df = df[df["study_period"].astype(str) == str(study_period)]

        return df

    # 共用：outcome dropdown
    def outcome_options(self, data):

        df = self.get_df(data.get("study_period"))

        df = (
            df[["VarName", "VarLabel"]]
            .dropna()
            .drop_duplicates("VarName")
            .sort_values("VarLabel")
        )

        outcomes = [
            {"value": r.VarName.strip(), "label": r.VarLabel.strip()}
            for r in df.itertuples()
        ]

        return JsonResponse(
            {"outcomes": outcomes},
            json_dumps_params={"ensure_ascii": False}
        )

    # 共用：analysis filter
    def filter_analysis(self, df, a):

        df = df[df["age_group"].astype(str) == str(a.get("age_group", "0"))]
        df = df[df["Sex"].astype(str) == str(a.get("Sex", "0"))]
        df = df[df["hx_ASCVD"].astype(str) == str(a.get("hx_ASCVD", "0"))]

        return df
    
    def estimator_options(self, data):
        """
        從資料表欄位自動偵測 estimator（XX / XX_low / XX_up）
        """

        df = self.get_df(data.get("study_period"))
        cols = set(df.columns)

        estimators = []

        for col in cols:
            if col.endswith("_low"):
                base = col[:-4]

                if base in cols and f"{base}_up" in cols:

                    # ⭐ 關鍵：排除 exposure / none_exposure
                    if base.startswith("exposure_") or base.startswith("none_exposure_"):
                        continue

                    estimators.append(base)

        estimators = sorted(set(estimators))

        return JsonResponse({
            "estimators": [
                {"value": e} for e in estimators
            ]
        })

@method_decorator(csrf_exempt, name='dispatch')
class EventRates(RateAndRatio):

    def post(self, request):

        try:
            data = json.loads(request.body)
        except:
            data = {}

        action = data.get("action")

        if action == "outcome_options":
            return self.outcome_options(data)

        if action == "table":
            return self.table(data)

        return JsonResponse({"error": "invalid action"}, status=400)

    def table(self, data):

        outcome = data.get("outcome")
        analyses = data.get("analyses", [])
        study_period = data.get("study_period")

        if not outcome:
            return JsonResponse({"error": "missing outcome"}, status=400)

        if not analyses:
            analyses = [{
                "label": "Main analysis (default)",
                "age_group": "0",
                "Sex": "0",
                "hx_ASCVD": "0"
            }]

        df = self.get_df(study_period)

        outcome_df = df[df["VarName"].astype(str).str.strip() == str(outcome).strip()]

        if outcome_df.empty:
            return JsonResponse({"sections": []})

        outcome_label = outcome_df.iloc[0]["VarLabel"]

        sections = []

        for a in analyses:

            sub = self.filter_analysis(outcome_df.copy(), a)

            if sub.empty:
                continue

            r = sub.iloc[0]

            exp_n = self.val(r["exposure_patient_number"], int, raw=True)
            non_n = self.val(r["none_exposure_patient_number"], int, raw=True)

            exp_event = self.val(r["exposure_event_n"], int, raw=True)
            non_event = self.val(r["none_exposure_event_n"], int, raw=True)

            exp_fu = self.val(r["exposure_fu_years"], float, 2)
            non_fu = self.val(r["none_exposure_fu_years"], float, 2)

            exp_ir = self.val(r["exposure_IR"], float, 2)
            exp_ir_low = self.val(r["exposure_IR_low"], float, 2)
            exp_ir_up = self.val(r["exposure_IR_up"], float, 2)

            non_ir = self.val(r["none_exposure_IR"], float, 2)
            non_ir_low = self.val(r["none_exposure_IR_low"], float, 2)
            non_ir_up = self.val(r["none_exposure_IR_up"], float, 2)

            total_n = (exp_n or 0) + (non_n or 0)

            exp_pct = round(exp_event / exp_n * 100, 2) if exp_n and exp_event else None
            non_pct = round(non_event / non_n * 100, 2) if non_n and non_event else None

            exp_event_text = (
                "NA" if exp_event is None else
                f"{exp_event:,} ({exp_pct:.2f}%)" if exp_pct else
                f"{exp_event:,} (NA)"
            )

            non_event_text = (
                "NA" if non_event is None else
                f"{non_event:,} ({non_pct:.2f}%)" if non_pct else
                f"{non_event:,} (NA)"
            )

            exp_ir_text = (
                "NA" if exp_ir == "NA" or exp_ir_low == "NA" or exp_ir_up == "NA"
                else f"{exp_ir} ({exp_ir_low}-{exp_ir_up})"
            )

            non_ir_text = (
                "NA" if non_ir == "NA" or non_ir_low == "NA" or non_ir_up == "NA"
                else f"{non_ir} ({non_ir_low}-{non_ir_up})"
            )

            rows = [
                {
                    "population": f"{a['label']} (N={total_n:,})",
                    "group": f"Very-high risk (N={(exp_n or 0):,})",
                    "event": exp_event_text,
                    "fu": exp_fu,
                    "ir": exp_ir_text
                },
                {
                    "population": "",
                    "group": f"High risk (N={(non_n or 0):,})",
                    "event": non_event_text,
                    "fu": non_fu,
                    "ir": non_ir_text
                }
            ]

            sections.append({
                "section": a["label"],
                "age_group": str(a.get("age_group", "0")),
                "Sex": str(a.get("Sex", "0")),
                "hx_ASCVD": str(a.get("hx_ASCVD", "0")),
                "rows": rows
            })

        return JsonResponse(
            {
                "outcome": outcome_label,
                "outcome_value": outcome,
                "sections": sections
            },
            json_dumps_params={"ensure_ascii": False}
        )
    
@method_decorator(csrf_exempt, name='dispatch')
class RiskEstimate(RateAndRatio):

    def post(self, request):

        try:
            data = json.loads(request.body)
        except:
            data = {}

        action = data.get("action")

        if action == "outcome_options":
            return self.outcome_options(data)
        
        if action == "estimator_options":
            return self.estimator_options(data)
        
        if action == "chart":
            return self.chart(data)

        return JsonResponse({"error": "invalid action"}, status=400)

    def chart(self, data):

        outcome = data.get("outcome")
        estimator = data.get("estimator", "HR")
        analyses = data.get("analyses", [])
        study_period = data.get("study_period")

        if not outcome:
            return JsonResponse({"error": "missing outcome"}, status=400)

        if not analyses:
            analyses = [{
                "label": "Main analysis (default)",
                "age_group": "0",
                "Sex": "0",
                "hx_ASCVD": "0"
            }]

        df = self.get_df(study_period)

        outcome_df = df[df["VarName"].astype(str).str.strip() == str(outcome).strip()]

        if outcome_df.empty:
            return JsonResponse({"points": []})

        outcome_label = outcome_df.iloc[0]["VarLabel"]

        # ✅ 直接用 estimator（最乾淨）
        col = str(estimator).strip()
        low = f"{col}_low"
        up = f"{col}_up"

        points = []

        for a in analyses:

            sub = self.filter_analysis(outcome_df.copy(), a)

            if sub.empty:
                continue

            r = sub.iloc[0]

            point = self.val(r.get(col), float, raw=True)
            low_v = self.val(r.get(low), float, raw=True)
            up_v = self.val(r.get(up), float, raw=True)

            exp_n = self.val(r.get("exposure_patient_number"), int, raw=True)
            non_n = self.val(r.get("none_exposure_patient_number"), int, raw=True)

            total_n = (exp_n or 0) + (non_n or 0)

            text = (
                f"{point:.2f} ({low_v:.2f}-{up_v:.2f})"
                if point is not None and low_v is not None and up_v is not None
                else "NA"
            )

            points.append({
                "analysis": a.get("label"),
                "age_group": a.get("age_group"),
                "Sex": a.get("Sex"),
                "hx_ASCVD": a.get("hx_ASCVD"),
                "n": total_n,
                "point": point,
                "low": low_v,
                "up": up_v,
                "text": text
            })
        print(json.dumps(points, indent=2, ensure_ascii=False))
        return JsonResponse(
            {
                "outcome": outcome_label,
                "outcome_value": outcome,
                "estimator": col,   # ⭐ 給前端用
                "ref_line": 1,
                "points": points
            },
            json_dumps_params={"ensure_ascii": False}
        )
