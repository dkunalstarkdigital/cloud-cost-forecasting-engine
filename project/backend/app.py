import os
import warnings
warnings.filterwarnings('ignore')

os.environ['STAN_BACKEND'] = 'CMDSTANPY'
os.environ['PROPHET_BACKEND'] = 'CMDSTANPY'

import pandas as pd
import numpy as np
from flask import Flask, request, jsonify
from flask_cors import CORS

import db

try:
    from prophet import Prophet
    PROPHET_AVAILABLE = True
except ImportError:
    PROPHET_AVAILABLE = False

app = Flask(__name__)
CORS(app)

UPLOAD_FOLDER = "./uploads"
os.makedirs(UPLOAD_FOLDER, exist_ok=True)

db.init_db()


def parse_csv_quoted(filepath):
    """Parse CSV where each row is a quoted string containing comma-separated values."""
    try:
        df = pd.read_csv(filepath)
        # If the DataFrame has only one column and it contains commas, it's a quoted CSV
        if len(df.columns) == 1 and ',' in str(df.columns[0]):
            # Parse the header
            header = df.columns[0].split(',')
            # Parse each row
            rows = []
            for val in df.iloc[:, 0]:
                rows.append(str(val).split(','))
            df = pd.DataFrame(rows, columns=header)
        return df
    except Exception:
        return pd.read_csv(filepath, quoting=1)  # QUOTE_ALL


def detect_columns(df):
    """Detect date, cost, and region columns."""
    date_col = None
    cost_col = None
    region_col = None

    for col in df.columns:
        cl = col.lower().strip()
        if any(w in cl for w in ['date', 'month', 'time', 'period']):
            date_col = col
            break
    if date_col is None:
        for col in df.columns:
            try:
                pd.to_datetime(df[col].dropna().iloc[:5])
                date_col = col
                break
            except Exception:
                pass

    for col in df.columns:
        cl = col.lower().strip()
        if any(w in cl for w in ['cost', 'amount', 'spend', 'price', 'total', 'value', 'expense', 'charge']):
            cost_col = col
            break
    if cost_col is None:
        for col in df.columns:
            if col != date_col and pd.api.types.is_numeric_dtype(df[col]):
                cost_col = col
                break

    for col in df.columns:
        cl = col.lower().strip()
        if any(w in cl for w in ['region', 'zone', 'location', 'area', 'geo']):
            region_col = col
            break

    return date_col, cost_col, region_col


def clean_data_for_region(df, date_col, cost_col, region_filter=None, region_col=None):
    """Clean and aggregate data, optionally filtering by region."""
    df = df.copy()

    if region_filter and region_col and region_col in df.columns:
        df = df[df[region_col] == region_filter]

    df[date_col] = pd.to_datetime(df[date_col], errors='coerce')
    df[cost_col] = pd.to_numeric(df[cost_col], errors='coerce')
    df = df.dropna(subset=[date_col, cost_col])
    df = df.sort_values(date_col)

    df['ym'] = df[date_col].dt.to_period('M')
    monthly = df.groupby('ym')[cost_col].sum().reset_index()
    monthly['ds'] = monthly['ym'].dt.to_timestamp()
    monthly = monthly[['ds', cost_col]].rename(columns={cost_col: 'y'})
    monthly = monthly.sort_values('ds').reset_index(drop=True)

    if len(monthly) > 1:
        all_months = pd.date_range(start=monthly['ds'].min(), end=monthly['ds'].max(), freq='MS')
        full = pd.DataFrame({'ds': all_months})
        monthly = full.merge(monthly, on='ds', how='left')
        monthly['y'] = monthly['y'].interpolate().ffill().bfill()

    cap = monthly['y'].quantile(0.99)
    monthly['y'] = monthly['y'].clip(upper=cap)

    return monthly


def forecast_with_prophet(monthly_df, periods=24):
    model = Prophet(
        yearly_seasonality=True,
        weekly_seasonality=False,
        daily_seasonality=False,
        seasonality_mode='multiplicative',
        interval_width=0.95,
        changepoint_prior_scale=0.05
    )
    model.fit(monthly_df)
    future = model.make_future_dataframe(periods=periods, freq='MS')
    forecast = model.predict(future)

    hist = forecast[forecast['ds'] <= monthly_df['ds'].max()]
    y_true = monthly_df['y'].values
    y_pred = hist['yhat'].values[-len(y_true):]
    mape = np.mean(np.abs((y_true - y_pred) / (y_true + 1e-9))) * 100

    last_date = monthly_df['ds'].max()
    hist_part = forecast[forecast['ds'] <= last_date][['ds', 'yhat', 'yhat_lower', 'yhat_upper']].copy()
    future_part = forecast[forecast['ds'] > last_date][['ds', 'yhat', 'yhat_lower', 'yhat_upper']].copy()
    return hist_part, future_part, round(mape, 2)


def forecast_with_fallback(monthly_df, periods=24):
    from sklearn.linear_model import LinearRegression
    x = np.arange(len(monthly_df)).reshape(-1, 1)
    y = monthly_df['y'].values
    model = LinearRegression()
    model.fit(x, y)
    hist_pred = model.predict(x)
    residuals = y - hist_pred
    std = np.std(residuals)
    mape = np.mean(np.abs(residuals / (y + 1e-9))) * 100

    last_date = monthly_df['ds'].max()
    future_dates = pd.date_range(start=last_date + pd.DateOffset(months=1), periods=periods, freq='MS')
    future_x = np.arange(len(monthly_df), len(monthly_df) + periods).reshape(-1, 1)
    future_pred = model.predict(future_x)

    hist_part = pd.DataFrame({'ds': monthly_df['ds'], 'yhat': hist_pred,
                               'yhat_lower': hist_pred - 1.96 * std, 'yhat_upper': hist_pred + 1.96 * std})
    future_part = pd.DataFrame({'ds': future_dates, 'yhat': future_pred,
                                 'yhat_lower': future_pred - 1.96 * std, 'yhat_upper': future_pred + 1.96 * std})
    return hist_part, future_part, round(mape, 2)


def forecast_n_months(monthly_df, periods=24):
    if len(monthly_df) < 6:
        raise ValueError("Need at least 6 months of data")
    if PROPHET_AVAILABLE:
        try:
            return forecast_with_prophet(monthly_df, periods)
        except Exception as e:
            print(f"Prophet failed: {e}. Using fallback.")
            return forecast_with_fallback(monthly_df, periods)
    else:
        return forecast_with_fallback(monthly_df, periods)


def detect_anomalies(monthly_df):
    mean = monthly_df['y'].mean()
    std = monthly_df['y'].std()
    anomalies = []
    for _, row in monthly_df.iterrows():
        z = abs((row['y'] - mean) / (std + 1e-9))
        if z > 2:
            anomalies.append({'date': row['ds'].strftime('%Y-%m-%d'),
                               'cost': round(float(row['y']), 2), 'z_score': round(float(z), 2)})
    return anomalies


def compute_trend_data(monthly_df):
    df = monthly_df.copy()
    df['year'] = df['ds'].dt.year
    df['rolling_6m'] = df['y'].rolling(window=6, min_periods=1).mean()
    x = np.arange(len(df))
    slope, intercept = np.polyfit(x, df['y'].values, 1)
    df['trend_line'] = slope * x + intercept
    df['quarter'] = df['ds'].dt.to_period('Q')
    quarterly = df.groupby('quarter')['y'].sum().reset_index()
    quarterly['quarter_str'] = quarterly['quarter'].astype(str)
    yearly = df.groupby('year')['y'].sum().reset_index()
    yearly['yoy_growth'] = yearly['y'].pct_change() * 100

    trend_chart = [{'date': row['ds'].strftime('%Y-%m-%d'), 'actual': round(float(row['y']), 2),
                    'rolling_6m': round(float(row['rolling_6m']), 2), 'trend_line': round(float(row['trend_line']), 2)}
                   for _, row in df.iterrows()]
    yoy_chart = [{'year': int(row['year']), 'total': round(float(row['y']), 2),
                  'growth': round(float(row['yoy_growth']), 2) if not pd.isna(row['yoy_growth']) else None}
                 for _, row in yearly.iterrows()]
    quarterly_chart = [{'quarter': row['quarter_str'], 'cost': round(float(row['y']), 2)}
                       for _, row in quarterly.iterrows()]
    return trend_chart, yoy_chart, quarterly_chart


def generate_insights(monthly_df, future_part, anomalies, mape, periods):
    insights = []
    costs = monthly_df['y'].values
    dates = monthly_df['ds']

    insights.append({'agent': 'Data Cleaning Agent', 'type': 'info', 'title': 'Data Preparation Complete',
                     'text': f'Processed {len(monthly_df)} months of historical data spanning {dates.min().strftime("%b %Y")} to {dates.max().strftime("%b %Y")}. Missing months were interpolated linearly. Extreme outliers beyond the 99th percentile (${monthly_df["y"].quantile(0.99):,.0f}) were capped to prevent model distortion while preserving the underlying trend.'})

    x = np.arange(len(costs))
    slope, intercept = np.polyfit(x, costs, 1)
    growth = ((costs[-1] - costs[0]) / abs(costs[0])) * 100 if costs[0] != 0 else 0
    monthly_growth = ((costs[-1] / costs[0]) ** (1 / (len(costs) - 1)) - 1) * 100 if costs[0] != 0 and len(costs) > 1 else 0
    df_yearly = monthly_df.copy()
    df_yearly['year'] = df_yearly['ds'].dt.year
    yearly_totals = df_yearly.groupby('year')['y'].sum()
    yoy_change = yearly_totals.pct_change().iloc[-1] * 100 if len(yearly_totals) > 1 else 0

    if slope > 100:
        insights.append({'agent': 'Trend Analysis Agent', 'type': 'alert', 'title': 'Strong Upward Cost Trajectory',
                         'text': f'Cloud infrastructure spending shows a pronounced upward trend with a slope of {slope:.0f} per month. Total growth over the historical period is {growth:.1f}%. The CMGR is {monthly_growth:.2f}%. Year-over-year change: {yoy_change:.1f}%.'})
    elif slope < -100:
        insights.append({'agent': 'Trend Analysis Agent', 'type': 'success', 'title': 'Declining Cost Trajectory',
                         'text': f'Costs are declining at {abs(slope):.0f} per month, a total reduction of {abs(growth):.1f}%. CMGR: {monthly_growth:.2f}%. YoY change: {yoy_change:.1f}%.'})
    else:
        insights.append({'agent': 'Trend Analysis Agent', 'type': 'info', 'title': 'Moderate Trend',
                         'text': f'Spending shows moderate trend with monthly slope of {slope:.0f}. CMGR: {monthly_growth:.2f}%. Avg monthly spend: ${np.mean(costs):,.0f}. YoY change: {yoy_change:.1f}%.'})

    volatility = np.std(costs) / np.mean(costs)
    cv_label = 'High' if volatility > 0.3 else 'Moderate' if volatility > 0.15 else 'Low'
    insights.append({'agent': 'Trend Analysis Agent', 'type': 'warning' if volatility > 0.3 else 'info',
                     'title': f'{cv_label} Cost Volatility',
                     'text': f'Coefficient of variation: {volatility:.2f} ({cv_label.lower()} volatility). Std dev: ${np.std(costs):,.0f} around mean of ${np.mean(costs):,.0f}.'})

    if len(future_part) > 0:
        first_f = future_part.iloc[0]['yhat']
        last_f = future_part.iloc[-1]['yhat']
        f_growth = ((last_f - first_f) / abs(first_f)) * 100
        avg_forecast = future_part['yhat'].mean()
        insights.append({'agent': 'Forecasting Agent', 'type': 'info', 'title': f'{periods}-Month Forward Projection',
                         'text': f'Model projects avg monthly cost of ${avg_forecast:,.0f} over the next {periods} months. By month {periods}, estimated spend is ${last_f:,.0f} (95% CI: ${future_part.iloc[-1]["yhat_lower"]:,.0f} - ${future_part.iloc[-1]["yhat_upper"]:,.0f}). Trend: {"upward" if f_growth > 0 else "downward"} by {abs(f_growth):.1f}%.'})

    quality = 'excellent' if mape < 10 else 'good' if mape < 20 else 'moderate'
    insights.append({'agent': 'Forecasting Agent', 'type': 'info', 'title': 'Model Performance',
                     'text': f'Forecast accuracy is {quality} with MAPE of {mape}%. MAE approx ${np.mean(costs) * mape / 100:,.0f}.'})

    if anomalies:
        anomaly_dates = [a['date'] for a in anomalies[:3]]
        insights.append({'agent': 'Anomaly Detection Agent', 'type': 'alert', 'title': f'{len(anomalies)} Anomalies Detected',
                         'text': f'{len(anomalies)} months exceeded 2σ from mean. Notable dates: {", ".join(anomaly_dates)}{"…" if len(anomalies) > 3 else ""}. Investigate in your cloud cost console.'})
    else:
        insights.append({'agent': 'Anomaly Detection Agent', 'type': 'success', 'title': 'No Significant Anomalies',
                         'text': 'All months fall within 2 standard deviations — consistent, predictable usage.'})

    risk_score = min(100, int(len(anomalies) * 12 + (volatility * 80) + max(0, monthly_growth) * 2))
    risk_level = 'High' if risk_score > 70 else 'Moderate' if risk_score > 40 else 'Low'
    insights.append({'agent': 'Business Analyst Agent', 'type': 'alert' if risk_score > 70 else 'warning' if risk_score > 40 else 'success',
                     'title': f'{risk_level} Budget Risk — Score {risk_score}/100',
                     'text': f'Risk Score: {risk_score}/100. {"Implement monthly budget alerts and conduct quarterly reserved instance reviews." if risk_score > 40 else "Cloud spending is well-controlled. Continue current practices."}'})

    return insights, risk_score


def build_forecast_chart(actuals, hist_f, future_f):
    chart = []
    for _, row in actuals.iterrows():
        chart.append({'date': row['ds'].strftime('%Y-%m-%d'), 'actual': round(float(row['y']), 2),
                      'forecast': None, 'lower': None, 'upper': None})
    if len(hist_f) > 0:
        chart[-1]['forecast'] = round(float(hist_f.iloc[-1]['yhat']), 2)
        chart[-1]['lower'] = round(float(hist_f.iloc[-1]['yhat_lower']), 2)
        chart[-1]['upper'] = round(float(hist_f.iloc[-1]['yhat_upper']), 2)
    for _, row in future_f.iterrows():
        chart.append({'date': row['ds'].strftime('%Y-%m-%d'), 'actual': None,
                      'forecast': round(float(row['yhat']), 2),
                      'lower': round(float(row['yhat_lower']), 2),
                      'upper': round(float(row['yhat_upper']), 2)})
    return chart


@app.route('/api/upload', methods=['POST'])
def upload():
    if 'file' not in request.files:
        return jsonify({'error': 'No file provided'}), 400
    file = request.files['file']
    if file.filename == '':
        return jsonify({'error': 'Empty filename'}), 400

    try:
        periods = int(request.args.get('periods', 24))
        periods = max(1, min(periods, 60))
    except Exception:
        periods = 24

    filepath = os.path.join(UPLOAD_FOLDER, file.filename)
    file.save(filepath)

    try:
        if filepath.endswith('.csv'):
            df = parse_csv_quoted(filepath)
        elif filepath.endswith(('.xlsx', '.xls')):
            df = pd.read_excel(filepath)
        else:
            return jsonify({'error': 'Use CSV or Excel'}), 400

        # Strip whitespace from column names
        df.columns = [c.strip() for c in df.columns]

        date_col, cost_col, region_col = detect_columns(df)
        if date_col is None or cost_col is None:
            return jsonify({'error': f'Could not detect date/cost columns. Found: {list(df.columns)}'}), 400

        # Detect regions
        regions = []
        if region_col and region_col in df.columns:
            regions = sorted(df[region_col].dropna().unique().tolist())

        # --- GLOBAL (all regions combined) ---
        monthly_all = clean_data_for_region(df, date_col, cost_col)
        hist_f, future_f, mape = forecast_n_months(monthly_all, periods)
        anomalies = detect_anomalies(monthly_all)
        trend_chart, yoy_chart, quarterly_chart = compute_trend_data(monthly_all)
        insights, risk = generate_insights(monthly_all, future_f, anomalies, mape, periods)
        global_chart = build_forecast_chart(monthly_all, hist_f, future_f)

        # --- PER-REGION ---
        region_forecasts = {}
        region_metrics = {}

        for region in regions:
            try:
                monthly_r = clean_data_for_region(df, date_col, cost_col, region_filter=region, region_col=region_col)
                if len(monthly_r) < 6:
                    continue
                hist_r, future_r, mape_r = forecast_n_months(monthly_r, periods)
                region_forecasts[region] = build_forecast_chart(monthly_r, hist_r, future_r)
                region_metrics[region] = {
                    'mape': mape_r,
                    'avg_cost': round(float(monthly_r['y'].mean()), 2),
                    'total_months': len(monthly_r),
                    'last_actual': round(float(monthly_r['y'].iloc[-1]), 2),
                    'forecast_end_value': round(float(future_r.iloc[-1]['yhat']), 2) if len(future_r) > 0 else None
                }
            except Exception as e:
                print(f"Region {region} failed: {e}")

        # Build combined region chart for multi-line view
        combined_region_chart = {}
        for region, chart_data in region_forecasts.items():
            for point in chart_data:
                d = point['date']
                if d not in combined_region_chart:
                    combined_region_chart[d] = {'date': d}
                key_actual = f"{region}_actual"
                key_forecast = f"{region}_forecast"
                if point['actual'] is not None:
                    combined_region_chart[d][key_actual] = point['actual']
                if point['forecast'] is not None:
                    combined_region_chart[d][key_forecast] = point['forecast']

        combined_list = sorted(combined_region_chart.values(), key=lambda x: x['date'])

        result = {
            'success': True,
            'chart': global_chart,
            'trend_chart': trend_chart,
            'yoy_chart': yoy_chart,
            'quarterly_chart': quarterly_chart,
            'insights': insights,
            'anomalies': anomalies,
            'regions': regions,
            'region_forecasts': region_forecasts,
            'region_metrics': region_metrics,
            'combined_region_chart': combined_list,
            'metrics': {
                'mape': mape,
                'avg_cost': round(float(monthly_all['y'].mean()), 2),
                'total_months': len(monthly_all),
                'forecast_months': periods,
                'risk_score': risk,
                'forecast_start': future_f.iloc[0]['ds'].strftime('%Y-%m-%d') if len(future_f) > 0 else None,
                'forecast_end': future_f.iloc[-1]['ds'].strftime('%Y-%m-%d') if len(future_f) > 0 else None
            }
        }

        try:
            run_id = db.save_run(file.filename, periods, result)
            result['run_id'] = run_id
        except Exception as e:
            # DB failure should never break the user-facing forecast response
            print(f"Failed to persist run to database: {e}")

        return jsonify(result)

    except Exception as e:
        import traceback
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500


@app.route('/api/history', methods=['GET'])
def history():
    try:
        limit = int(request.args.get('limit', 50))
    except Exception:
        limit = 50
    return jsonify({'success': True, 'runs': db.list_runs(limit=limit)})


@app.route('/api/history/<int:run_id>', methods=['GET'])
def history_detail(run_id):
    result = db.get_run(run_id)
    if result is None:
        return jsonify({'error': 'Run not found'}), 404
    return jsonify(result)


@app.route('/api/history/<int:run_id>', methods=['DELETE'])
def history_delete(run_id):
    ok = db.delete_run(run_id)
    if not ok:
        return jsonify({'error': 'Run not found'}), 404
    return jsonify({'success': True})


@app.route('/api/health', methods=['GET'])
def health():
    try:
        db.list_runs(limit=1)
        db_ok = True
    except Exception:
        db_ok = False
    return jsonify({'status': 'ok', 'prophet': PROPHET_AVAILABLE, 'database': db_ok})


if __name__ == '__main__':
    app.run(host='0.0.0.0', port=5000, debug=True)
