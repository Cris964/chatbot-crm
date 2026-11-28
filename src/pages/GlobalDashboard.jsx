import { useCallback, useEffect, useMemo, useState } from 'react'
import { Globe2, Building2, TrendingUp, Users, MessageSquare, ShoppingCart, RefreshCw } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { fetchAll } from '../lib/query'
import { money, moneyCompact, count } from '../lib/format'

const PERIODS = [
  { key: 30, label: '30 días' },
  { key: 90, label: '90 días' },
  { key: 365, label: '12 meses' },
]

const surface = {
  background: 'var(--bg-elevated, #16161f)',
  border: '1px solid var(--glass-border, rgba(255,255,255,.08))',
  borderRadius: 18,
}

const STAGES = ['Nuevo', 'Contactado', 'Interesado', 'Negociación', 'Ganado']

export default function GlobalDashboard() {
  const [days, setDays] = useState(90)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [data, setData] = useState({ orders: [], leads: [], convs: [], clients: [] })
  const [updatedAt, setUpdatedAt] = useState(null)

  const load = useCallback(async () => {
    setLoading(true); setError('')
    const from = new Date(Date.now() - days * 86400e3).toISOString()
    const fails = []
    const safe = async (label, fn) => {
      try { return await fn() } catch (e) { fails.push(`${label}: ${e.message || e}`); return null }
    }

    const [orders, leads, convs, clientsRes] = await Promise.all([
      safe('orders', () => fetchAll(supabase, 'orders', 'id, total, created_at, client_id', q => q.gte('created_at', from))),
      safe('leads', () => fetchAll(supabase, 'leads', 'id, stage, created_at, client_id', q => q.gte('created_at', from))),
      safe('conversations', () => fetchAll(supabase, 'conversations', 'id, created_at, client_id', q => q.gte('created_at', from))),
      safe('clients', async () => {
        const r = await supabase.from('clients').select('id, name, active').limit(500)
        if (r.error) throw new Error(r.error.message)
        return r
      }),
    ])

    setData({
      orders: orders?.rows || [],
      leads: leads?.rows || [],
      convs: convs?.rows || [],
      clients: clientsRes?.data || [],
    })
    setError(fails.join(' · '))
    setUpdatedAt(new Date())
    setLoading(false)
  }, [days])

  useEffect(() => { load() }, [load])

  const m = useMemo(() => {
    const { orders, leads, convs, clients } = data
    const revenue = orders.reduce((a, o) => a + (Number(o.total) || 0), 0)
    const byClient = new Map()
    const bump = (id, field, val) => {
      const cur = byClient.get(id) || { revenue: 0, orders: 0, leads: 0, convs: 0 }
      cur[field] += val
      byClient.set(id, cur)
    }
    orders.forEach(o => { bump(o.client_id, 'revenue', Number(o.total) || 0); bump(o.client_id, 'orders', 1) })
    leads.forEach(l => bump(l.client_id, 'leads', 1))
    convs.forEach(c => bump(c.client_id, 'convs', 1))

    const nameOf = id => clients.find(c => c.id === id)?.name || 'Sin empresa'
    const ranking = [...byClient.entries()]
      .map(([id, v]) => ({ id, name: nameOf(id), ...v }))
      .sort((a, b) => b.revenue - a.revenue || b.leads - a.leads)
      .slice(0, 10)

    const stageCount = {}
    leads.forEach(l => { stageCount[l.stage || 'Nuevo'] = (stageCount[l.stage || 'Nuevo'] || 0) + 1 })
    const maxStage = Math.max(1, ...Object.values(stageCount))

    return {
      revenue,
      orders: orders.length,
      leads: leads.length,
      convs: convs.length,
      ticket: orders.length ? revenue / orders.length : 0,
      companies: clients.length,
      active: clients.filter(c => c.active !== false).length,
      ranking,
      stageCount,
      maxStage,
    }
  }, [data])

  const kpis = [
    { label: 'Ingresos totales', value: money(m.revenue), icon: TrendingUp, color: '#10b981' },
    { label: 'Órdenes', value: count(m.orders), icon: ShoppingCart, color: '#8b96ff', sub: `Ticket ${money(m.ticket)}` },
    { label: 'Leads', value: count(m.leads), icon: Users, color: '#3b82f6', sub: `Conversión ${m.leads ? (m.orders / m.leads * 100).toFixed(2) : '0'}%` },
    { label: 'Conversaciones', value: count(m.convs), icon: MessageSquare, color: '#f59e0b' },
  ]

  return (
    <div className="gd-wrap" style={{ maxWidth: 1240, margin: '0 auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap', marginBottom: 18 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
            <span style={{ fontSize: '0.64rem', fontWeight: 800, letterSpacing: '.12em', textTransform: 'uppercase', color: '#8b96ff', background: 'rgba(67,83,255,.14)', padding: '4px 10px', borderRadius: 99 }}>
              Nexus Global
            </span>
          </div>
          <h1 style={{ margin: 0, fontSize: '1.7rem', letterSpacing: '-.02em', display: 'flex', alignItems: 'center', gap: 10 }}>
            <Globe2 size={24} style={{ color: '#8b96ff' }} /> Métricas de todas las empresas
          </h1>
          <p style={{ margin: '6px 0 0', color: 'var(--text-secondary, #94a3b8)', fontSize: '0.85rem' }}>
            {m.active} empresas activas de {m.companies} · {updatedAt ? `actualizado ${updatedAt.toLocaleTimeString('es-CO')}` : 'cargando…'}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          {PERIODS.map(p => (
            <button key={p.key} onClick={() => setDays(p.key)} style={{ padding: '8px 14px', borderRadius: 10, cursor: 'pointer', fontSize: '0.78rem', fontWeight: 600, border: '1px solid var(--glass-border, rgba(255,255,255,.12))', background: days === p.key ? 'rgba(67,83,255,.18)' : 'transparent', color: days === p.key ? '#a5b4fc' : 'var(--text-secondary, #94a3b8)' }}>
              {p.label}
            </button>
          ))}
          <button onClick={load} disabled={loading} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 10, cursor: 'pointer', fontSize: '0.78rem', fontWeight: 600, border: '1px solid var(--glass-border)', background: 'transparent', color: 'var(--text-secondary)' }}>
            <RefreshCw size={13} style={{ animation: loading ? 'spin 1s linear infinite' : 'none' }} /> Actualizar
          </button>
        </div>
      </div>

      {error && (
        <div style={{ ...surface, padding: '14px 16px', borderColor: 'rgba(239,68,68,.4)', color: '#fca5a5', marginBottom: 16, fontSize: '0.84rem' }}>{error}</div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12, marginBottom: 16 }}>
        {kpis.map(k => (
          <div key={k.label} style={{ ...surface, padding: '18px 20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <span style={{ fontSize: '0.66rem', textTransform: 'uppercase', letterSpacing: '.08em', fontWeight: 700, color: 'var(--text-tertiary, #94a3b8)' }}>{k.label}</span>
              <span style={{ width: 28, height: 28, borderRadius: 9, display: 'grid', placeItems: 'center', background: `${k.color}1f`, color: k.color }}><k.icon size={14} /></span>
            </div>
            <div style={{ fontSize: '1.6rem', fontWeight: 800, letterSpacing: '-.02em' }}>{loading ? '—' : k.value}</div>
            {k.sub && <div style={{ fontSize: '0.72rem', color: 'var(--text-tertiary, #94a3b8)', marginTop: 4 }}>{k.sub}</div>}
          </div>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 14 }}>
        <div style={{ ...surface, padding: '20px 22px' }}>
          <h3 style={{ margin: '0 0 4px', fontSize: '0.95rem', display: 'flex', alignItems: 'center', gap: 8 }}>
            <Building2 size={15} style={{ color: '#8b96ff' }} /> Ranking por empresa
          </h3>
          <p style={{ margin: '0 0 14px', fontSize: '0.72rem', color: 'var(--text-tertiary, #94a3b8)' }}>Ingresos del periodo</p>
          {m.ranking.length === 0 ? (
            <div style={{ color: 'var(--text-tertiary)', fontSize: '0.82rem', padding: '20px 0' }}>Sin movimientos en el periodo.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {m.ranking.map((r, i) => {
                const max = m.ranking[0].revenue || 1
                return (
                  <div key={r.id || i}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.79rem', marginBottom: 4, gap: 8 }}>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{i + 1}. {r.name}</span>
                      <span style={{ fontVariantNumeric: 'tabular-nums', color: '#a5b4fc', flexShrink: 0 }}>{moneyCompact(r.revenue)}</span>
                    </div>
                    <div style={{ height: 6, borderRadius: 99, background: 'rgba(255,255,255,.06)', overflow: 'hidden' }}>
                      <div style={{ width: `${Math.max(3, (r.revenue / max) * 100)}%`, height: '100%', borderRadius: 99, background: 'linear-gradient(90deg,#4353FF,#8b96ff)' }} />
                    </div>
                    <div style={{ fontSize: '0.68rem', color: 'var(--text-tertiary, #94a3b8)', marginTop: 3 }}>
                      {count(r.orders)} órdenes · {count(r.leads)} leads · {count(r.convs)} chats
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div style={{ ...surface, padding: '20px 22px' }}>
          <h3 style={{ margin: '0 0 4px', fontSize: '0.95rem' }}>Embudo global</h3>
          <p style={{ margin: '0 0 16px', fontSize: '0.72rem', color: 'var(--text-tertiary, #94a3b8)' }}>Leads por etapa, todas las empresas</p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {STAGES.map(s => {
              const v = m.stageCount[s] || 0
              return (
                <div key={s}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', marginBottom: 4 }}>
                    <span style={{ color: 'var(--text-secondary, #a8b3c7)' }}>{s}</span>
                    <span style={{ fontVariantNumeric: 'tabular-nums' }}>{count(v)}</span>
                  </div>
                  <div style={{ height: 8, borderRadius: 99, background: 'rgba(255,255,255,.06)', overflow: 'hidden' }}>
                    <div style={{ width: `${(v / m.maxStage) * 100}%`, height: '100%', borderRadius: 99, background: 'linear-gradient(90deg,#6C7BFF,#A5B4FC)' }} />
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>

      <style>{`
        @keyframes spin { to { transform: rotate(360deg) } }
        .gd-wrap { padding: 26px 28px 64px; }
        @media (max-width: 640px) { .gd-wrap { padding: 14px 14px 48px; } }
      `}</style>
    </div>
  )
}
