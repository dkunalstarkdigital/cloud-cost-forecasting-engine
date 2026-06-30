import React, { useState, useEffect, useRef } from 'react'
import axios from 'axios'
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  Area, AreaChart, Legend, BarChart, Bar, ReferenceLine
} from 'recharts'

const API = 'http://localhost:5000'
const PERIOD_OPTIONS = [1, 3, 6, 8, 10, 12, 18, 24]
const PROVIDER_OPTIONS = [
  { id: 'aws', label: 'AWS', icon: '🟧' },
  { id: 'gcp', label: 'GCP', icon: '🔵' },
  { id: 'azure', label: 'Azure', icon: '🔷' },
]

// Region color palette - distinct, accessible colors
const REGION_COLORS = {
  primary: ['#6366f1', '#f59e0b', '#10b981', '#f43f5e', '#06b6d4', '#8b5cf6'],
  actual: ['#818cf8', '#fbbf24', '#34d399', '#fb7185', '#22d3ee', '#a78bfa'],
  forecast: ['#4f46e5', '#d97706', '#059669', '#e11d48', '#0891b2', '#7c3aed'],
}

const getRegionColors = (regions) => {
  const map = {}
  regions.forEach((r, i) => {
    const idx = i % REGION_COLORS.primary.length
    map[r] = {
      primary: REGION_COLORS.primary[idx],
      actual: REGION_COLORS.actual[idx],
      forecast: REGION_COLORS.forecast[idx],
    }
  })
  return map
}

const fmt = (v) => {
  if (v === null || v === undefined || isNaN(v)) return ''
  const n = Number(v)
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}k`
  return `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`
}

const fmtFull = (v) => {
  if (v === null || v === undefined || isNaN(v)) return ''
  return '$' + Number(v).toLocaleString('en-US', { maximumFractionDigits: 0 })
}

// ─── TOOLTIP ────────────────────────────────────────────────────────────────
const CustomTooltip = ({ active, payload, label }) => {
  if (!active || !payload || !Array.isArray(payload)) return null
  const valid = payload.filter(p => p?.value !== null && p?.value !== undefined && !isNaN(p.value))
  if (!valid.length) return null
  return (
    <div style={{
      background: '#111827', border: '1px solid #1f2937', padding: '12px 16px',
      borderRadius: '10px', fontSize: '12px', boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
      backdropFilter: 'blur(8px)'
    }}>
      <div style={{ color: '#9ca3af', marginBottom: '8px', fontWeight: 600, fontSize: '11px', letterSpacing: '0.05em' }}>
        {label}
      </div>
      {valid.map((p, i) => (
        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '5px' }}>
          <span style={{ width: '10px', height: '10px', borderRadius: '3px', background: p.color, flexShrink: 0 }} />
          <span style={{ color: '#d1d5db', fontSize: '11px' }}>{p.name}:</span>
          <strong style={{ color: '#f9fafb', fontSize: '12px' }}>{fmtFull(p.value)}</strong>
        </div>
      ))}
    </div>
  )
}

// ─── METRIC CARD ────────────────────────────────────────────────────────────
const MetricCard = ({ label, value, sub, color, icon }) => (
  <div style={{
    background: 'linear-gradient(145deg, #111827, #0d1117)',
    border: '1px solid #1f2937', borderRadius: '14px', padding: '20px 22px',
    position: 'relative', overflow: 'hidden', transition: 'transform 0.2s, box-shadow 0.2s',
    cursor: 'default'
  }}
    onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-3px)'; e.currentTarget.style.boxShadow = `0 8px 32px ${color}22` }}
    onMouseLeave={e => { e.currentTarget.style.transform = 'translateY(0)'; e.currentTarget.style.boxShadow = 'none' }}
  >
    <div style={{
      position: 'absolute', top: '-20px', right: '-20px', width: '80px', height: '80px',
      borderRadius: '50%', background: `${color}15`, pointerEvents: 'none'
    }} />
    <div style={{ fontSize: '11px', color: '#6b7280', textTransform: 'uppercase', letterSpacing: '0.08em', fontWeight: 600, marginBottom: '10px' }}>
      {icon && <span style={{ marginRight: '6px' }}>{icon}</span>}{label}
    </div>
    <div style={{ fontSize: '26px', fontWeight: 800, color, marginBottom: '4px', letterSpacing: '-0.02em' }}>{value}</div>
    <div style={{ fontSize: '11px', color: '#6b7280' }}>{sub}</div>
    <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: '3px', background: `linear-gradient(90deg, ${color}, transparent)`, borderRadius: '0 0 14px 14px' }} />
  </div>
)

// ─── SECTION HEADER ─────────────────────────────────────────────────────────
const SectionHeader = ({ title, subtitle, badge }) => (
  <div style={{ marginBottom: '18px' }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
      <h3 style={{ fontSize: '15px', fontWeight: 700, color: '#f9fafb', margin: 0 }}>{title}</h3>
      {badge && (
        <span style={{ fontSize: '10px', fontWeight: 700, padding: '2px 8px', borderRadius: '20px', background: 'rgba(99,102,241,0.2)', color: '#818cf8', letterSpacing: '0.05em', textTransform: 'uppercase' }}>
          {badge}
        </span>
      )}
    </div>
    {subtitle && <p style={{ fontSize: '12px', color: '#6b7280', margin: '4px 0 0 0' }}>{subtitle}</p>}
  </div>
)

// ─── CHART CARD ─────────────────────────────────────────────────────────────
const ChartCard = ({ children, style }) => (
  <div style={{
    background: 'linear-gradient(145deg, #111827, #0d1117)',
    border: '1px solid #1f2937', borderRadius: '14px', padding: '24px',
    marginBottom: '20px', ...style
  }}>
    {children}
  </div>
)

// ─── REGION BADGE ───────────────────────────────────────────────────────────
const RegionBadge = ({ region, color, metric, isSelected, onClick }) => (
  <div onClick={onClick} style={{
    background: isSelected ? `${color}20` : '#111827',
    border: `1px solid ${isSelected ? color : '#1f2937'}`,
    borderRadius: '10px', padding: '12px 16px', cursor: 'pointer',
    transition: 'all 0.2s', flex: '1', minWidth: '140px'
  }}
    onMouseEnter={e => { if (!isSelected) { e.currentTarget.style.borderColor = `${color}60`; e.currentTarget.style.background = `${color}10` } }}
    onMouseLeave={e => { if (!isSelected) { e.currentTarget.style.borderColor = '#1f2937'; e.currentTarget.style.background = '#111827' } }}
  >
    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
      <span style={{ width: '10px', height: '10px', borderRadius: '3px', background: color, flexShrink: 0 }} />
      <span style={{ fontSize: '11px', fontWeight: 700, color: isSelected ? color : '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{region}</span>
    </div>
    {metric && (
      <>
        <div style={{ fontSize: '16px', fontWeight: 700, color: isSelected ? color : '#e5e7eb' }}>{fmt(metric.avg_cost)}</div>
        <div style={{ fontSize: '10px', color: '#6b7280', marginTop: '2px' }}>avg/month</div>
      </>
    )}
  </div>
)

// ─── INSIGHT CARD ───────────────────────────────────────────────────────────
const agentColors = {
  'Data Cleaning Agent': '#8b5cf6',
  'Trend Analysis Agent': '#f59e0b',
  'Forecasting Agent': '#6366f1',
  'Anomaly Detection Agent': '#ef4444',
  'Business Analyst Agent': '#10b981'
}
const agentIcons = {
  'Data Cleaning Agent': '🧹',
  'Trend Analysis Agent': '📈',
  'Forecasting Agent': '🔮',
  'Anomaly Detection Agent': '🚨',
  'Business Analyst Agent': '💼'
}
const typeStyles = {
  alert: { border: '#ef4444', bg: 'rgba(239,68,68,0.07)', title: '#f87171' },
  warning: { border: '#f59e0b', bg: 'rgba(245,158,11,0.07)', title: '#fbbf24' },
  success: { border: '#10b981', bg: 'rgba(16,185,129,0.07)', title: '#34d399' },
  info: { border: '#6366f1', bg: 'rgba(99,102,241,0.07)', title: '#818cf8' }
}

const InsightCard = ({ insight }) => {
  const c = typeStyles[insight?.type] || typeStyles.info
  const ac = agentColors[insight?.agent] || '#6b7280'
  const icon = agentIcons[insight?.agent] || '🤖'
  return (
    <div style={{
      background: '#0d1117', border: '1px solid #1f2937', borderLeft: `3px solid ${c.border}`,
      borderRadius: '0 12px 12px 0', padding: '16px 20px', marginBottom: '10px',
      transition: 'all 0.2s'
    }}
      onMouseEnter={e => { e.currentTarget.style.background = c.bg; e.currentTarget.style.borderColor = `${c.border}60` }}
      onMouseLeave={e => { e.currentTarget.style.background = '#0d1117'; e.currentTarget.style.borderColor = '#1f2937' }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px', flexWrap: 'wrap' }}>
        <span style={{ fontSize: '14px' }}>{icon}</span>
        <span style={{ fontSize: '10px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', padding: '3px 10px', borderRadius: '20px', background: `${ac}22`, color: ac }}>
          {insight?.agent}
        </span>
        <span style={{ fontSize: '13px', fontWeight: 700, color: c.title }}>{insight?.title}</span>
      </div>
      <p style={{ fontSize: '13px', color: '#9ca3af', lineHeight: 1.7, margin: 0 }}>{insight?.text}</p>
    </div>
  )
}

// ─── MAIN APP ────────────────────────────────────────────────────────────────
function App() {
  const [status, setStatus] = useState('checking')
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [fileName, setFileName] = useState('')
  const [forecastPeriod, setForecastPeriod] = useState(24)
  const [selectedAgent, setSelectedAgent] = useState('all')
  const [selectedRegion, setSelectedRegion] = useState('all')
  const [activeTab, setActiveTab] = useState('overview')
  const [isDragging, setIsDragging] = useState(false)
  const [currentFile, setCurrentFile] = useState(null)
  const [selectedProvider, setSelectedProvider] = useState('aws')
  const [uploadedProvider, setUploadedProvider] = useState(null)
  const fileInputRef = useRef(null)

  useEffect(() => {
    axios.get(`${API}/api/health`, { timeout: 3000 })
      .then(() => setStatus('online'))
      .catch(() => setStatus('offline'))
  }, [])

  const doUpload = async (file, periodOverride) => {
    if (!file) return
    const periodToUse = periodOverride ?? forecastPeriod
    setCurrentFile(file)
    setFileName(file.name)
    setLoading(true)
    setError(null)
    setData(null)
    setUploadedProvider(null)
    setActiveTab('overview')
    setSelectedRegion('all')
    const form = new FormData()
    form.append('file', file)
    try {
      const res = await axios.post(`${API}/api/upload?periods=${periodToUse}`, form, { timeout: 120000 })
      if (res.data?.success) {
        setData(res.data)
        setUploadedProvider(selectedProvider)
      }
      else setError('Invalid response from server')
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Upload failed.')
    }
    setLoading(false)
  }

  const handleUpload = (e) => { doUpload(e.target.files?.[0]); if (e.target) e.target.value = '' }
  const handleDrop = (e) => {
    e.preventDefault(); setIsDragging(false)
    doUpload(e.dataTransfer.files?.[0])
  }

  const handlePeriodChange = (p) => {
    setForecastPeriod(p)
    if (currentFile) doUpload(currentFile, p)
  }

  const handleProviderChange = (providerId) => {
    if (uploadedProvider && providerId !== uploadedProvider) {
      const uploadedLabel = PROVIDER_OPTIONS.find(p => p.id === uploadedProvider)?.label
      const selectedLabel = PROVIDER_OPTIONS.find(p => p.id === providerId)?.label
      setError(`Provider mismatch: this dataset was uploaded as ${uploadedLabel} billing data. ${selectedLabel} is not supported for this dataset.`)
      return
    }
    setSelectedProvider(providerId)
  }

  const regionColorMap = data?.regions ? getRegionColors(data.regions) : {}
  const agents = data?.insights ? [...new Set(data.insights.map(i => i.agent))] : []
  const filteredInsights = data?.insights
    ? (selectedAgent === 'all' ? data.insights : data.insights.filter(i => i.agent === selectedAgent))
    : []

  // Build region chart data for selected region
  const regionChartData = selectedRegion !== 'all' && data?.region_forecasts?.[selectedRegion]
    ? data.region_forecasts[selectedRegion]
    : data?.chart || []

  const tabs = [
    { id: 'overview', label: 'Overview', icon: '◎' },
    { id: 'forecast', label: 'Forecast', icon: '◈' },
    { id: 'regions', label: 'By Region', icon: '◉' },
    { id: 'trends', label: 'Trends', icon: '◇' },
    { id: 'insights', label: 'AI Insights', icon: '◆' },
    { id: 'anomalies', label: 'Anomalies', icon: '◬' },
  ]

  const riskColor = (score) => score > 70 ? '#ef4444' : score > 40 ? '#f59e0b' : '#10b981'
  const riskLabel = (score) => score > 70 ? 'High Risk' : score > 40 ? 'Moderate' : 'Low Risk'

  return (
    <div style={{ minHeight: '100vh', background: '#0a0d14', fontFamily: "'Inter', -apple-system, sans-serif", color: '#e5e7eb' }}>

      {/* ── TOP NAV ── */}
      <nav style={{
        background: 'rgba(13,17,23,0.95)', borderBottom: '1px solid #1f2937',
        padding: '0 32px', display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        height: '60px', position: 'sticky', top: 0, zIndex: 100, backdropFilter: 'blur(12px)'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <div style={{
            width: '32px', height: '32px', borderRadius: '8px',
            background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: '16px', flexShrink: 0
          }}>☁</div>
          <div>
            <div style={{ fontSize: '15px', fontWeight: 700, color: '#f9fafb', letterSpacing: '-0.02em' }}>
              Cloud Cost Forecasting Engine
            </div>
            <div style={{ fontSize: '11px', color: '#4b5563', marginTop: '1px' }}>
              Multi-Agent AI · Prophet Forecasting · Region Intelligence
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          {data && (
            <span style={{ fontSize: '11px', color: '#6b7280', background: '#111827', padding: '4px 10px', borderRadius: '6px', border: '1px solid #1f2937' }}>
              📄 {fileName}
            </span>
          )}
          {data && (
            <span style={{ fontSize: '11px', color: '#818cf8', background: '#111827', padding: '4px 10px', borderRadius: '6px', border: '1px solid #1f2937' }}>
              {PROVIDER_OPTIONS.find(p => p.id === selectedProvider)?.icon} {PROVIDER_OPTIONS.find(p => p.id === selectedProvider)?.label}
            </span>
          )}
          <div style={{
            display: 'flex', alignItems: 'center', gap: '7px',
            padding: '6px 14px', borderRadius: '20px', fontSize: '12px', fontWeight: 600,
            background: status === 'online' ? 'rgba(16,185,129,0.1)' : 'rgba(239,68,68,0.1)',
            color: status === 'online' ? '#34d399' : '#f87171',
            border: `1px solid ${status === 'online' ? 'rgba(16,185,129,0.3)' : 'rgba(239,68,68,0.3)'}`
          }}>
            <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: 'currentColor', animation: status === 'online' ? 'pulse 2s infinite' : 'none' }} />
            {status === 'online' ? 'Connected' : 'Offline'}
          </div>
        </div>
      </nav>

      <div style={{ maxWidth: '1280px', margin: '0 auto', padding: '28px 32px' }}>

        {/* ── UPLOAD PANEL ── */}
        <div style={{
          background: 'linear-gradient(145deg, #111827, #0d1117)',
          border: '1px solid #1f2937', borderRadius: '16px', padding: '28px', marginBottom: '24px'
        }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '24px', flexWrap: 'wrap' }}>

            {/* Drop Zone */}
            <div style={{ flex: '1 1 360px' }}>
              <div
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => { e.preventDefault(); setIsDragging(true) }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                style={{
                  border: `2px dashed ${isDragging ? '#6366f1' : '#1f2937'}`,
                  borderRadius: '12px', padding: '32px 24px', textAlign: 'center',
                  cursor: 'pointer', transition: 'all 0.2s',
                  background: isDragging ? 'rgba(99,102,241,0.07)' : 'rgba(0,0,0,0.2)'
                }}
                onMouseEnter={e => { if (!isDragging) { e.currentTarget.style.borderColor = '#374151'; e.currentTarget.style.background = 'rgba(99,102,241,0.04)' } }}
                onMouseLeave={e => { if (!isDragging) { e.currentTarget.style.borderColor = '#1f2937'; e.currentTarget.style.background = 'rgba(0,0,0,0.2)' } }}
              >
                <div style={{ fontSize: '36px', marginBottom: '10px' }}>📂</div>
                <div style={{ fontSize: '14px', fontWeight: 600, color: '#d1d5db', marginBottom: '4px' }}>
                  Drop your cloud cost file here
                </div>
                <div style={{ fontSize: '12px', color: '#4b5563' }}>
                  CSV or Excel · Auto-detects date, cost & region columns
                </div>
                <input ref={fileInputRef} type="file" accept=".csv,.xlsx,.xls" onChange={handleUpload} style={{ display: 'none' }} />
              </div>
            </div>

            {/* Provider Selector */}
            <div style={{ flex: '0 1 220px' }}>
              <div style={{ fontSize: '12px', color: '#6b7280', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '12px' }}>
                Cloud Provider
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                {PROVIDER_OPTIONS.map(p => (
                  <button key={p.id} onClick={() => handleProviderChange(p.id)} style={{
                    padding: '7px 14px', borderRadius: '8px',
                    border: `1px solid ${selectedProvider === p.id ? '#6366f1' : '#1f2937'}`,
                    background: selectedProvider === p.id ? 'rgba(99,102,241,0.2)' : 'transparent',
                    color: selectedProvider === p.id ? '#818cf8' : '#6b7280',
                    fontSize: '12px', fontWeight: 700, cursor: 'pointer',
                    transition: 'all 0.15s', display: 'flex', alignItems: 'center', gap: '6px'
                  }}>{p.icon} {p.label}</button>
                ))}
              </div>
              <div style={{ fontSize: '11px', color: '#374151', marginTop: '10px' }}>
                Billing source: <strong style={{ color: '#6366f1' }}>{PROVIDER_OPTIONS.find(p => p.id === selectedProvider)?.label}</strong>
              </div>
            </div>

            {/* Period Selector */}
            <div style={{ flex: '0 1 280px' }}>
              <div style={{ fontSize: '12px', color: '#6b7280', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '12px' }}>
                Forecast Horizon
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                {PERIOD_OPTIONS.map(p => (
                  <button key={p} onClick={() => handlePeriodChange(p)} disabled={loading} style={{
                    padding: '7px 14px', borderRadius: '8px',
                    border: `1px solid ${forecastPeriod === p ? '#6366f1' : '#1f2937'}`,
                    background: forecastPeriod === p ? 'rgba(99,102,241,0.2)' : 'transparent',
                    color: forecastPeriod === p ? '#818cf8' : '#6b7280',
                    fontSize: '12px', fontWeight: 700, cursor: loading ? 'not-allowed' : 'pointer',
                    transition: 'all 0.15s'
                  }}>{p}M</button>
                ))}
              </div>
              <div style={{ fontSize: '11px', color: '#374151', marginTop: '10px' }}>
                Selected: <strong style={{ color: '#6366f1' }}>{forecastPeriod} months</strong> forward projection
              </div>
            </div>

          </div>

          {/* Error */}
          {error && (
            <div style={{ marginTop: '16px', background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', color: '#f87171', padding: '12px 16px', borderRadius: '10px', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '10px' }}>
              ⚠️ {error}
            </div>
          )}
        </div>

        {/* ── LOADING ── */}
        {loading && (
          <div style={{ textAlign: 'center', padding: '80px 32px' }}>
            <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: '20px' }}>
              <div style={{ position: 'relative', width: '56px', height: '56px' }}>
                <div style={{ position: 'absolute', inset: 0, border: '3px solid #1f2937', borderTopColor: '#6366f1', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
                <div style={{ position: 'absolute', inset: '8px', border: '2px solid #1f2937', borderTopColor: '#8b5cf6', borderRadius: '50%', animation: 'spin 1.2s linear infinite reverse' }} />
              </div>
              <div>
                <div style={{ fontSize: '15px', fontWeight: 600, color: '#d1d5db', marginBottom: '6px' }}>Running AI Pipeline...</div>
                <div style={{ fontSize: '12px', color: '#4b5563' }}>Clean → Trend Analysis → Forecast → Anomaly Detection → Business Analysis</div>
              </div>
            </div>
          </div>
        )}

        {/* ── RESULTS ── */}
        {data?.success && (
          <>
            {/* KPI Cards */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '14px', marginBottom: '24px' }}>
              <MetricCard icon="💰" label="Avg Monthly Cost" value={fmt(data.metrics?.avg_cost)} sub="Historical average" color="#6366f1" />
              <MetricCard icon="🎯" label="MAPE Accuracy" value={`${data.metrics?.mape ?? 0}%`} sub="Forecast error rate" color="#06b6d4" />
              <MetricCard icon="📅" label="Forecast Period" value={`${data.metrics?.forecast_months ?? 24}mo`} sub={`Ends ${data.metrics?.forecast_end?.slice(0, 7) ?? '—'}`} color="#8b5cf6" />
              <MetricCard icon="📊" label="Data Span" value={`${data.metrics?.total_months ?? 0}mo`} sub="Historical records" color="#f59e0b" />
              <MetricCard icon="⚡" label="Regions" value={data.regions?.length || 1} sub="Geographic segments" color="#10b981" />
              <MetricCard
                icon={data.metrics?.risk_score > 60 ? '🔴' : data.metrics?.risk_score > 30 ? '🟡' : '🟢'}
                label="Risk Score"
                value={`${data.metrics?.risk_score ?? 0}/100`}
                sub={riskLabel(data.metrics?.risk_score ?? 0)}
                color={riskColor(data.metrics?.risk_score ?? 0)}
              />
            </div>

            {/* Tab Bar */}
            <div style={{ display: 'flex', gap: '4px', marginBottom: '20px', background: '#0d1117', border: '1px solid #1f2937', borderRadius: '12px', padding: '6px' }}>
              {tabs.map(tab => (
                <button key={tab.id} onClick={() => setActiveTab(tab.id)} style={{
                  flex: 1, padding: '8px 12px', borderRadius: '8px', border: 'none',
                  background: activeTab === tab.id ? 'linear-gradient(135deg, #6366f1, #8b5cf6)' : 'transparent',
                  color: activeTab === tab.id ? '#fff' : '#6b7280',
                  fontSize: '12px', fontWeight: 600, cursor: 'pointer', transition: 'all 0.2s',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px'
                }}>
                  <span>{tab.icon}</span>
                  <span>{tab.label}</span>
                </button>
              ))}
            </div>

            {/* ── OVERVIEW TAB ── */}
            {activeTab === 'overview' && (
              <>
                <ChartCard>
                  <SectionHeader title="Historical Trend Analysis" subtitle="Actual spend · 6-month rolling avg · Linear trend line" />
                  <ResponsiveContainer width="100%" height={300}>
                    <LineChart data={data.trend_chart} margin={{ top: 5, right: 20, left: 10, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1f2937" />
                      <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#6b7280' }} tickFormatter={v => v.slice(0, 7)} axisLine={{ stroke: '#374151' }} tickLine={false} />
                      <YAxis tick={{ fontSize: 10, fill: '#6b7280' }} tickFormatter={v => fmt(v)} axisLine={false} tickLine={false} />
                      <Tooltip content={<CustomTooltip />} />
                      <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '12px' }} iconType="plainline" />
                      <Line type="monotone" dataKey="actual" stroke="#34d399" strokeWidth={2} dot={{ r: 2, fill: '#34d399', strokeWidth: 0 }} name="Actual" />
                      <Line type="monotone" dataKey="rolling_6m" stroke="#fbbf24" strokeWidth={2} dot={false} name="6M Rolling Avg" />
                      <Line type="monotone" dataKey="trend_line" stroke="#f87171" strokeWidth={2} strokeDasharray="5 4" dot={false} name="Trend Line" />
                    </LineChart>
                  </ResponsiveContainer>
                </ChartCard>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                  {/* YoY */}
                  <ChartCard style={{ marginBottom: 0 }}>
                    <SectionHeader title="Year-over-Year Spend" subtitle="Total annual cloud cost" />
                    <ResponsiveContainer width="100%" height={220}>
                      <BarChart data={data.yoy_chart} margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#1f2937" vertical={false} />
                        <XAxis dataKey="year" tick={{ fontSize: 10, fill: '#6b7280' }} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fontSize: 10, fill: '#6b7280' }} tickFormatter={v => fmt(v)} axisLine={false} tickLine={false} />
                        <Tooltip content={<CustomTooltip />} />
                        <Bar dataKey="total" fill="#6366f1" radius={[6, 6, 0, 0]} name="Annual Spend" />
                      </BarChart>
                    </ResponsiveContainer>
                  </ChartCard>

                  {/* Quarterly */}
                  <ChartCard style={{ marginBottom: 0 }}>
                    <SectionHeader title="Quarterly Breakdown" subtitle="Cost aggregated per quarter" />
                    <ResponsiveContainer width="100%" height={220}>
                      <BarChart data={data.quarterly_chart} margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#1f2937" vertical={false} />
                        <XAxis dataKey="quarter" tick={{ fontSize: 9, fill: '#6b7280' }} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fontSize: 10, fill: '#6b7280' }} tickFormatter={v => fmt(v)} axisLine={false} tickLine={false} />
                        <Tooltip content={<CustomTooltip />} />
                        <Bar dataKey="cost" fill="#8b5cf6" radius={[6, 6, 0, 0]} name="Quarterly Spend" />
                      </BarChart>
                    </ResponsiveContainer>
                  </ChartCard>
                </div>
              </>
            )}

            {/* ── FORECAST TAB ── */}
            {activeTab === 'forecast' && (
              <ChartCard>
                <SectionHeader
                  title={`${data.metrics?.forecast_months ?? 24}-Month Cost Forecast`}
                  subtitle="Historical actuals + projected spend with 95% confidence interval"
                  badge="AI Prophet"
                />
                <ResponsiveContainer width="100%" height={420}>
                  <AreaChart data={regionChartData} margin={{ top: 5, right: 20, left: 10, bottom: 5 }}>
                    <defs>
                      <linearGradient id="confGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#6366f1" stopOpacity={0.2} />
                        <stop offset="100%" stopColor="#6366f1" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1f2937" />
                    <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#6b7280' }} tickFormatter={v => v ? v.slice(0, 7) : ''} axisLine={{ stroke: '#374151' }} tickLine={false} />
                    <YAxis tick={{ fontSize: 10, fill: '#6b7280' }} tickFormatter={v => fmt(v)} axisLine={false} tickLine={false} />
                    <Tooltip content={<CustomTooltip />} />
                    <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '14px' }} iconType="plainline" />
                    <Area type="monotone" dataKey="upper" stroke="none" fill="url(#confGrad)" name="Confidence Upper" legendType="none" />
                    <Area type="monotone" dataKey="lower" stroke="none" fill="#0a0d14" name="Confidence Lower" legendType="none" />
                    <Line type="monotone" dataKey="actual" stroke="#34d399" strokeWidth={2.5} dot={{ r: 2.5, fill: '#34d399', strokeWidth: 0 }} activeDot={{ r: 5, stroke: '#fff', strokeWidth: 2 }} name="Actual" connectNulls={false} />
                    <Line type="monotone" dataKey="forecast" stroke="#818cf8" strokeWidth={2.5} strokeDasharray="7 4" dot={{ r: 2.5, fill: '#818cf8', strokeWidth: 0 }} activeDot={{ r: 5, stroke: '#fff', strokeWidth: 2 }} name="Forecast" connectNulls={false} />
                  </AreaChart>
                </ResponsiveContainer>
                <div style={{ marginTop: '16px', display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
                  <div style={{ fontSize: '12px', color: '#6b7280', padding: '8px 14px', background: '#0d1117', borderRadius: '8px', border: '1px solid #1f2937' }}>
                    📅 Forecast: <strong style={{ color: '#818cf8' }}>{data.metrics?.forecast_start?.slice(0, 7)} → {data.metrics?.forecast_end?.slice(0, 7)}</strong>
                  </div>
                  <div style={{ fontSize: '12px', color: '#6b7280', padding: '8px 14px', background: '#0d1117', borderRadius: '8px', border: '1px solid #1f2937' }}>
                    🎯 MAPE: <strong style={{ color: '#34d399' }}>{data.metrics?.mape}%</strong>
                  </div>
                </div>
              </ChartCard>
            )}

            {/* ── REGIONS TAB ── */}
            {activeTab === 'regions' && (
              <>
                {data.regions?.length > 0 ? (
                  <>
                    {/* Region Selector Row */}
                    <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginBottom: '20px', alignItems: 'stretch' }}>
                      <div onClick={() => setSelectedRegion('all')} style={{
                        background: selectedRegion === 'all' ? 'rgba(99,102,241,0.15)' : '#111827',
                        border: `1px solid ${selectedRegion === 'all' ? '#6366f1' : '#1f2937'}`,
                        borderRadius: '10px', padding: '12px 20px', cursor: 'pointer',
                        transition: 'all 0.2s', display: 'flex', alignItems: 'center', gap: '8px'
                      }}>
                        <span style={{ fontSize: '11px', fontWeight: 700, color: selectedRegion === 'all' ? '#818cf8' : '#6b7280', textTransform: 'uppercase', letterSpacing: '0.05em' }}>🌍 All Regions</span>
                      </div>
                      {data.regions.map(r => (
                        <RegionBadge key={r} region={r} color={regionColorMap[r]?.primary || '#6366f1'}
                          metric={data.region_metrics?.[r]} isSelected={selectedRegion === r}
                          onClick={() => setSelectedRegion(selectedRegion === r ? 'all' : r)} />
                      ))}
                    </div>

                    {/* Combined Multi-Region Chart */}
                    <ChartCard>
                      <SectionHeader title="Multi-Region Forecast Comparison" subtitle="Actuals and predictions per region — click a region above to isolate" badge="per region" />
                      <ResponsiveContainer width="100%" height={400}>
                        <LineChart data={data.combined_region_chart} margin={{ top: 5, right: 20, left: 10, bottom: 5 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#1f2937" />
                          <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#6b7280' }} tickFormatter={v => v ? v.slice(0, 7) : ''} axisLine={{ stroke: '#374151' }} tickLine={false} />
                          <YAxis tick={{ fontSize: 10, fill: '#6b7280' }} tickFormatter={v => fmt(v)} axisLine={false} tickLine={false} />
                          <Tooltip content={<CustomTooltip />} />
                          <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '12px' }} iconType="plainline" />
                          {data.regions.map(r => {
                            const col = regionColorMap[r] || { actual: '#818cf8', forecast: '#6366f1' }
                            const hidden = selectedRegion !== 'all' && selectedRegion !== r
                            if (hidden) return null
                            return [
                              <Line key={`${r}_actual`} type="monotone" dataKey={`${r}_actual`} stroke={col.actual} strokeWidth={2} dot={false} name={`${r} Actual`} connectNulls={false} />,
                              <Line key={`${r}_forecast`} type="monotone" dataKey={`${r}_forecast`} stroke={col.forecast} strokeWidth={2} strokeDasharray="6 4" dot={false} name={`${r} Forecast`} connectNulls={false} />
                            ]
                          })}
                        </LineChart>
                      </ResponsiveContainer>
                    </ChartCard>

                    {/* Region Metrics Table */}
                    <ChartCard>
                      <SectionHeader title="Region Performance Summary" subtitle="Key metrics per geographic segment" />
                      <div style={{ overflowX: 'auto' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                          <thead>
                            <tr>
                              {['Region', 'Avg Monthly Cost', 'Last Actual', 'Forecast End', 'MAPE', 'Data Points'].map(h => (
                                <th key={h} style={{ padding: '10px 16px', textAlign: 'left', color: '#6b7280', fontWeight: 600, fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.05em', borderBottom: '1px solid #1f2937', whiteSpace: 'nowrap' }}>{h}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {data.regions.map((r, i) => {
                              const m = data.region_metrics?.[r]
                              const col = regionColorMap[r]?.primary || '#6366f1'
                              return (
                                <tr key={r} style={{ borderBottom: '1px solid #111827', transition: 'background 0.15s', cursor: 'pointer' }}
                                  onMouseEnter={e => e.currentTarget.style.background = 'rgba(99,102,241,0.05)'}
                                  onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                                  onClick={() => setSelectedRegion(r)}
                                >
                                  <td style={{ padding: '12px 16px' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                      <span style={{ width: '10px', height: '10px', borderRadius: '3px', background: col, flexShrink: 0 }} />
                                      <span style={{ color: '#f9fafb', fontWeight: 600 }}>{r}</span>
                                    </div>
                                  </td>
                                  <td style={{ padding: '12px 16px', color: col, fontWeight: 600 }}>{fmt(m?.avg_cost)}</td>
                                  <td style={{ padding: '12px 16px', color: '#d1d5db' }}>{fmt(m?.last_actual)}</td>
                                  <td style={{ padding: '12px 16px', color: '#818cf8' }}>{fmt(m?.forecast_end_value)}</td>
                                  <td style={{ padding: '12px 16px' }}>
                                    <span style={{ fontSize: '11px', fontWeight: 700, padding: '3px 8px', borderRadius: '6px', background: (m?.mape ?? 99) < 10 ? 'rgba(16,185,129,0.15)' : 'rgba(245,158,11,0.15)', color: (m?.mape ?? 99) < 10 ? '#34d399' : '#fbbf24' }}>
                                      {m?.mape}%
                                    </span>
                                  </td>
                                  <td style={{ padding: '12px 16px', color: '#6b7280' }}>{m?.total_months ?? '—'} mo</td>
                                </tr>
                              )
                            })}
                          </tbody>
                        </table>
                      </div>
                    </ChartCard>

                    {/* Isolated Region Forecast */}
                    {selectedRegion !== 'all' && data.region_forecasts?.[selectedRegion] && (
                      <ChartCard>
                        <SectionHeader title={`${selectedRegion} — Detailed Forecast`} subtitle={`${data.metrics?.forecast_months}M forecast for this region`} badge={selectedRegion} />
                        <ResponsiveContainer width="100%" height={300}>
                          <AreaChart data={data.region_forecasts[selectedRegion]} margin={{ top: 5, right: 20, left: 10, bottom: 5 }}>
                            <defs>
                              <linearGradient id={`grad_${selectedRegion}`} x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor={regionColorMap[selectedRegion]?.primary} stopOpacity={0.25} />
                                <stop offset="100%" stopColor={regionColorMap[selectedRegion]?.primary} stopOpacity={0.02} />
                              </linearGradient>
                            </defs>
                            <CartesianGrid strokeDasharray="3 3" stroke="#1f2937" />
                            <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#6b7280' }} tickFormatter={v => v ? v.slice(0, 7) : ''} axisLine={{ stroke: '#374151' }} tickLine={false} />
                            <YAxis tick={{ fontSize: 10, fill: '#6b7280' }} tickFormatter={v => fmt(v)} axisLine={false} tickLine={false} />
                            <Tooltip content={<CustomTooltip />} />
                            <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '12px' }} />
                            <Area type="monotone" dataKey="upper" stroke="none" fill={`url(#grad_${selectedRegion})`} legendType="none" />
                            <Line type="monotone" dataKey="actual" stroke={regionColorMap[selectedRegion]?.actual} strokeWidth={2.5} dot={{ r: 2 }} name="Actual" connectNulls={false} />
                            <Line type="monotone" dataKey="forecast" stroke={regionColorMap[selectedRegion]?.forecast} strokeWidth={2.5} strokeDasharray="6 4" dot={{ r: 2 }} name="Forecast" connectNulls={false} />
                          </AreaChart>
                        </ResponsiveContainer>
                      </ChartCard>
                    )}
                  </>
                ) : (
                  <div style={{ textAlign: 'center', padding: '60px', color: '#4b5563' }}>
                    <div style={{ fontSize: '40px', marginBottom: '12px' }}>🌍</div>
                    <div style={{ fontSize: '14px' }}>No region column detected in your data.</div>
                    <div style={{ fontSize: '12px', marginTop: '4px' }}>Add a column named "region" or "zone" to enable this tab.</div>
                  </div>
                )}
              </>
            )}

            {/* ── TRENDS TAB ── */}
            {activeTab === 'trends' && (
              <>
                <ChartCard>
                  <SectionHeader title="Year-over-Year Growth" subtitle="Annual total spend" />
                  <ResponsiveContainer width="100%" height={280}>
                    <BarChart data={data.yoy_chart} margin={{ top: 5, right: 20, left: 10, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1f2937" vertical={false} />
                      <XAxis dataKey="year" tick={{ fontSize: 11, fill: '#6b7280' }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 10, fill: '#6b7280' }} tickFormatter={v => fmt(v)} axisLine={false} tickLine={false} />
                      <Tooltip content={<CustomTooltip />} />
                      <Bar dataKey="total" name="Annual Spend" radius={[8, 8, 0, 0]}>
                        {data.yoy_chart?.map((_, i) => (
                          <React.Fragment key={i} />
                        ))}
                      </Bar>
                      <Bar dataKey="total" fill="url(#barGrad)" radius={[8, 8, 0, 0]} name="Annual Spend">
                        <defs>
                          <linearGradient id="barGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#6366f1" />
                            <stop offset="100%" stopColor="#8b5cf6" />
                          </linearGradient>
                        </defs>
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </ChartCard>
                <ChartCard>
                  <SectionHeader title="Quarterly Cost Breakdown" subtitle="Cost aggregated by quarter" />
                  <ResponsiveContainer width="100%" height={280}>
                    <BarChart data={data.quarterly_chart} margin={{ top: 5, right: 20, left: 10, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1f2937" vertical={false} />
                      <XAxis dataKey="quarter" tick={{ fontSize: 9, fill: '#6b7280' }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 10, fill: '#6b7280' }} tickFormatter={v => fmt(v)} axisLine={false} tickLine={false} />
                      <Tooltip content={<CustomTooltip />} />
                      <Bar dataKey="cost" fill="#f59e0b" radius={[6, 6, 0, 0]} name="Quarterly Spend" />
                    </BarChart>
                  </ResponsiveContainer>
                </ChartCard>
              </>
            )}

            {/* ── INSIGHTS TAB ── */}
            {activeTab === 'insights' && (
              <>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '20px' }}>
                  <button onClick={() => setSelectedAgent('all')} style={{
                    padding: '7px 16px', borderRadius: '8px', border: `1px solid ${selectedAgent === 'all' ? '#6366f1' : '#1f2937'}`,
                    background: selectedAgent === 'all' ? 'rgba(99,102,241,0.2)' : 'transparent',
                    color: selectedAgent === 'all' ? '#818cf8' : '#6b7280', fontSize: '12px', fontWeight: 700, cursor: 'pointer'
                  }}>All Agents</button>
                  {agents.map(agent => (
                    <button key={agent} onClick={() => setSelectedAgent(agent)} style={{
                      padding: '7px 16px', borderRadius: '8px',
                      border: `1px solid ${selectedAgent === agent ? (agentColors[agent] || '#6366f1') : '#1f2937'}`,
                      background: selectedAgent === agent ? `${agentColors[agent] || '#6366f1'}22` : 'transparent',
                      color: selectedAgent === agent ? (agentColors[agent] || '#818cf8') : '#6b7280',
                      fontSize: '12px', fontWeight: 700, cursor: 'pointer'
                    }}>
                      {agentIcons[agent]} {agent.replace(' Agent', '')}
                    </button>
                  ))}
                </div>
                {filteredInsights.map((ins, i) => <InsightCard key={i} insight={ins} />)}
              </>
            )}

            {/* ── ANOMALIES TAB ── */}
            {activeTab === 'anomalies' && (
              <ChartCard>
                <SectionHeader title="Anomaly Detection" subtitle="Months exceeding 2 standard deviations from mean spend" badge={`${data.anomalies?.length ?? 0} found`} />
                {data.anomalies?.length > 0 ? (
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                      <thead>
                        <tr>
                          {['#', 'Date', 'Monthly Cost', 'Z-Score', 'Deviation', 'Severity'].map(h => (
                            <th key={h} style={{ padding: '10px 16px', textAlign: 'left', color: '#6b7280', fontWeight: 600, fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.05em', borderBottom: '1px solid #1f2937' }}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {data.anomalies.map((a, i) => {
                          const severity = a.z_score > 3 ? { label: 'Critical', color: '#ef4444', bg: 'rgba(239,68,68,0.15)' } : { label: 'High', color: '#f59e0b', bg: 'rgba(245,158,11,0.15)' }
                          return (
                            <tr key={i} style={{ borderBottom: '1px solid #111827' }}
                              onMouseEnter={e => e.currentTarget.style.background = 'rgba(239,68,68,0.04)'}
                              onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                            >
                              <td style={{ padding: '12px 16px', color: '#4b5563', fontSize: '12px' }}>#{i + 1}</td>
                              <td style={{ padding: '12px 16px', color: '#e5e7eb', fontWeight: 500 }}>{a?.date}</td>
                              <td style={{ padding: '12px 16px', color: '#f9fafb', fontWeight: 700 }}>{fmtFull(a?.cost)}</td>
                              <td style={{ padding: '12px 16px', color: '#fbbf24' }}>{a?.z_score}σ</td>
                              <td style={{ padding: '12px 16px', color: '#9ca3af', fontSize: '12px' }}>
                                {data.metrics?.avg_cost ? `${((a.cost / data.metrics.avg_cost - 1) * 100).toFixed(1)}% vs avg` : '—'}
                              </td>
                              <td style={{ padding: '12px 16px' }}>
                                <span style={{ fontSize: '11px', fontWeight: 700, padding: '4px 10px', borderRadius: '6px', background: severity.bg, color: severity.color }}>
                                  {severity.label}
                                </span>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div style={{ textAlign: 'center', padding: '60px', color: '#4b5563' }}>
                    <div style={{ fontSize: '40px', marginBottom: '12px' }}>✅</div>
                    <div style={{ fontSize: '14px', color: '#34d399', fontWeight: 600 }}>No anomalies detected</div>
                    <div style={{ fontSize: '12px', marginTop: '4px' }}>All months within 2 standard deviations of mean spend.</div>
                  </div>
                )}
              </ChartCard>
            )}
          </>
        )}

        {/* ── EMPTY STATE ── */}
        {!loading && !data && !error && (
          <div style={{ textAlign: 'center', padding: '80px 32px', color: '#4b5563' }}>
            <div style={{ fontSize: '56px', marginBottom: '16px' }}>☁️</div>
            <div style={{ fontSize: '18px', fontWeight: 700, color: '#9ca3af', marginBottom: '8px' }}>Upload your cloud cost data to begin</div>
            <div style={{ fontSize: '13px', lineHeight: 1.7 }}>
              Supports CSV and Excel · Auto-detects date, cost &amp; region columns<br />
              Powered by Prophet time-series forecasting · Multi-agent AI analysis
            </div>
          </div>
        )}
      </div>

      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
        @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }
        * { box-sizing: border-box; }
        ::-webkit-scrollbar { width: 6px; height: 6px; }
        ::-webkit-scrollbar-track { background: #0d1117; }
        ::-webkit-scrollbar-thumb { background: #1f2937; border-radius: 3px; }
        ::-webkit-scrollbar-thumb:hover { background: #374151; }
        button { outline: none; }
      `}</style>
    </div>
  )
}

export default App
