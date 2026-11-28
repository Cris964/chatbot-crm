import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import {
  LifeBuoy, Plus, X, Send, Clock, CheckCircle2, AlertTriangle,
  MessageSquare, ImagePlus, Loader2, User, Calendar, ArrowUpRight,
} from 'lucide-react'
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

const MARK = '[ADJUNTOS]'

function splitAttachments(text = '') {
  const i = text.indexOf(MARK)
  if (i === -1) return { body: text, images: [] }
  const body = text.slice(0, i).trim()
  const images = text.slice(i + MARK.length).split('\n').map(s => s.trim()).filter(Boolean)
  return { body, images }
}

const surface = {
  background: 'var(--bg-elevated, #16161f)',
  border: '1px solid var(--glass-border, rgba(255,255,255,.08))',
  borderRadius: 18,
}

const fieldLabel = {
  display: 'block', fontSize: '0.68rem', fontWeight: 700, letterSpacing: '.07em',
  textTransform: 'uppercase', color: 'var(--text-tertiary, #94a3b8)', marginBottom: 7,
}

const field = {
  width: '100%', padding: '11px 13px', borderRadius: 12,
  border: '1px solid var(--glass-border, rgba(255,255,255,.12))',
  background: 'rgba(var(--overlay-rgb, 255,255,255), 0.04)',
  color: 'var(--text-primary, #e2e8f0)', fontSize: '0.87rem', outline: 'none',
  transition: 'border-color .15s ease, box-shadow .15s ease',
}

export default function Support() {
  const { session } = useOutletContext() || {}
  const [tickets, setTickets] = useState([])
  const [replies, setReplies] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)
  const [sending, setSending] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [files, setFiles] = useState([])
  const fileRef = useRef(null)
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

  const pickFiles = async (e) => {
    const picked = Array.from(e.target.files || []).slice(0, 4 - files.length)
    if (!picked.length) return
    setUploading(true); setError('')
    try {
      const uploaded = []
      for (const f of picked) {
        if (f.size > 6 * 1024 * 1024) throw new Error(`${f.name} supera 6 MB`)
        const path = `support/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${f.name.replace(/[^\w.\-]/g, '_')}`
        const { error: upErr } = await supabase.storage.from('whatsapp_media').upload(path, f, { upsert: true })
        if (upErr) throw new Error(upErr.message)
        const { data } = supabase.storage.from('whatsapp_media').getPublicUrl(path)
        uploaded.push({ name: f.name, url: data.publicUrl })
      }
      setFiles(prev => [...prev, ...uploaded])
    } catch (err) {
      setError(err.message)
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const submit = async (e) => {
    e.preventDefault()
    if (!form.title.trim()) return
    setSending(true); setError('')
    try {
      const description = files.length
        ? `${form.description}\n\n${MARK}\n${files.map(f => f.url).join('\n')}`
        : form.description

      const r = await fetch('/api/support-tickets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ ...form, description }),
      })
      const data = await r.json()
      if (!r.ok) throw new Error(data.error || 'No se pudo crear el caso')
      setOpen(false)
      setFiles([])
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

  const initials = (form.userName || 'U').slice(0, 2).toUpperCase()

  return (
    <div className="sup-wrap" style={{ maxWidth: 1080, margin: '0 auto' }}>
      {/* Encabezado */}
      <div className="sup-head" style={{ ...surface, marginBottom: 18 }}>
        <div className="sup-head-id">
          <div style={{ width: 48, height: 48, borderRadius: 14, display: 'grid', placeItems: 'center', background: 'linear-gradient(135deg, rgba(67,83,255,.22), rgba(108,123,255,.10))', color: '#8b96ff', border: '1px solid rgba(67,83,255,.25)' }}>
            <LifeBuoy size={22} />
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: '1.45rem', letterSpacing: '-.02em', lineHeight: 1.2 }}>Soporte técnico</h1>
            <p style={{ margin: '4px 0 0', color: 'var(--text-secondary, #94a3b8)', fontSize: '0.83rem' }}>
              Abre un caso y el equipo lo atiende desde Kanba. Te avisamos cuando responda o lo cierre.
            </p>
          </div>
        </div>
        <button
          className="sup-cta"
          onClick={() => setOpen(true)}
          style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '11px 20px', borderRadius: 12, border: 'none', cursor: 'pointer', fontWeight: 700, fontSize: '0.85rem', background: 'linear-gradient(135deg,#4353FF,#6C7BFF)', color: '#fff', boxShadow: '0 10px 24px rgba(67,83,255,.30)' }}
        >
          <Plus size={17} /> Nuevo caso
        </button>
      </div>

      {/* Métricas */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(96px, 1fr))', gap: 10, marginBottom: 18 }}>
        {[
          { k: 'Abiertos', v: stats.abiertos, c: '#3b82f6', d: 'en espera o en proceso' },
          { k: 'Cerrados', v: stats.cerrados, c: '#10b981', d: 'resueltos por el equipo' },
          { k: 'Total', v: tickets.length, c: '#8b96ff', d: 'casos registrados' },
        ].map(s => (
          <div key={s.k} style={{ ...surface, padding: '16px 18px' }}>
            <div style={{ fontSize: '0.66rem', textTransform: 'uppercase', letterSpacing: '.08em', color: 'var(--text-tertiary, #94a3b8)', fontWeight: 700 }}>{s.k}</div>
            <div style={{ fontSize: '1.7rem', fontWeight: 800, color: s.c, lineHeight: 1.1, margin: '4px 0 2px' }}>{s.v}</div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-tertiary, #94a3b8)' }}>{s.d}</div>
          </div>
        ))}
      </div>

      {error && (
        <div style={{ ...surface, padding: '14px 16px', borderColor: 'rgba(239,68,68,.4)', color: '#fca5a5', marginBottom: 16, display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.84rem' }}>
          <AlertTriangle size={16} /> {error}
        </div>
      )}

      {/* Lista */}
      {loading ? (
        <div style={{ ...surface, padding: 40, display: 'grid', placeItems: 'center', color: 'var(--text-secondary)' }}>
          <Loader2 size={22} style={{ animation: 'spin 1s linear infinite' }} />
        </div>
      ) : tickets.length === 0 ? (
        <div style={{ ...surface, padding: '56px 28px', textAlign: 'center' }}>
          <div style={{ width: 56, height: 56, borderRadius: 18, margin: '0 auto 14px', display: 'grid', placeItems: 'center', background: 'rgba(67,83,255,.12)', color: '#8b96ff' }}>
            <LifeBuoy size={26} />
          </div>
          <div style={{ fontWeight: 700, fontSize: '1rem', marginBottom: 6 }}>Todavía no has abierto casos</div>
          <div style={{ color: 'var(--text-secondary, #94a3b8)', fontSize: '0.84rem', maxWidth: 360, margin: '0 auto 18px' }}>
            Si algo no funciona, cuéntanos qué pasó con una captura de pantalla y lo revisamos.
          </div>
          <button onClick={() => setOpen(true)} style={{ padding: '10px 18px', borderRadius: 11, border: '1px solid rgba(67,83,255,.4)', background: 'rgba(67,83,255,.12)', color: '#a5b4fc', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer' }}>
            Abrir mi primer caso
          </button>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {tickets.map(t => {
            const st = STATUS[t.status] || STATUS.abierto
            const pr = PRIORITIES.find(p => p.value === t.priority) || PRIORITIES[1]
            const mine = replies.filter(r => r.ticket_id === t.id)
            const { body, images } = splitAttachments(t.description || '')
            const Icon = st.icon
            return (
              <div key={t.id} style={{ ...surface, padding: '18px 20px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 14, flexWrap: 'wrap', alignItems: 'flex-start' }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6, flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 700, fontSize: '0.98rem' }}>{t.title}</span>
                      <span style={{ fontSize: '0.66rem', fontWeight: 700, padding: '3px 9px', borderRadius: 99, color: pr.color, background: `${pr.color}1a`, border: `1px solid ${pr.color}44` }}>{pr.label}</span>
                    </div>
                    <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: '0.72rem', color: 'var(--text-tertiary, #94a3b8)' }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}><User size={11} /> {t.user_name || 'Sin nombre'}</span>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}><Calendar size={11} /> {new Date(t.created_at).toLocaleString('es-CO')}</span>
                    </div>
                  </div>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: '0.68rem', fontWeight: 700, padding: '5px 11px', borderRadius: 99, color: st.color, background: `${st.color}1a`, border: `1px solid ${st.color}44`, flexShrink: 0 }}>
                    <Icon size={12} /> {st.label}
                  </span>
                </div>

                {body && (
                  <p style={{ margin: '12px 0 0', fontSize: '0.83rem', lineHeight: 1.55, color: 'var(--text-secondary, #b4bfd1)', whiteSpace: 'pre-wrap' }}>
                    {body}
                  </p>
                )}

                {images.length > 0 && (
                  <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                    {images.map((src, i) => (
                      <a key={i} href={src} target="_blank" rel="noreferrer" style={{ position: 'relative', display: 'block' }}>
                        <img src={src} alt={`Adjunto ${i + 1}`} style={{ width: 96, height: 96, objectFit: 'cover', borderRadius: 10, border: '1px solid var(--glass-border, rgba(255,255,255,.1))' }} />
                        <span style={{ position: 'absolute', bottom: 4, right: 4, background: 'rgba(0,0,0,.55)', borderRadius: 6, padding: 2, color: '#fff', display: 'flex' }}><ArrowUpRight size={11} /></span>
                      </a>
                    ))}
                  </div>
                )}

                {(mine.length > 0 || t.resolution) && (
                  <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--glass-border, rgba(255,255,255,.08))', display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div style={{ fontSize: '0.66rem', textTransform: 'uppercase', letterSpacing: '.08em', fontWeight: 700, color: 'var(--text-tertiary, #94a3b8)' }}>Respuestas</div>
                    {mine.map(r => (
                      <div key={r.id} style={{ display: 'flex', gap: 10 }}>
                        <div style={{ width: 26, height: 26, borderRadius: 9, background: 'rgba(67,83,255,.16)', color: '#8b96ff', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
                          <MessageSquare size={13} />
                        </div>
                        <div>
                          <div style={{ fontSize: '0.83rem', color: 'var(--text-secondary, #b4bfd1)', lineHeight: 1.5 }}>{r.body}</div>
                          <div style={{ fontSize: '0.68rem', color: 'var(--text-tertiary, #94a3b8)', marginTop: 3 }}>
                            {r.author === 'soporte' ? 'Soporte Nexus' : 'Tú'} · {new Date(r.created_at).toLocaleString('es-CO')}
                          </div>
                        </div>
                      </div>
                    ))}
                    {t.resolution && mine.every(r => r.body !== t.resolution) && (
                      <div style={{ display: 'flex', gap: 10 }}>
                        <div style={{ width: 26, height: 26, borderRadius: 9, background: 'rgba(16,185,129,.16)', color: '#34d399', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
                          <CheckCircle2 size={13} />
                        </div>
                        <div style={{ fontSize: '0.83rem', color: 'var(--text-secondary, #b4bfd1)', lineHeight: 1.5 }}>{t.resolution}</div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* Modal */}
      {open && (
        <div onClick={() => !sending && setOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 200, background: 'rgba(3,6,18,.68)', backdropFilter: 'blur(6px)', display: 'grid', placeItems: 'center', padding: 20, overflowY: 'auto' }}>
          <form
            onClick={e => e.stopPropagation()}
            onSubmit={submit}
            style={{ ...surface, width: '100%', maxWidth: 600, padding: 26, background: 'var(--bg-elevated, #12121a)', boxShadow: '0 30px 80px rgba(0,0,0,.55)' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20, gap: 12 }}>
              <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                <div style={{ width: 38, height: 38, borderRadius: 12, display: 'grid', placeItems: 'center', background: 'rgba(67,83,255,.16)', color: '#8b96ff' }}>
                  <LifeBuoy size={18} />
                </div>
                <div>
                  <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Nuevo caso de soporte</h2>
                  <div style={{ fontSize: '0.74rem', color: 'var(--text-tertiary, #94a3b8)' }}>Lo revisamos y te respondemos aquí mismo</div>
                </div>
              </div>
              <button type="button" onClick={() => setOpen(false)} style={{ background: 'transparent', border: 'none', color: 'var(--text-tertiary)', cursor: 'pointer', padding: 4 }}>
                <X size={18} />
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12, marginBottom: 14 }}>
              <div>
                <label style={fieldLabel}>Tu nombre</label>
                <div style={{ position: 'relative' }}>
                  <input style={{ ...field, paddingLeft: 38 }} value={form.userName} onChange={e => setForm({ ...form, userName: e.target.value })} placeholder="¿Quién reporta?" />
                  <span style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', width: 20, height: 20, borderRadius: 6, background: 'rgba(67,83,255,.18)', color: '#a5b4fc', fontSize: '0.6rem', fontWeight: 800, display: 'grid', placeItems: 'center' }}>{initials}</span>
                </div>
              </div>
              <div>
                <label style={fieldLabel}>Prioridad</label>
                <div style={{ display: 'flex', gap: 6 }}>
                  {PRIORITIES.map(p => (
                    <button
                      type="button" key={p.value}
                      onClick={() => setForm({ ...form, priority: p.value })}
                      style={{
                        flex: 1, padding: '9px 0', borderRadius: 10, cursor: 'pointer', fontSize: '0.74rem', fontWeight: 700,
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
            </div>

            <div style={{ marginBottom: 14 }}>
              <label style={fieldLabel}>Título del caso</label>
              <input style={field} value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} placeholder="Ej. No puedo enviar mensajes desde el inbox" required />
            </div>

            <div style={{ marginBottom: 12 }}>
              <label style={fieldLabel}>Descripción</label>
              <textarea
                style={{ ...field, minHeight: 120, resize: 'vertical', fontFamily: 'inherit', lineHeight: 1.5 }}
                value={form.description}
                onChange={e => setForm({ ...form, description: e.target.value })}
                placeholder="Cuéntanos qué pasó, en qué pantalla y desde cuándo."
              />
            </div>

            <div style={{ marginBottom: 20 }}>
              <label style={fieldLabel}>Capturas (opcional, hasta 4)</label>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                {files.map((f, i) => (
                  <div key={i} style={{ position: 'relative' }}>
                    <img src={f.url} alt={f.name} style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 10, border: '1px solid var(--glass-border)' }} />
                    <button
                      type="button"
                      onClick={() => setFiles(files.filter((_, j) => j !== i))}
                      style={{ position: 'absolute', top: -6, right: -6, width: 20, height: 20, borderRadius: '50%', border: 'none', background: '#ef4444', color: '#fff', cursor: 'pointer', display: 'grid', placeItems: 'center' }}
                    >
                      <X size={11} />
                    </button>
                  </div>
                ))}
                {files.length < 4 && (
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    disabled={uploading}
                    style={{ width: 64, height: 64, borderRadius: 10, border: '1px dashed var(--glass-border, rgba(255,255,255,.2))', background: 'rgba(var(--overlay-rgb,255,255,255),.03)', color: 'var(--text-tertiary)', cursor: uploading ? 'default' : 'pointer', display: 'grid', placeItems: 'center' }}
                  >
                    {uploading ? <Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} /> : <ImagePlus size={18} />}
                  </button>
                )}
                <input ref={fileRef} type="file" accept="image/*" multiple onChange={pickFiles} style={{ display: 'none' }} />
                <span style={{ fontSize: '0.72rem', color: 'var(--text-tertiary, #94a3b8)' }}>PNG o JPG · máx. 6 MB</span>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', paddingTop: 16, borderTop: '1px solid var(--glass-border, rgba(255,255,255,.08))' }}>
              <button type="button" onClick={() => setOpen(false)} style={{ padding: '10px 18px', borderRadius: 11, border: '1px solid var(--glass-border)', background: 'transparent', color: 'var(--text-secondary)', cursor: 'pointer', fontWeight: 600, fontSize: '0.84rem' }}>
                Cancelar
              </button>
              <button type="submit" disabled={sending || uploading} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 20px', borderRadius: 11, border: 'none', cursor: sending ? 'default' : 'pointer', fontWeight: 700, fontSize: '0.84rem', background: 'linear-gradient(135deg,#4353FF,#6C7BFF)', color: '#fff', opacity: sending || uploading ? 0.7 : 1 }}>
                <Send size={15} /> {sending ? 'Enviando…' : 'Enviar caso'}
              </button>
            </div>
          </form>
        </div>
      )}

      <style>{`
        @keyframes spin { to { transform: rotate(360deg) } }
        .sup-wrap { padding: 28px 28px 64px; }
        .sup-head { padding: 24px 26px; display: flex; gap: 18px; align-items: center; justify-content: space-between; flex-wrap: wrap; }
        .sup-head-id { display: flex; gap: 15px; align-items: flex-start; flex: 1; min-width: 240px; }
        @media (max-width: 640px) {
          .sup-wrap { padding: 14px 14px 48px; }
          .sup-head { padding: 18px 16px; gap: 14px; }
          .sup-head-id { min-width: 0; gap: 12px; }
          .sup-cta { width: 100%; justify-content: center; }
        }
      `}</style>
    </div>
  )
}
