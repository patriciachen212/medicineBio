import json
import pandas as pd
import numpy as np
import pandas as pd
from django.shortcuts import render
from django.http import JsonResponse
from django.http import HttpResponse
from django.views.decorators.csrf import csrf_exempt
from django.db import connection

@csrf_exempt
def search(request):
    return render(request, "search.html")

# @csrf_exempt
# def test(request):
#     return render(request, "test.html")

def read_table(table_name):
    with connection.cursor() as cursor:
        cursor.execute(f'SELECT * FROM "data_0702"."{table_name}"')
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

# 到時候跟圓餅圖一起包成def studyCohort
@csrf_exempt
def get_flow_data(request):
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

def get_chart_data(request):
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
        match = df_info[df_info['VarName'] == var_name]['VarLabel']
        return match.values[0] if not match.empty else var_name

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
        print(json.dumps(bars_result, indent=2, ensure_ascii=False))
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
