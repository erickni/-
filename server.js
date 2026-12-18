'use strict'

const express = require('express')
const { Pool } = require('pg')
const crypto = require('crypto')
const path = require('path')

const app = express()
const PORT = process.env.PORT || 3000
const SITE_TITLE = process.env.BLOG_TITLE || '树洞'
const BEIJING_TIME_ZONE = 'Asia/Shanghai'
const beijingDateTimeFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: BEIJING_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
})

// pg-connection-string overrides the ssl object when ?sslmode is in the URL.
// Altare uses a self-signed cert, so strip it and set ssl explicitly.
var connString = process.env.DATABASE_URL || ''
if (connString) {
  try {
    var u = new URL(connString)
    u.searchParams.delete('sslmode')
    connString = u.toString()
  } catch (e) {}
}
delete process.env.PGSSLMODE

const pool = new Pool({
  connectionString: connString || undefined,
  ssl: connString ? { rejectUnauthorized: false } : false,
  max: 5
})

app.set('trust proxy', 1)
app.use(express.urlencoded({ extended: false }))
app.get('/style.css', (req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=3600')
  res.sendFile(path.join(__dirname, 'public', 'style.css'))
})
app.use((req, res, next) => {
  res.setHeader('Cache-Control', 'private, no-store')
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive')
  next()
})
app.get('/zoumadeng.html', (req, res) => res.sendStatus(404))
app.use(express.static(path.join(__dirname, 'public')))

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ))
}

function fmtDate(d) {
  const parts = beijingParts(d)
  return `${parts.year}-${parts.month}-${parts.day}`
}

function fmtTime(d) {
  const parts = beijingParts(d)
  return `${parts.hour}:${parts.minute}`
}

function beijingParts(d) {
  return Object.fromEntries(
    beijingDateTimeFormatter.formatToParts(new Date(d))
      .filter(part => part.type !== 'literal')
      .map(part => [part.type, part.value])
  )
}

function fmtFullDate(d) {
  const parts = beijingParts(d)
  return `${Number(parts.year)}年${Number(parts.month)}月${Number(parts.day)}日`
}

function fmtFullDateTime(d) {
  return `${fmtFullDate(d)} ${fmtTime(d)}`
}

function fmtDateOffset(d, offsetDays) {
  const parts = beijingParts(d)
  const date = new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)))
  date.setUTCDate(date.getUTCDate() + offsetDays)
  return date.toISOString().slice(0, 10)
}

function makeExcerpt(body) {
  const first = String(body || '').split('\n')
    .map(s => s.replace(/^\s*[#>\-*\d.]+\s*/, '').trim())
    .find(Boolean) || ''
  return first.slice(0, 80)
}

function makeTitle(body) {
  return makeExcerpt(body).slice(0, 40) || '记录'
}

function renderBody(body) {
  return String(body || '').split(/\n{2,}/)
    .map(paragraph => `<p>${esc(paragraph).replace(/\n/g, '<br>')}</p>`)
    .join('')
}

function deleteForm(id, next) {
  return `<form class="inline-form" method="post" action="/admin/delete/${id}" onsubmit="return confirm('确定删除？')">` +
    `<input type="hidden" name="next" value="${esc(next)}">` +
    `<button class="linkbtn" type="submit">删除</button></form>`
}

function canRecall(createdAt) {
  const age = Date.now() - new Date(createdAt).getTime()
  return age >= 0 && age <= 60_000
}

function messageActions(id, createdAt) {
  const recallUntil = new Date(createdAt).getTime() + 60_000
  const recall = canRecall(createdAt)
    ? `<form class="inline-form recall-form" method="post" action="/admin/recall/${id}" data-recall-until="${recallUntil}">
        <button class="linkbtn" type="submit">撤回</button></form>`
    : ''
  return `<div class="entry-actions">
    <button class="message-menu-toggle" type="button" aria-label="更多操作" aria-expanded="false">···</button>
    <div class="message-menu">${recall}${deleteForm(id, '/diary')}</div>
  </div>`
}

function dayDivider(day, label) {
  return `<button class="day-divider" type="button" data-day="${esc(day)}" data-short-label="${esc(label)}" aria-expanded="false" aria-label="点击查看具体日期">
    <span>${esc(label)}</span>
  </button>`
}

function page(title, inner) {
  const isSearch = title === '搜索'
  const topTitle = isSearch ? '搜索聊天记录' : title
  return `<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#ededed"><title>${esc(title)}</title><link rel="stylesheet" href="/style.css?v=wechat-chat-3"></head><body>
<div class="app-shell"><section class="app-column">
    <header class="app-topbar">
      ${isSearch ? '<a class="top-back" href="/diary" aria-label="返回">‹</a>' : ''}
      <h1>${esc(topTitle)}</h1>
      ${isSearch ? '' : '<div class="app-top-actions"><a class="top-search" href="/search" aria-label="搜索聊天记录" title="搜索聊天记录"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"></circle><path d="m16 16 5 5"></path></svg></a></div>'}
    </header>
    <main class="site-main">${inner}</main>
  </section>
</div>
<script src="/chat.js?v=chat-beijing-time" defer></script>
</body></html>`
}

async function initDb() {
  await pool.query(`CREATE TABLE IF NOT EXISTS posts (
    id SERIAL PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    excerpt TEXT NOT NULL DEFAULT '',
    tags TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL,
    published BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    edited_at TIMESTAMPTZ,
    recalled_at TIMESTAMPTZ
  )`)
  await pool.query('ALTER TABLE posts ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ')
  await pool.query('ALTER TABLE posts ADD COLUMN IF NOT EXISTS recalled_at TIMESTAMPTZ')
  await pool.query(`CREATE TABLE IF NOT EXISTS site_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`)
  await pool.query(
    "DELETE FROM site_settings WHERE key IN ('journal_password', 'journal_password_reset_marker')"
  )
}

app.get('/', (req, res) => res.redirect('/diary'))

app.get('/diary', async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT * FROM posts WHERE published=true ORDER BY created_at ASC, id ASC'
    )
    const today = fmtDate(new Date())
    const yesterday = fmtDateOffset(new Date(), -1)
    let lastDay = ''
    const timeline = rows.map(p => {
      const day = fmtDate(p.created_at)
      const label = day === today ? '今天' : day === yesterday ? '昨天' : day
      const divider = day !== lastDay ? dayDivider(day, label) : ''
      lastDay = day
      if (p.recalled_at) {
        return divider + `<article class="entry-message recalled-message" id="entry-${p.id}" data-day="${esc(day)}">
          <div class="recall-notice">你撤回了一条消息</div>
        </article>`
      }
      return divider + `<article class="entry-message" id="entry-${p.id}" data-day="${esc(day)}">
        <div class="entry-message-meta"><time data-short-time="${fmtTime(p.created_at)}" data-full-time="${esc(fmtFullDateTime(p.created_at))}">${fmtTime(p.created_at)}</time></div>
        <div class="entry-message-row">
          ${messageActions(p.id, p.created_at)}
          <div class="entry-bubble"><div class="entry-body">${renderBody(p.body)}</div></div>
          <span class="message-avatar" aria-hidden="true">我</span>
        </div>
      </article>`
    }).join('')

    res.send(page(SITE_TITLE, `<section class="chat-shell">
      <div class="timeline" id="timeline">
        ${timeline || '<div class="empty-timeline"></div>'}
      </div>
      <form class="chat-composer" method="post" action="/admin/save" id="write">
        <label class="sr-only" for="entry-body">写下此刻</label>
        <textarea id="entry-body" name="body" rows="1" placeholder="输入消息…" required></textarea>
        <div class="composer-controls"><span id="save-state" class="save-state" role="status" aria-live="polite"></span><button type="submit" aria-label="发送" disabled>发送</button></div>
      </form>
    </section>`))
  } catch (e) {
    res.status(500).send(page(SITE_TITLE, '<p class="empty">暂时打不开</p>'))
  }
})

app.get('/search', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim().slice(0, 100)
    const period = String(req.query.period || 'all')
    const { rows: months } = await pool.query(
      `SELECT DISTINCT to_char(created_at AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM') AS month FROM posts
       WHERE published=true AND recalled_at IS NULL
       ORDER BY month DESC`
    )
    const monthValues = new Set(months.map(row => row.month))
    const currentMonth = fmtDate(new Date()).slice(0, 7)
    let month = ''
    let after = ''
    if (period === '7d') after = new Date(Date.now() - 7 * 86400000).toISOString()
    else if (period === 'month') after = new Date(`${currentMonth}-01T00:00:00+08:00`).toISOString()
    else if (/^\d{4}-\d{2}$/.test(period) && monthValues.has(period)) month = period
    const escapedQ = q.replace(/[\\%_]/g, '\\$&')

    const { rows } = await pool.query(
      `SELECT id,body,created_at FROM posts
       WHERE published=true AND recalled_at IS NULL
         AND ($1 = '' OR body ILIKE '%' || $1 || '%' ESCAPE E'\\\\')
          AND ($2 = '' OR to_char(created_at AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM') = $2)
         AND ($3 = '' OR created_at >= $3::timestamptz)
       ORDER BY created_at DESC, id DESC`,
      [escapedQ, month, after]
    )
    const options = [
      `<option value="all"${period === 'all' ? ' selected' : ''}>全部时间</option>`,
      `<option value="7d"${period === '7d' ? ' selected' : ''}>最近 7 天</option>`,
      `<option value="month"${period === 'month' ? ' selected' : ''}>本月</option>`,
      ...months
        .filter(row => row.month !== currentMonth)
        .map(row => `<option value="${esc(row.month)}"${period === row.month ? ' selected' : ''}>${esc(row.month)}</option>`)
    ].join('')
    let lastDay = ''
    const results = rows.map(p => {
      const snippet = String(p.body || '').replace(/\s+/g, ' ').trim()
      const matchAt = q ? snippet.toLocaleLowerCase().indexOf(q.toLocaleLowerCase()) : -1
      const start = matchAt > 70 ? matchAt - 70 : 0
      const excerpt = snippet.slice(start, start + 150)
      const localMatch = matchAt >= 0 ? matchAt - start : -1
      const excerptHtml = localMatch >= 0
        ? `${esc(excerpt.slice(0, localMatch))}<mark>${esc(excerpt.slice(localMatch, localMatch + q.length))}</mark>${esc(excerpt.slice(localMatch + q.length))}`
        : esc(excerpt)
      const day = fmtDate(p.created_at)
      const dayLabel = day === fmtDate(new Date()) ? '今天' : day === fmtDateOffset(new Date(), -1) ? '昨天' : day
      const divider = day !== lastDay
        ? `<button class="search-day-divider" type="button" data-day="${esc(day)}" data-short-label="${esc(dayLabel)}" aria-expanded="false" aria-label="点击查看具体日期"><span>${esc(dayLabel)}</span></button>`
        : ''
      lastDay = day
      return divider + `<a class="search-result" href="/diary#entry-${p.id}">
        <span class="search-result-avatar" aria-hidden="true">我</span>
        <span class="search-result-copy"><span class="search-result-meta"><strong>我</strong><time>${esc(fmtFullDateTime(p.created_at))}</time></span>
        <span class="search-result-text">${excerptHtml}</span></span>
      </a>`
    }).join('')
    res.send(page('搜索', `<section class="search-page">
      <form class="search-form" method="get" action="/search">
        <div class="search-input-wrap">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"></circle><path d="m16 16 5 5"></path></svg>
          <input type="search" name="q" value="${esc(q)}" placeholder="搜索聊天记录" autofocus>
          ${q ? '<a class="search-clear" href="/search" aria-label="清除搜索">×</a>' : ''}
        </div>
        <div class="search-filters">
          <label><span>时间</span><select name="period">${options}</select></label>
          <button class="btn" type="submit">搜索</button>
        </div>
      </form>
      <div class="search-count">找到 ${rows.length} 条聊天记录</div>
      <div class="search-results">${results || `<p class="search-empty">${q ? '没有找到匹配的聊天记录' : '暂无聊天记录'}</p>`}</div>
    </section>`))
  } catch (e) {
    res.status(500).send(page('搜索', '<p class="empty">暂时打不开</p>'))
  }
})

app.get('/admin', (req, res) => res.redirect('/diary'))
app.get('/admin/new', (req, res) => res.redirect('/diary#write'))

app.post('/admin/save', async (req, res) => {
  const wantsJson = String(req.get('accept') || '').includes('application/json')
  const body = String(req.body.body || '').trim()
  if (!body) {
    if (wantsJson) return res.status(400).json({ error: '内容为空' })
    return res.status(400).send(page(SITE_TITLE, '<p class="empty">内容为空</p>'))
  }
  const title = makeTitle(body)
  const slug = 'note-' + Date.now().toString(36) + '-' + crypto.randomBytes(3).toString('hex')
  const excerpt = makeExcerpt(body)
  try {
    const { rows } = await pool.query(
      'INSERT INTO posts (title,slug,excerpt,tags,body,published) VALUES ($1,$2,$3,$4,$5,true) RETURNING id,created_at',
      [title, slug, excerpt, '', body]
    )
    if (wantsJson) return res.status(201).json({ id: rows[0].id, body, created_at: rows[0].created_at })
    res.redirect('/diary#entry-' + encodeURIComponent(rows[0].id))
  } catch (e) {
    if (wantsJson) return res.status(500).json({ error: '保存失败' })
    res.status(400).send(page(SITE_TITLE, `<p class="empty">保存失败：${esc(e.message)} <a href="/diary">返回</a></p>`))
  }
})

app.post('/admin/recall/:id', async (req, res) => {
  const wantsJson = String(req.get('accept') || '').includes('application/json')
  try {
    const { rows } = await pool.query(
      `UPDATE posts
       SET title='已撤回',excerpt='',tags='',body='',recalled_at=now(),updated_at=now()
       WHERE id=$1 AND published=true AND recalled_at IS NULL
         AND created_at >= now() - interval '1 minute'
         AND created_at <= now()
       RETURNING id,created_at,recalled_at`,
      [req.params.id]
    )
    if (!rows.length) {
      if (wantsJson) return res.status(409).json({ error: '这条消息已超过 1 分钟，无法撤回' })
      return res.status(409).send(page(SITE_TITLE, '<p class="empty">这条消息已超过 1 分钟，无法撤回</p>'))
    }
    if (wantsJson) return res.json(rows[0])
    res.redirect('/diary#entry-' + encodeURIComponent(rows[0].id))
  } catch (e) {
    if (wantsJson) return res.status(500).json({ error: '撤回失败' })
    res.status(500).send(page(SITE_TITLE, '<p class="empty">撤回失败</p>'))
  }
})

app.post('/admin/delete/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM posts WHERE id=$1', [req.params.id])
    const next = String(req.body.next || '/diary')
    res.redirect(next.startsWith('/') && !next.startsWith('//') ? next : '/diary')
  } catch (e) {
    res.status(500).send(page('出错', '<p class="empty">暂时打不开</p>'))
  }
})

initDb().then(() => {
  app.listen(PORT, '0.0.0.0', () => console.log(`Treehole listening on 0.0.0.0:${PORT}`))
}).catch(err => {
  console.error('Database init failed:', err)
  app.listen(PORT, '0.0.0.0', () => console.log(`Treehole listening (no database) on ${PORT}`))
})
