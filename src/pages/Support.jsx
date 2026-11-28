import { useCallback, useEffect, useMemo, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { LifeBuoy, Plus, X, Send, Clock, CheckCircle2, AlertTriangle, MessageSquare } from 'lucide-react'
import { supabase } from '../lib/supabase'

const PRIORITIES = [
  { value: 'baja', label: 'Baja', color: '#64748b' },
  { value: 'media', label: 'Media', color: '#3b82f6' },
  { value: 'alta', label: 'Alta', color: '#f59e0b' },
  { value: 'urgente', label: 'Urgente', color: '#ef4444' },
]

const STATUS = {
  abierto: { label: 'Abierto', color: '#3b82f6', icon: Clock },
  en_proceso: { label: 'En proceso', color: '#f59e0b', icon: Clock },
  cerrado: { label: 'Cerrado', color: '#10b981', icon: CheckCircle2 },
}

const card = {
  background: 'var(--bg-elevated, #16161f)',
  border: '1px solid var(--glass-border, rgba(255,255,255,.08))',
  borderRadius: 16,
  padding: 18,
}

const label = {
  display: 'block', fontSize: '0.7rem', fontWeight: 700, letterSpacing: '.04em',
  textTransform: 'uppercase', color: 'var(--text-tertiary, #94a3b8)', marginBottom: 6,
}

const input = {
  width: '100%', padding: '10px 12px', borderRadius: 10,
  border: '1px solid var(--glass-border, rgba(255,255,255,.12))',
  background: 'rgba(var(--overlay-rgb, 255,255,255), 0.04)',
  color: 'var(--text-primary, #e2e8f0)', fontSize: '0.86rem', outline: 'none',
}

export default function Support() {
  const { session, tenant } = useOutletContext() || {}
  const [tickets, setTickets] = useState([])
  const [replies, setReplies] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)
  const [sending, setSending] = useState(false)
  const [form, setForm] = useState({ title: '', priority: 'media', description: '', userName: '' })

  const token = session?.access_token

  const load = useCallback(async () => {
    if (!token) return
    setLoading(true); setError('')
    try {
      const r = await fetch('/api/support-tickets', { headers: { Authorization: `Bearer ${token}` } })
      const data = await r.json()
      if (!r.ok) throw new Error(data.error || 'No se pudieron cargar los casos')
      setTickets(data.tickets || [])
      setReplies(data.replies || [])
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => { load() }, [load])

  useEffect(() => {
    if (open && !form.userName) {
      const name = session?.user?.user_metadata?.full_name || session?.user?.email?.split('@')[0] || ''
      setForm(f => ({ ...f, userName: name }))
    }
  }, [open, session, form.userName])

  const submit = async (e) => {
    e.preventDefault()
    if (!form.title.trim()) return
    setSending(true); setError('')
    try {
      const r = await fetch('/api/support-tickets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(form),
      })
      const data = await r.json()
      if (!r.ok) throw new Error(data.error || 'No se pudo crear el caso')
      setOpen(false)
      setForm({ title: '', priority: 'media', description: '', userName: form.userName })
      await load()
    } catch (err) {
      setError(err.message)
    } finally {
      setSending(false)
    }
  }

  const stats = useMemo(() => ({
    abiertos: tickets.filter(t => t.status !== 'cerrado').length,
    cerrados: tickets.filter(t => t.status === 'cerrado').length,
  }), [tickets])

  return (
    <div style={{ padding: '8px 4px 40px' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', marginBottom: 22 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
            <span style={{ width: 34, height: 34, borderRadius: 10, display: 'grid', placeItems: 'center', background: 'rgba(67,83,255,.14)', color: '#7c8bff' }}>
              <LifeBuoy size={18} />
            </span>
            <h1 style={{ margin: 0, fontSize: '1.6rem', letterSpacing: '-.02em' }}>Soporte técnico</h1>
          </div>
          <p style={{ margin: 0, color: 'var(--text-secondary, #94a3b8)', fontSize: '0.86rem' }}>
            Abre un caso y el equipo de Nexus lo atiende desde Kanba. Te avisamos aquí cuando responda o lo cierre.
          </p>
        </div>
        <button
          onClick={() => setOpen(true)}
          style={{
            display: 'flex', alignItems: 'center', gap: 8, padding: '10px 18px', borderRadius: 12,
            border: 'none', cursor: 'pointer', fontWeight: 700, fontSize: '0.85rem',
            background: 'linear-gradient(135deg,#4353FF,#6C7BFF)', color: '#fff',
            boxShadow: '0 8px 20px rgba(67,83,255,.28)',
          }}
        >
          <Plus size={16} /> Nuevo caso
        </button>
      </div>

      <div style={{ display: 'flex', gap: 12, marginBottom: 20, flexWrap: 'wrap' }}>
        {[
          { k: 'Abiertos', v: stats.abiertos, c: '#3b82f6' },
          { k: 'Cerrados', v: stats.cerrados, c: '#10b981' },
          { k: 'Total', v: tickets.length, c: '#7c8bff' },
        ].map(s => (
          <div key={s.k} style={{ ...card, padding: '12px 16px', minWidth: 120 }}>
            <div style={{ fontSize: '0.68rem', textTransform: 'uppercase', letterSpacing: '.06em', color: 'var(--text-tertiary, #94a3b8)' }}>{s.k}</div>
            <div style={{ fontSize: '1.35rem', fontWeight: 800, color: s.c }}>{s.v}</div>
          </div>
        ))}
      </div>

      {error && (
        <div style={{ ...card, borderColor: 'rgba(239,68,68,.4)', color: '#fca5a5', marginBottom: 16, display: 'flex', gap: 8, alignItems: 'center' }}>
          <AlertTriangle size={16} /> {error}
        </div>
      )}

      {loading ? (
        <div style={{ ...card, color: 'var(--text-secondary)' }}>Cargando casos…</div>
      ) : tickets.length === 0 ? (
        <div style={{ ...card, textAlign: 'center', padding: 44 }}>
          <LifeBuoy size={28} style={{ color: '#7c8bff', marginBottom: 10 }} />
          <div style={{ fontWeight: 700, marginBottom: 4 }}>Todavía no has abierto casos</div>
          <div style={{ color: 'var(--text-secondary, #94a3b8)', fontSize: '0.84rem' }}>
            Si algo no funciona, usa «Nuevo caso» y lo revisamos.
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {tickets.map(t => {
            const st = STATUS[t.status] || STATUS.abierto
            const pr = PRIORITIES.find(p => p.value === t.priority) || PRIORITIES[1]
            const mine = replies.filter(r => r.ticket_id === t.id)
            const Icon = st.icon
            return (
              <div key={t.id} style={card}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: '0.95rem', marginBottom: 4 }}>{t.title}</div>
                    <div style={{ fontSize: '0.74rem', color: 'var(--text-tertiary, #94a3b8)' }}>
                      {t.user_name || 'Sin nombre'} · {new Date(t.created_at).toLocaleString('es-CO')}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexShrink: 0 }}>
                    <span style={{ fontSize: '0.68rem', fontWeight: 700, padding: '3px 9px', borderRadius: 99, color: pr.color, background: `${pr.color}1a`, border: `1px solid ${pr.color}44` }}>
                      {pr.label}
                    </span>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: '0.68rem', fontWeight: 700, padding: '3px 9px', borderRadius: 99, color: st.color, background: `${st.color}1a`, border: `1px solid ${st.color}44` }}>
                      <Icon size={11} /> {st.label}
                    </span>
                  </div>
                </div>

                {t.description && (
                  <p style={{ margin: '10px 0 0', fontSize: '0.82rem', color: 'var(--text-secondary, #a8b3c7)', whiteSpace: 'pre-wrap' }}>
                    {t.description}
                  </p>
                )}

                {(mine.length > 0 || t.resolution) && (
                  <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--glass-border, rgba(255,255,255,.08))', display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {mine.map(r => (
                      <div key={r.id} style={{ display: 'flex', gap: 8, fontSize: '0.82rem' }}>
                        <MessageSquare size={14} style={{ color: '#7c8bff', flexShrink: 0, marginTop: 2 }} />
                        <div>
                          <div style={{ color: 'var(--text-secondary, #a8b3c7)' }}>{r.body}</div>
                          <div style={{ fontSize: '0.68rem', color: 'var(--text-tertiary, #94a3b8)', marginTop: 2 }}>
                            {r.author === 'soporte' ? 'Soporte Nexus' : 'Tú'} · {new Date(r.created_at).toLocaleString('es-CO')}
                          </div>
                        </div>
                      </div>
                    ))}
                    {t.resolution && mine.every(r => r.body !== t.resolution) && (
                      <div style={{ display: 'flex', gap: 8, fontSize: '0.82rem' }}>
                        <CheckCircle2 size={14} style={{ color: '#10b981', flexShrink: 0, marginTop: 2 }} />
                        <div style={{ color: 'var(--text-secondary, #a8b3c7)' }}>{t.resolution}</div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {open && (
        <div
          onClick={() => !sending && setOpen(false)}
          style={{ position: 'fixed', inset: 0, zIndex: 200, background: 'rgba(3,6,18,.66)', backdropFilter: 'blur(4px)', display: 'grid', placeItems: 'center', padding: 16 }}
        >
          <form
            onClick={e => e.stopPropagation()}
            onSubmit={submit}
            style={{ ...card, width: '100%', maxWidth: 520, padding: 22, background: 'var(--bg-elevated, #12121a)' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Nuevo caso de soporte</h2>
              <button type="button" onClick={() => setOpen(false)} style={{ background: 'transparent', border: 'none', color: 'var(--text-tertiary)', cursor: 'pointer' }}>
                <X size={18} />
              </button>
            </div>

            <div style={{ marginBottom: 12 }}>
              <label style={label}>Tu nombre</label>
              <input style={input} value={form.userName} onChange={e => setForm({ ...form, userName: e.target.value })} placeholder="¿Quién reporta?" />
            </div>

            <div style={{ marginBottom: 12 }}>
              <label style={label}>Título del caso</label>
              <input style={input} value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} placeholder="Ej. No puedo enviar mensajes desde el inbox" required />
            </div>

            <div style={{ marginBottom: 12 }}>
              <label style={label}>Prioridad</label>
              <div style={{ display: 'flex', gap: 8 }}>
                {PRIORITIES.map(p => (
                  <button
                    type="button" key={p.value}
                    onClick={() => setForm({ ...form, priority: p.value })}
                    style={{
                      flex: 1, padding: '8px 0', borderRadius: 10, cursor: 'pointer', fontSize: '0.78rem', fontWeight: 700,
                      border: `1px solid ${form.priority === p.value ? p.color : 'var(--glass-border, rgba(255,255,255,.12))'}`,
                      background: form.priority === p.value ? `${p.color}22` : 'transparent',
                      color: form.priority === p.value ? p.color : 'var(--text-secondary, #94a3b8)',
                    }}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ marginBottom: 18 }}>
              <label style={label}>Descripción</label>
              <textarea
                style={{ ...input, minHeight: 110, resize: 'vertical', fontFamily: 'inherit' }}
                value={form.description}
                onChange={e => setForm({ ...form, description: e.target.value })}
                placeholder="Cuéntanos qué pasó, en qué pantalla y desde cuándo."
              />
            </div>

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button type="button" onClick={() => setOpen(false)} style={{ padding: '10px 16px', borderRadius: 10, border: '1px solid var(--glass-border)', background: 'transparent', color: 'var(--text-secondary)', cursor: 'pointer', fontWeight: 600 }}>
                Cancelar
              </button>
              <button type="submit" disabled={sending} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 18px', borderRadius: 10, border: 'none', cursor: sending ? 'default' : 'pointer', fontWeight: 700, background: 'linear-gradient(135deg,#4353FF,#6C7BFF)', color: '#fff', opacity: sending ? 0.7 : 1 }}>
                <Send size={15} /> {sending ? 'Enviando…' : 'Enviar caso'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
